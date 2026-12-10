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
      const rows = await rest(`profiles?select=*&id=eq.${session.user.id}`);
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
    window.PICTURE?.leave();
    window.HELMETS?.leave();
    ctx.changed();
    if (pass) await send("/auth/v1/logout", { method: "POST", token: pass }).catch(() => {});
  }

  async function assign(id, teamId) {
    message = "";
    try {
      const changed = await rest(`profiles?id=eq.${encodeURIComponent(id)}`,
        { method: "PATCH", body: { team_id: teamId || null }, prefer: "return=representation" });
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
    const other = google ? '<p class="or"><span>or</span></p><button type="button" class="google" data-account="google">' + `${up ? "Sign up" : "Sign in"} with Google</button>` : "";
    return card(`<div class="toggle">${tabs}</div>${note()}<form id="account-form">` +
      `<label class="field">Email<input type="email" id="account-email" name="email" value="${ctx.esc(email)}" autocomplete="email" required></label>` +
      `<label class="field">Password<input type="password" id="account-password" name="password" minlength="${up ? 8 : 1}" ` +
      `autocomplete="${up ? "new-password" : "current-password"}" required></label>` +
      `<button type="submit" class="primary"${busy ? " disabled" : ""}>${busy ? "One moment…" : up ? "Create account" : "Sign in"}</button></form>` +
      `${other}<p class="note">${up ? "Use at least 8 characters. After you sign up, the commissioner gives your account a team."
        : "Forgot your password? Ask the commissioner."}</p>`);
  }

  // Only the commissioner's account has the switch.
  function adminCard() {
    if (!profile?.is_admin) return "";
    return card(`<h2>Admin</h2><button type="button" data-account="admin" aria-pressed="${adminOn}">Admin: ${adminOn ? "On" : "Off"}</button>` +
      `<p class="note">${adminOn ? "You can set the auction and draft start times and assign accounts below, run the rookie draft and the live auction (including picking, bidding and using toppers for any team), make holdover and BUK Token choices for any team (open its Finances tab) and edit the team ranks (Stats tab), and see who picked whom in the Game of the Week and vote for teams, and change any team’s photo. Turn this off when you are done."
        : "The website treats you like any other owner. Turn this on to manage other teams, start times, the team ranks and accounts."}</p>`);
  }

  // Only an account the commissioner made the News editor has this switch. It opens the News page's writing tools.
  function editorCard() {
    if (!profile?.is_editor || profile?.is_admin) return "";
    return card(`<h2>News Editor</h2><button type="button" data-account="editor" aria-pressed="${editorOn}">Editor: ${editorOn ? "On" : "Off"}</button>` +
      `<p class="note">${editorOn ? 'You can write, change and take down posts on the <a href="#news">News</a> page, and paste pictures into them. This switch changes nothing else on the website.'
        : 'Turn this on to write posts and paste pictures on the <a href="#news">News</a> page.'}</p>`);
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
      return `<label class="field">${label} starts<input type="datetime-local" id="time-${kind}" name="${kind}" data-time="${kind}" value="${ctx.esc(value)}"></label>`;
    }).join("");
    const said = timesMessage ? `<p class="notice${timesMessage.startsWith("Saved") ? "" : " bad"}" role="status">${ctx.esc(timesMessage)}</p>` : "";
    return card(`<h2>Start times for ${ctx.season}</h2>${said}<form id="times-form">${fields}<button type="submit" class="primary">Save start times</button></form>` +
      '<p class="note">Everyone sees these on the Auction and Draft pages, in their own time zone. Each opens by itself at its time, once you have saved the draft order (Draft page) or the auction setup (Auction page, Live Auction tab). The rules start the draft 2 weeks before the auction. ' +
      "To remove a time, clear its box and save.</p>");
  }

  function peopleTable() {
    if (!people || !adminOn) return "";
    const teams = ctx.teams().map((t) => [t.id, t.name]).sort((a, b) => a[1].localeCompare(b[1]));
    const editors = people.some((p) => "is_editor" in p);
    const rows = people.map((p) => {
      const options = [["", "No team"], ...teams].map(([id, label]) =>
        `<option value="${id}"${(p.team_id || "") === id ? " selected" : ""}>${ctx.esc(label)}</option>`).join("");
      // The Editor column appears once database/news.sql has been run.
      const editor = !editors ? "" : p.is_admin ? '<td class="num note">Always</td>'
        : `<td class="num"><button type="button" class="editorpick" data-editor="${ctx.esc(p.id)}" data-on="${p.is_editor ? "" : "1"}" aria-pressed="${Boolean(p.is_editor)}" ` +
          `aria-label="News editor for ${ctx.esc(p.email)}">${p.is_editor ? "Editor" : "No"}</button></td>`;
      return `<tr><td class="player">${ctx.esc(p.email)}${p.is_admin ? ' <span class="tag">Commissioner</span>' : ""}${p.is_editor && !p.is_admin ? ' <span class="tag">News Editor</span>' : ""}</td>` +
        `<td class="num"><select class="yearpick" id="assign-${ctx.esc(p.id)}" data-assign="${ctx.esc(p.id)}" aria-label="Team for ${ctx.esc(p.email)}">${options}</select></td>${editor}</tr>`;
    }).join("");
    const waiting = people.filter((p) => !p.team_id).length;
    const editorNote = editors ? ` The News editor can write the News page and nothing else; press their Editor button to change it.${editorMessage ? ` <b>${ctx.esc(editorMessage)}</b>` : ""}` : "";
    return card(`<h2>Accounts</h2><p class="note">Give each account its team. A team can have more than one account. ` +
      `${waiting ? `<b>${waiting} waiting for a team.</b>` : ""} Check with the person before you assign an email you do not recognize.${editorNote}</p>` +
      `<div class="scroll"><table><thead><tr><th>Email</th><th class="num">Team</th>${editors ? '<th class="num">News</th>' : ""}</tr></thead><tbody>${rows}</tbody></table></div>`);
  }

  function render() {
    if (!on) return '<h1>Account</h1><p class="sub">Accounts work on the online site.</p>' + (window.THEME?.card() || "");
    if (session && Date.now() - checked > FRESH) loadProfile();
    if (!session) return `<h1>Account</h1><p class="sub">Sign in to make your team’s choices.</p>${signInForm()}${window.THEME?.card() || ""}`;
    const team = ctx.teams().find((t) => t.id === profile?.team_id);
    const status = !profile ? "<p>Checking your account…</p>"
      : team ? `<p>Your team: <a href="#my"><b>${ctx.esc(team.name)}</b></a></p><p class="note">My Team opens on it. Make holdover and BUK Token choices on its Finances tab.</p>`
        : '<p><b>Waiting for the commissioner to give you a team.</b></p><button type="button" data-account="check">Check again</button>';
    return `<h1>Account</h1><p class="sub">Signed in as ${ctx.esc(profile?.email || session.user?.email || "")}.</p>` +
      card(`${note()}${status}<button type="button" data-account="out">Sign out</button>`) + (window.HELMETS?.card() || "") + (window.THEME?.card() || "") + adminCard() + editorCard() + timesCard() +
      (window.GOTW?.adminCard() || "") + peopleTable();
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
    page.addEventListener("input", (event) => {
      if (event.target.id === "account-email") email = event.target.value;
      else if (event.target.dataset.time) timesTyped[event.target.dataset.time] = event.target.value;
    });
    page.addEventListener("change", (event) => {
      if (event.target.dataset.assign) assign(event.target.dataset.assign, event.target.value);
    });
    page.addEventListener("click", (event) => {
      const pick = event.target.closest("button[data-editor]");
      if (pick) { setEditor(pick.dataset.editor, Boolean(pick.dataset.on)); return; }
      const button = event.target.closest("button[data-account], button[data-account-mode]");
      if (!button) return;
      if (button.dataset.accountMode) {
        mode = button.dataset.accountMode;
        message = "";
        ctx.redraw(true);
      } else if (button.dataset.account === "out") signOut();
      else if (button.dataset.account === "check") loadProfile();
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
