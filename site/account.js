/* Accounts on the online site: signing up and in (Supabase), the commissioner giving each account a team,
   and reading and saving what teams choose. Nothing here runs on the local "Start MPFFL" site.
   What an account may read or change is enforced by the database rules in database/setup.sql. */
(function () {
  "use strict";

  const config = window.MPFFL_ACCOUNTS;
  const on = Boolean(window.MPFFL_ONLINE && config?.url && config?.key);
  const KEY = "mpffl.session";
  const FRESH = 60 * 1000; // how often an open account page checks whether a team has been given
  const ADMIN_KEY = "mpffl.admin";

  let session = null; // { access_token, refresh_token, expires_at, user: { id, email } }
  let profile = null; // { email, team_id, is_admin }; the last one read is kept with the sign-in
  let ctx; // { season, teams(), esc, redraw(), changed(), dated() }
  let google = false; // whether Google sign-in is switched on in Supabase
  let mode = "in"; // the form shown: "in" to sign in, "up" to create an account
  let email = "";
  let message = "";
  let busy = false;
  let people = null; // every account, for the commissioner
  let checked = 0;
  // When next season's auction and rookie draft start, as the commissioner saved it: { season, auction, draft }.
  const EVENTS = [["auction", "Auction"], ["draft", "Rookie draft"]];
  let times = null;
  let timesTyped = {}; // what is in the boxes but not saved yet
  let timesMessage = "";
  let timesBusy = false;
  let timesChecked = 0;
  // The commissioner's Admin switch, remembered on this device. Off, the site treats them like any owner.
  let adminOn = false;
  try { adminOn = localStorage.getItem(ADMIN_KEY) === "on"; } catch { adminOn = false; }
  // The News editor's Editor switch, remembered on this device. On, they can write the News page (nothing else).
  const EDITOR_KEY = "mpffl.editor";
  let editorOn = false;
  try { editorOn = localStorage.getItem(EDITOR_KEY) === "on"; } catch { editorOn = false; }
  let editorMessage = "";
  function switchAdmin(next) {
    adminOn = next;
    try { localStorage.setItem(ADMIN_KEY, next ? "on" : "off"); } catch { /* the switch lasts until reload */ }
  }

  try { session = JSON.parse(localStorage.getItem(KEY)); } catch { session = null; }
  profile = session?.profile || null; // so the site opens on the right team straight away

  function keep(next) {
    session = next;
    try {
      if (next) localStorage.setItem(KEY, JSON.stringify(next));
      else localStorage.removeItem(KEY);
    } catch { /* storage is blocked, so the sign-in lasts until reload */ }
  }

  const fromTokens = (t, user) => ({
    access_token: t.access_token, refresh_token: t.refresh_token,
    expires_at: Math.floor(Date.now() / 1000) + Number(t.expires_in || 3600), user: user || t.user || null,
    profile: session?.profile,
  });

  // Coming back from Google, the sign-in arrives in the address. Take it and tidy the address.
  let fromAddress = "";
  if (on && /[#&](access_token|error_description)=/.test(location.hash)) {
    const found = new URLSearchParams(location.hash.slice(1));
    if (found.get("access_token")) {
      keep(fromTokens({ access_token: found.get("access_token"), refresh_token: found.get("refresh_token"), expires_in: found.get("expires_in") }));
    } else fromAddress = found.get("error_description");
    history.replaceState(null, "", `${location.pathname}${location.search}#account`);
  }

  async function send(path, { method = "GET", body, token, prefer } = {}) {
    const headers = { apikey: config.key };
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    let response;
    try {
      response = await fetch(config.url + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store" });
    } catch {
      throw new Error("Could not reach the sign-in service. Check your internet connection.");
    }
    const text = await response.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!response.ok) {
      const error = new Error(data?.msg || data?.message || data?.error_description || `The sign-in service answered ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  // The pass that proves who is signed in, renewed shortly before it runs out.
  let renewing = null;
  async function token() {
    if (!session) throw new Error("Please sign in.");
    if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
    renewing ||= send("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh_token } })
      .then((next) => { keep(fromTokens(next, next.user || session?.user)); })
      .catch((error) => {
        // Only a refused pass signs the person out; a lost connection can be tried again.
        if (error.status === 400 || error.status === 401 || error.status === 403) { keep(null); profile = null; ctx?.changed(); }
        throw error;
      })
      .finally(() => { renewing = null; });
    await renewing;
    return session.access_token;
  }

  const rest = async (path, options = {}) => send(`/rest/v1/${path}`, { ...options, token: session ? await token() : undefined });

  /* ---------- who is signed in ---------- */

  async function loadProfile() {
    if (!session) return;
    checked = Date.now();
    const before = JSON.stringify([profile, people]);
    try {
      if (!session.user) {
        const user = await send("/auth/v1/user", { token: await token() });
        keep({ ...session, user });
      }
      // Every column, so the Editor setting comes along once database/news.sql has been run (and nothing breaks before).
      let rows = await rest(`profiles?select=*&id=eq.${session.user.id}`);
      // Accounts made on the Join / Add a League pages are kept off the commissioner's list until they sign in here.
      if (!rows.length && await rpc("mpffl_arrive", {}).then(() => true, () => false)) rows = await rest(`profiles?select=*&id=eq.${session.user.id}`);
      profile = rows[0] || { email: session.user.email, team_id: null, is_admin: false };
      keep({ ...session, profile });
      people = profile.is_admin ? await rest("profiles?select=*&order=created_at") : null;
      if (message.startsWith("Could not")) message = "";
    } catch (error) {
      if (error.status === 401) { keep(null); profile = null; }
      message = error.message;
    }
    if (JSON.stringify([profile, people]) !== before) ctx.changed();
    else ctx.redraw(true);
  }

  async function submit(address, password) {
    if (busy) return;
    busy = true;
    email = address;
    message = "";
    ctx.redraw(true);
    try {
      const body = { email: address, password };
      const data = mode === "up"
        ? await send(`/auth/v1/signup?redirect_to=${encodeURIComponent(home())}`, { method: "POST", body })
        : await send("/auth/v1/token?grant_type=password", { method: "POST", body });
      if (data?.access_token) {
        keep(fromTokens(data));
        await loadProfile();
      } else {
        mode = "in";
        message = "Account made. Check your email for a confirmation link, then sign in.";
      }
    } catch (error) {
      message = /invalid login/i.test(error.message) ? "That email and password do not match an account." : error.message;
    }
    busy = false;
    ctx.redraw(true);
  }

  const home = () => location.origin + location.pathname;

  async function signOut() {
    const pass = session?.access_token;
    keep(null);
    profile = null;
    people = null;
    message = "";
    mode = "in"; // the next person on this device starts at a blank sign-in
    email = "";
    switchAdmin(false);
    editorOn = false;
    try { localStorage.setItem(EDITOR_KEY, "off"); } catch { /* nothing to undo */ }
    timesTyped = {};
    timesMessage = "";
    joinPass = "";
    joinSaid = "";
    joinAsked = false;
    window.PICTURE?.leave();
    window.HELMETS?.leave();
    ctx.changed();
    if (pass) await send("/auth/v1/logout", { method: "POST", token: pass }).catch(() => {});
  }

  async function assign(id, choice) {
    message = "";
    try {
      // "team" is the team's first owner; "team:2" its second (awards voting gives each owner a vote).
      const [teamId, slot] = String(choice || "").split(":");
      const body = { team_id: teamId || null };
      if (people?.some((p) => "co_owner" in p)) body.co_owner = slot === "2";
      else if (slot === "2") throw new Error("Run database/award_voting.sql first (it adds the second-owner setting).");
      const changed = await rest(`profiles?id=eq.${encodeURIComponent(id)}`,
        { method: "PATCH", body, prefer: "return=representation" });
      if (!changed?.length) throw new Error("Only the commissioner can assign teams.");
      message = "Saved.";
    } catch (error) {
      message = `Not saved. ${error.message}`;
    }
    await loadProfile();
    ctx.redraw(true);
  }

  /* ---------- what teams save ---------- */

  const choices = (season) => rest(`team_choices?select=player_key,team_id,details,updated_at&season=eq.${season}&order=updated_at`);

  async function putChoice(row) {
    const saved = await rest("team_choices?on_conflict=season,team_id,player_key", {
      method: "POST", body: { ...row, updated_at: new Date().toISOString() }, prefer: "resolution=merge-duplicates,return=representation",
    });
    if (!saved?.length) throw new Error("That choice was not accepted.");
  }

  async function dropChoice(season, team, key) {
    const gone = await rest(`team_choices?season=eq.${season}&team_id=eq.${encodeURIComponent(team)}&player_key=eq.${encodeURIComponent(key)}`,
      { method: "DELETE", prefer: "return=representation" });
    if (!gone?.length) throw new Error("That choice could not be removed.");
  }

  // Runs one of the database's functions, such as a draft pick. The database decides whether it is allowed.
  const rpc = (name, details) => rest(`rpc/${name}`, { method: "POST", body: details });

  const state = async (kind) => (await rest(`league_state?select=data&kind=eq.${kind}`))[0]?.data || null;

  async function saveState(kind, data) {
    const saved = await rest("league_state?on_conflict=kind", {
      method: "POST", body: { kind, data, updated_at: new Date().toISOString() }, prefer: "resolution=merge-duplicates,return=representation",
    });
    if (!saved?.length) throw new Error("That was not accepted.");
  }

  /* ---------- when the auction and draft start ---------- */

  // The saved start of the "auction" or "draft" coming up, or null. Last season's times are ignored.
  function startAt(kind) {
    const at = new Date((times && times.season === ctx?.season && times[kind]) || NaN);
    return Number.isNaN(at.getTime()) ? null : at;
  }

  // Said in the reader's own time zone, which is named.
  const spoken = new Intl.DateTimeFormat("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
  const startTime = (kind) => startAt(kind)?.getTime() || 0;
  const startText = (kind) => {
    const at = startAt(kind);
    return at ? `Starts ${spoken.format(at)}` : "";
  };

  // The form a date-and-time box takes its value in.
  const boxValue = (at) => {
    const two = (n) => String(n).padStart(2, "0");
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
  };

  async function loadTimes() {
    timesChecked = Date.now();
    try {
      const found = await state("dates");
      if (JSON.stringify(found) === JSON.stringify(times)) return;
      times = found;
      ctx.dated();
    } catch { /* the pages show no start time, and it is read again later */ }
  }

  async function saveTimes(boxes) {
    if (timesBusy) return;
    const next = { season: ctx.season };
    for (const [kind] of EVENTS) {
      const box = boxes[kind];
      if (box.validity.badInput) { box.reportValidity(); return; } // half typed, so nothing is saved
      next[kind] = box.value ? new Date(box.value).toISOString() : "";
    }
    timesBusy = true;
    try {
      await saveState("dates", next);
      times = next;
      ctx.dated(); // the draft opens at the new time
      timesTyped = {};
      timesMessage = "Saved. Everyone can see it on the Auction and Draft pages.";
    } catch (error) {
      timesMessage = /check constraint/i.test(error.message)
        ? "Not saved. The database step for start times has not been run yet." : `Not saved. ${error.message}`;
    }
    timesBusy = false;
    ctx.redraw(true);
  }

  /* ---------- the Account page ---------- */

  const note = () => (message ? `<p class="notice${/^(Saved|Account made)/.test(message) ? "" : " bad"}" role="status">${ctx.esc(message)}</p>` : "");
  const card = (body) => `<section class="card account">${body}</section>`;

  function signInForm() {
    const up = mode === "up";
    const tabs = [["in", "Sign in"], ["up", "Create account"]].map(([key, label]) =>
      `<button type="button" data-account-mode="${key}" aria-pressed="${mode === key}">${label}</button>`).join("");
    const other = google ? '<p class="or"><span>or</span></p><button type="button" class="google" data-account="google">' + `${up ? "Sign up" : "Sign in"} with Google<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg></button>` : "";
    return card(`<div class="toggle">${tabs}</div>${note()}<form id="account-form">` +
      `<label class="field">Email<input type="email" id="account-email" name="email" value="${ctx.esc(email)}" autocomplete="email" required></label>` +
      `<label class="field">Password<input type="password" id="account-password" name="password" minlength="${up ? 8 : 1}" ` +
      `autocomplete="${up ? "new-password" : "current-password"}" required></label>` +
      `<button type="submit" class="primary"${busy ? " disabled" : ""}>${busy ? "One moment…" : up ? "Create account" : "Sign in"}</button></form>` +
      `${other}<p class="note">${up ? "Use at least 8 characters. After you sign up, the commissioner gives your account a team."
        : "Forgot your password? Ask the commissioner."}</p>`);
  }

  /* The page, laid out like the mockup: a masthead, the profile bar, shortcut tiles, then the commissioner's cards
     (League Administration and Start Times on the left, League Accounts on the right), then Helmet and Dark Mode. */

  const ICON = {
    helmet: '<path d="M4 14.500C4 9 8 5 13.500 5 18 5 21 8.500 21 12.500v2.500h-7.500l-1.500 3H7.500A3.500 3.500 0 0 1 4 14.500z"/><path d="M13.500 15v3.500M16 15l1 4h3M9 11h3"/>',
    people: '<circle cx="9" cy="8.500" r="3.500"/><path d="M2.500 20c.6-3.600 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500"/><circle cx="17" cy="9" r="2.800"/><path d="M17.500 14.300c2.300.4 3.700 2.100 4 4.700"/>',
    calendar: '<rect x="3.500" y="5" width="17" height="15.500" rx="2.500"/><path d="M3.500 10h17M8 3v4M16 3v4"/>',
    gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
    crown: '<path d="M3.500 8 8 12l4-6 4 6 4.500-4L19 18H5z"/><path d="M5 20.500h14"/>',
    doc: '<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14 3.500V8h5M9 12h7M9 15.500h7"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.500 20h7M10 17h4v3h-4z"/>',
    news: '<path d="M4 5.500h12.500V18a1.500 1.500 0 0 0 1.500 1.500H6A2 2 0 0 1 4 17.500zM16.500 9H20v9a1.500 1.500 0 0 1-3 0M7 8.500h6.500M7 12h6.500M7 15.500h4"/>',
    moon: '<path d="M19.500 14.500A8 8 0 0 1 9.500 4.500a8 8 0 1 0 10 10z"/>',
    team: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.9-4.400 4.100-6.500 8-6.500s7.100 2.100 8 6.500"/>',
    out: '<path d="M14 4.500H6.500v15H14M10 12h10M16.500 8.500 20 12l-3.500 3.500"/>',
    chevron: '<path d="M9 5l7 7-7 7"/>',
    leagues: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>',
  };
  const icon = (name, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
  const panel = (id, title, iconName, body, extra = "") =>
    `<section class="card account acctpanel" id="${id}"><header class="accthead">${icon(iconName)}<h2>${title}</h2>${extra}</header>${body}</section>`;
  const pill = (data, on, label) => `<button type="button" class="acctpill" data-account="${data}" aria-pressed="${on}" aria-label="${label}">${on ? "On" : "Off"}</button>`;

  function masthead(sub) {
    return '<header class="accttop"><p class="acctkick"><img src="art/laurel.svg" alt="">MPFFL</p><h1>Account</h1>' +
      `<p class="acctsub">${sub}</p></header>`;
  }

  // Who the signed-in person is: the coach of their team whose name is in their email, or the team's owner.
  function person(team) {
    const coaches = (team && ctx.coaches?.(team.id)) || (team ? [[team.owner, team.photo]] : []);
    const mail = String(profile?.email || session?.user?.email || "").toLowerCase();
    return coaches.find(([name]) => mail.includes(String(name).toLowerCase())) || coaches[0] || [mail.split("@")[0], ""];
  }
  const role = (p) => (p.is_admin ? ["Commissioner", "boss"] : p.is_editor ? ["News Editor", "editor"] : p.team_id ? ["Member", ""] : ["No team yet", "waiting"]);

  function profileBar(team) {
    const [name, photo] = person(team);
    const [roleName, roleClass] = profile ? role(profile) : ["", ""];
    const face = `<span class="acctface">${ctx.esc(String(name || "?")[0].toUpperCase())}${photo ? `<img src="${ctx.esc(photo)}" alt="" onerror="this.remove()">` : ""}</span>`;
    const helmet = team && window.HELMETS?.src ? `<img class="accthelmet" src="${ctx.esc(window.HELMETS.src(team.id))}" alt="" onerror="this.remove()">` : "";
    const mine = !profile ? '<p class="acctwait">Checking your account…</p>'
      : team ? `<a class="acctteam nohelm" href="#my">${helmet}<b>${ctx.esc(team.name)}</b></a>`
        : '<p class="acctwait">Waiting for the commissioner to give you a team.</p><button type="button" data-account="check">Check again</button>';
    return `<section class="card account acctprofile">${note()}<div class="acctme">${face}<div><h2 class="nohelm">${ctx.esc(name || "")}` +
      `${roleName ? ` <span class="acctrole ${roleClass}">${roleName}</span>` : ""}</h2><p>${ctx.esc(profile?.email || session.user?.email || "")}</p></div></div>` +
      `<div class="acctmine"><small>Your Team</small>${mine}</div>` +
      `<div class="acctdo"><a class="acctout" href="leagues/">${icon("leagues")}Leagues</a><button type="button" class="acctout" data-account="out">${icon("out")}Sign out</button></div></section>`;
  }

  // The shortcut tiles under the profile. Each one scrolls to its part of the page.
  function tiles() {
    const admin = profile?.is_admin;
    const list = [["acct-helmet", "helmet", "Team Identity", "Helmet and look"]];
    if (admin) {
      list.push([adminOn ? "acct-people" : "acct-admin", "people", "Accounts", "Manage league accounts"],
        [adminOn ? "acct-times" : "acct-admin", "calendar", "League Settings", "Auction and draft start times"],
        ["acct-admin", "gear", "Admin Tools", "News, GOTW, and voting"]);
    } else {
      if (profile?.is_editor) list.push(["acct-editor", "news", "News Editor", "Write the News page"]);
      list.push(["acct-theme", "moon", "Appearance", "Dark Mode or light mode"]);
      if (profile?.team_id) list.push(["", "team", "My Team", "Lineup, contracts and finances"]);
    }
    return `<nav class="accttiles" aria-label="Account sections">${list.map(([to, ic, title, small]) => {
      const inner = `${icon(ic, "big")}<span><b>${title}</b><small>${small}</small></span>${icon("chevron", "go")}`;
      return to ? `<button type="button" class="accttile" data-account-jump="${to}">${inner}</button>` : `<a class="accttile nohelm" href="#my">${inner}</a>`;
    }).join("")}</nav>`;
  }

  // Only the commissioner's account has the Admin switch.
  function adminCard() {
    if (!profile?.is_admin) return "";
    const row = (ic, title, inside) => `<details class="acctrow" data-row="${title}"${opened.has(title) ? " open" : ""}><summary>${icon(ic)}<span>${title}</span>${icon("chevron", "go")}</summary><div class="acctrowbody">${inside}</div></details>`;
    const tools = adminOn ? row("doc", "Commissioner Tools", "<p class=\"note\">With Admin on you can set the auction and draft start times and assign accounts here, run the rookie draft and the live auction (including picking, bidding and using toppers for any team), make holdover and BUK Token choices for any team (open its Finances tab), edit the team ranks (Stats tab), see who picked whom in the Game of the Week and vote for teams, and change any team’s photo and helmet. Turn Admin off when you are done.</p>") +
      row("trophy", "Game of the Week Votes", window.GOTW?.adminCard() || '<p class="note">The Game of the Week votes show here.</p>') +
      `<a class="acctrow link nohelm" href="#news">${icon("doc")}<span>News Editor</span>${icon("chevron", "go")}</a>`
      : '<p class="note">The website treats you like any other owner while Admin is off. Turn it on to manage other teams, start times, the Game of the Week votes and accounts.</p>';
    return panel("acct-admin", "League Administration", "crown",
      `<div class="acctstatus"><b>Admin Status</b>${pill("admin", adminOn, "Admin")}</div>${tools}`);
  }

  // Only an account the commissioner made the News editor has this switch. It opens the News page's writing tools.
  function editorCard() {
    if (!profile?.is_editor || profile?.is_admin) return "";
    return panel("acct-editor", "News Editor", "news", `<div class="acctstatus"><b>Editor Status</b>${pill("editor", editorOn, "Editor")}</div>` +
      `<p class="note">${editorOn ? "You can write, change and take down posts on the News page, and paste pictures into them. This switch changes nothing else on the website."
        : "Turn this on to write posts and paste pictures on the News page."}</p>` +
      `<a class="acctrow link nohelm" href="#news">${icon("doc")}<span>Open the News page</span>${icon("chevron", "go")}</a>`);
  }

  // The commissioner makes an account the News editor, or stops it being one.
  async function setEditor(id, next) {
    editorMessage = "";
    try {
      await rpc("news_set_editor", { p_user: id, p_on: next });
      editorMessage = next ? "Saved. That account can now turn on its Editor switch." : "Saved.";
    } catch (error) {
      editorMessage = `Not saved. ${error.message}`;
    }
    await loadProfile();
    ctx.redraw(true);
  }

  function timesCard() {
    if (!profile?.is_admin || !adminOn) return "";
    const fields = EVENTS.map(([kind, label]) => {
      const at = startAt(kind);
      const value = timesTyped[kind] ?? (at ? boxValue(at) : "");
      return `<label class="accttime"><span>${label} Starts</span><input type="datetime-local" id="time-${kind}" name="${kind}" data-time="${kind}" value="${ctx.esc(value)}"></label>`;
    }).join("");
    const said = timesMessage ? `<p class="notice${timesMessage.startsWith("Saved") ? "" : " bad"}" role="status">${ctx.esc(timesMessage)}</p>` : "";
    return panel("acct-times", `Start Times for ${ctx.season}`, "calendar", `${said}<form id="times-form">${fields}<button type="submit" class="primary">Save Start Times</button></form>` +
      '<p class="note">Everyone sees these on the Auction and Draft pages, in their own time zone. Each opens by itself at its time, once you have saved the draft order (Draft page) or the auction setup (Auction page, Live Auction tab). The rules start the draft 2 weeks before the auction. ' +
      "To remove a time, clear its box and save.</p>");
  }

  // The password people type under Join a League to ask for a place in MPFFL. Only the commissioner is ever sent it.
  let joinPass = "";
  let joinSaid = "";
  let joinAsked = false;
  async function loadJoinPass(next = false) {
    joinAsked = true;
    try {
      joinPass = await rpc("mpffl_password", { p_new: next });
      joinSaid = next ? "Saved. The old password no longer works." : "";
    } catch (error) {
      joinSaid = error.status === 404 ? "Run database/leagues.sql first (it makes the password)." : error.message;
    }
    ctx.redraw(true);
  }

  function passwordCard() {
    if (!profile?.is_admin || !adminOn) return "";
    if (!joinAsked) loadJoinPass();
    return panel("acct-pass", "MPFFL Password", "people", `<p class="acctcode">${ctx.esc(joinPass || "…")}</p>` +
      (joinPass ? '<div class="acctpassbtns"><button type="button" class="primary" data-account="pass-copy">Copy password</button><button type="button" data-account="pass-new">Make a new one</button></div>' : "") +
      (joinSaid ? `<p class="notice${joinSaid.startsWith("Saved") ? "" : " bad"}" role="status">${ctx.esc(joinSaid)}</p>` : "") +
      '<p class="note">Give this to people you want in MPFFL. They open pugfantasy.com, press <b>Join a League</b> and type it. You get an email, and they show up under League Accounts, where you choose their team.</p>');
  }

  let showAll = false;
  const opened = new Set(); // the League Administration rows left open, kept open when the page redraws
  const SHORT = 5;

  function peopleTable() {
    if (!people || !adminOn) return "";
    const teams = ctx.teams().map((t) => [t.id, t.name]).sort((a, b) => a[1].localeCompare(b[1]));
    const editors = people.some((p) => "is_editor" in p);
    // Accounts waiting for a team come first, so they are not missed.
    const sorted = [...people].sort((a, b) => Number(Boolean(a.team_id)) - Number(Boolean(b.team_id)) || Number(b.is_admin) - Number(a.is_admin));
    const shown = showAll ? sorted : sorted.slice(0, SHORT);
    const rows = shown.map((p) => {
      // A team with two owners has an entry for each, so each owner's account says whose it is.
      const picks = teams.flatMap(([id, label]) => (window.CO_OWNERS?.[id]
        ? [[id, `${label} (${window.CO_OWNERS[id][0]})`], [`${id}:2`, `${label} (${window.CO_OWNERS[id][1]})`]] : [[id, label]]));
      const mineNow = p.team_id ? (p.co_owner && window.CO_OWNERS?.[p.team_id] ? `${p.team_id}:2` : p.team_id) : "";
      const options = [["", "No team"], ...picks].map(([id, label]) =>
        `<option value="${id}"${mineNow === id ? " selected" : ""}>${ctx.esc(label)}</option>`).join("");
      const [roleName, roleClass] = role(p);
      // The News column appears once database/news.sql has been run.
      const news = !editors ? "" : p.is_admin
        ? `<td><select class="yearpick acctselect" disabled aria-label="News for ${ctx.esc(p.email)}"><option>Always</option></select></td>`
        : `<td><select class="yearpick acctselect" data-editor="${ctx.esc(p.id)}" aria-label="News editor for ${ctx.esc(p.email)}">` +
          `<option value=""${p.is_editor ? "" : " selected"}>No</option><option value="on"${p.is_editor ? " selected" : ""}>Editor</option></select></td>`;
      return `<tr><td class="acctemail">${ctx.esc(p.email)}</td><td><span class="acctrole ${roleClass}">${roleName}</span></td>` +
        `<td><select class="yearpick acctselect" id="assign-${ctx.esc(p.id)}" data-assign="${ctx.esc(p.id)}" aria-label="Team for ${ctx.esc(p.email)}">${options}</select></td>${news}</tr>`;
    }).join("");
    const waiting = people.filter((p) => !p.team_id).length;
    const more = people.length > SHORT ? `<button type="button" class="acctmore" data-account="all">${showAll ? "Show fewer accounts" : `Show all ${people.length} accounts`} ${icon("chevron")}</button>` : "";
    const count = `<span class="acctcount${waiting ? " waiting" : ""}">${waiting ? `${waiting} waiting for a team` : `${people.length} accounts`}</span>`;
    return panel("acct-people", "League Accounts", "people",
      `<div class="scroll"><table class="accttable"><thead><tr><th>Email</th><th>Role</th><th>Team</th>${editors ? "<th>News</th>" : ""}</tr></thead><tbody>${rows}</tbody></table></div>${more}` +
      `<p class="note">New accounts appear here after the person signs up. Give each account its team; a team can have more than one account. Check with the person before you assign an email you do not recognize.` +
      `${editors ? " The News editor can write the News page and nothing else." : ""}${editorMessage ? ` <b>${ctx.esc(editorMessage)}</b>` : ""}</p>`, count);
  }

  function render() {
    if (!on) return `<div class="acct">${masthead("Accounts work on the online site.")}<div class="acctbottom">${window.THEME?.card() || ""}</div></div>`;
    if (session && Date.now() - checked > FRESH) loadProfile();
    if (!session) {
      return `<div class="acct">${masthead("Sign in to make your team’s choices.")}<div class="acctsignin">${signInForm()}${window.THEME?.card() || ""}</div></div>`;
    }
    const team = ctx.teams().find((t) => t.id === profile?.team_id);
    const left = adminCard() + editorCard() + timesCard();
    // Dark Mode fills the space under League Accounts when that column is there; otherwise it sits beside the helmet.
    const theme = `<div id="acct-theme">${window.THEME?.card() || ""}</div>`;
    const table = peopleTable();
    const right = table ? passwordCard() + table + theme : "";
    const columns = left || right ? `<div class="acctgrid${right ? "" : " one"}"><div class="acctcol">${left}</div>${right ? `<div class="acctcol">${right}</div>` : ""}</div>` : "";
    return `<div class="acct">${masthead("Manage your profile, team, league settings, and administration.")}${profileBar(team)}${tiles()}${columns}` +
      `<div class="acctbottom${right ? " solo" : ""}"><div id="acct-helmet">${window.HELMETS?.card() || ""}</div>${right ? "" : theme}</div></div>`;
  }

  function attach(helpers) {
    ctx = helpers;
    if (!on) return;
    message = fromAddress;
    const page = document.getElementById("page");
    page.addEventListener("submit", (event) => {
      if (event.target.id === "times-form") {
        event.preventDefault();
        document.activeElement?.blur(); // the page is not redrawn while a box is being typed in
        saveTimes(event.target.elements);
        return;
      }
      if (event.target.id !== "account-form") return;
      event.preventDefault();
      const form = event.target.elements;
      submit(form.email.value.trim(), form.password.value);
    });
    page.addEventListener("toggle", (event) => {
      const row = event.target.dataset?.row;
      if (row) event.target.open ? opened.add(row) : opened.delete(row);
    }, true); // "toggle" does not bubble, so it is caught on its way down
    page.addEventListener("input", (event) => {
      if (event.target.id === "account-email") email = event.target.value;
      else if (event.target.dataset.time) timesTyped[event.target.dataset.time] = event.target.value;
    });
    page.addEventListener("change", (event) => {
      if (event.target.dataset.assign) assign(event.target.dataset.assign, event.target.value);
      else if (event.target.dataset.editor) setEditor(event.target.dataset.editor, event.target.value === "on");
    });
    page.addEventListener("click", (event) => {
      const jump = event.target.closest("button[data-account-jump]");
      if (jump) { document.getElementById(jump.dataset.accountJump)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      const button = event.target.closest("button[data-account], button[data-account-mode]");
      if (!button) return;
      if (button.dataset.accountMode) {
        mode = button.dataset.accountMode;
        message = "";
        ctx.redraw(true);
      } else if (button.dataset.account === "out") signOut();
      else if (button.dataset.account === "check") loadProfile();
      else if (button.dataset.account === "pass-copy") {
        navigator.clipboard.writeText(joinPass).then(() => { button.textContent = "Copied ✓"; }, () => { button.textContent = "Select it and copy"; });
      } else if (button.dataset.account === "pass-new") {
        if (confirm("Make a new MPFFL password? The old one will stop working. Everyone already in MPFFL stays in.")) loadJoinPass(true);
      }
      else if (button.dataset.account === "all") { showAll = !showAll; ctx.redraw(true); }
      else if (button.dataset.account === "admin") {
        switchAdmin(!adminOn);
        message = "";
        timesMessage = "";
        timesTyped = {};
        ctx.changed();
        if (adminOn) loadProfile(); // the newest list of accounts
      }
      else if (button.dataset.account === "editor") {
        editorOn = !editorOn;
        try { localStorage.setItem(EDITOR_KEY, editorOn ? "on" : "off"); } catch { /* the switch lasts until reload */ }
        ctx.changed();
      }
      else if (button.dataset.account === "google") {
        location.href = `${config.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(home())}`;
      }
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState !== "visible") return;
      if (session && Date.now() - checked > FRESH) loadProfile();
      if (Date.now() - timesChecked > FRESH) loadTimes();
    });
    // The Google button appears by itself once Google is switched on in Supabase.
    send("/auth/v1/settings").then((s) => { if (s?.external?.google) { google = true; ctx.redraw(true); } }).catch(() => {});
    loadProfile();
    loadTimes();
  }

  window.ACCOUNT = {
    on,
    attach,
    render,
    signedIn: () => on && Boolean(session),
    team: () => (on && session ? profile?.team_id || "" : ""),
    // The signed-in account's own number, which keeps its notebook apart from everyone else's.
    user: () => (on && session ? session.user?.id || "" : ""),
    // The commissioner with the Admin switch on.
    isAdmin: () => on && Boolean(session && profile?.is_admin && adminOn),
    // Who may write the News page: the News editor with the Editor switch on, or the commissioner with Admin on.
    isEditor: () => on && Boolean(session && ((profile?.is_editor && editorOn) || (profile?.is_admin && adminOn))),
    // League members (an account with a team, or the commissioner) can see and save team choices.
    member: () => on && Boolean(session && (profile?.team_id || profile?.is_admin)),
    choices, putChoice, dropChoice, state, saveState, startText, startTime, rpc,
  };
})();
