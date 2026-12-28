/* Who is signed in, for MPFFL's pages when they show an added league: the same questions site/account.js answers for MPFFL, with
   this league's own people, votes, news and settings. The database (database/leagues.sql) checks who may do what. */
import * as account from "./account.js";
import { AccountError, call } from "./account.js";
import { LeagueError } from "./connectors/index.js";
import * as look from "./look.js";
import { settingsPages, LISTS, SUBTABS } from "./settings.js";
import { tint } from "./tint.js";
import { numberFor } from "./pick-player.js";
import { idOf, numberOf } from "./world.js";
import { NUMBERS, POSITIONS, keyOf, money, same } from "./money.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = {
  brush: '<path d="M20 4c-5 1.500-9.500 5.500-11.500 9.500l2.500 2.500C15 14 18.500 9 20 4Z"/><path d="M8 14.500c-2.500 0-3.500 1.800-3.500 3.500 0 1-.5 1.700-1.500 2 4 1 8-.5 7.500-4"/>',
  crown: '<path d="M3.500 8 8 12l4-6 4 6 4.500-4L19 18H5z"/><path d="M5 20.500h14"/>', out: '<path d="M14 4.500H6.500v15H14M10 12h10M16.500 8.500 20 12l-3.500 3.500"/>',
  doc: '<path d="M6 3.500h8.500L19 8v12.500H6z"/><path d="M14 3.500V8h5M9 12h7M9 15.500h7"/>', chevron: '<path d="M9 5l7 7-7 7"/>', gear: '<circle cx="12" cy="12" r="8.500"/><path d="M12 11v5M12 8v.2"/>',
};
const icon = (name, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
const panel = (title, name, body) => `<section class="card account acctpanel"><header class="accthead">${icon(name)}<h2>${title}</h2></header>${body}</section>`;
const explain = (error) => {
  if (error instanceof LeagueError || error instanceof AccountError || error instanceof look.PhotoError) return error.message;
  console.error(error);
  return "Something went wrong. Try again in a minute.";
};

export function makeAccount({ league, row, site, GUEST, arrange, clean }) {
  const ADMIN = `league-site.${row.id}.admin`;
  // The settings were tabs on the Account page once; those addresses open the Branding page.
  const moved = () => { const [base, tab] = location.hash.slice(1).split("/"); if (base === "account" && Object.hasOwn(SUBTABS, tab || "")) history.replaceState(null, "", location.hash.replace("#account", "#branding")); };
  let adminOn = /^#account\/./.test(location.hash); // the link in an email, or a league just added, opens the admin's tabs
  try { adminOn ||= localStorage.getItem(ADMIN) === "on"; } catch { /* off */ }
  moved();
  window.addEventListener("hashchange", moved, true);
  let ctx = null;
  let pane = { hash: "", html: "" }; // what the admin's part of the page last showed
  let stale = false; // a setting changed that the other pages were not drawn with
  let turn = 0;
  let working = false;

  const team = () => (account.signedIn() && row.team && GUEST.names[idOf(row.team)] ? idOf(row.team) : "");
  const isAdmin = () => account.signedIn() && row.is_admin && adminOn;
  // The part of the settings an address shows: Account has the people, and Branding opens on its first subtab.
  const rest = () => {
    const [base, ...more] = location.hash.slice(1).split("/").map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    return base === "branding" ? [more[0] || "style", ...more.slice(1)] : ["members"];
  };
  const settingsOpen = () => /^#(account|branding)(\/|$)/.test(location.hash);
  const to = (...parts) => `#${parts.map(encodeURIComponent).join("/")}`;

  /* ---------- the news, kept with the league's settings; its pictures with the league's photos ---------- */

  const posts = () => look.list("news").map((x) => ({ ...x, n: Date.parse(x.at) || 0 })).sort((a, b) => Boolean(b.pinned) - Boolean(a.pinned) || b.n - a.n);
  const spots = (x) => Array.from({ length: 6 }, (_, i) => `news-${x.id}${i ? i + 1 : ""}`);
  const pictures = async (x) => { const have = spots(x).filter(look.has); await look.fetchPhotos(have); return have.map(look.photo).filter(Boolean); };
  const found = (n) => posts().find((x) => x.n === Number(n));
  const saveLook = async (change) => { await call("save_look", { p_league: row.id, p_change: change }); await look.load(row.id); };
  const news = {
    async news_list() {
      await look.load(row.id);
      const list = posts();
      await look.fetchPhotos(list.slice(0, 12).map((x) => spots(x)[0]));
      return list.map((x) => ({ id: x.n, kind: x.kind || "story", title: x.title || "", body: x.body || "", thumbs: [look.photo(spots(x)[0])].filter(Boolean), pictures: spots(x).filter(look.has).length, pinned: Boolean(x.pinned), at: x.n }));
    },
    news_pictures: async ({ p_id }) => { const x = found(p_id); return x ? pictures(x) : []; },
    news_thumbs: async ({ p_ids }) => { const list = p_ids.map(found).filter(Boolean); await look.fetchPhotos(list.map((x) => spots(x)[0])); return Object.fromEntries(list.map((x) => [x.n, look.photo(spots(x)[0])])); },
    async news_save({ p_id, p_kind, p_title, p_body, p_images, p_pinned }) {
      await look.load(row.id);
      const old = p_id ? found(p_id) : null;
      if (p_id && !old) throw new AccountError("That post is gone.");
      const post = { id: old?.id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "abcdefghijkmnpqrstuvwxyz23456789"[n % 32]).join(""), at: old?.at || new Date().toISOString(), kind: p_kind, title: p_title, body: p_body, pinned: Boolean(p_pinned) };
      const before = old ? await pictures(old) : [];
      // Every picture is made small before anything is saved, so one that can't be used stops here.
      const same = before.length === p_images.length && p_images.every((p, i) => p === before[i]);
      const small = same ? null : await Promise.all(p_images.slice(0, 6).map(async (p) => look.shrink(await (await fetch(p)).blob(), "post")));
      const list = look.list("news");
      await saveLook({ news: old ? list.map((x) => (x.id === old.id ? post : x)) : [post, ...list] });
      if (small) {
        const all = spots(post);
        for (let i = 0; i < 6; i++) if (small[i] || look.has(all[i])) await call("save_photo", { p_league: row.id, p_spot: all[i], p_data: small[i] || null });
        await look.load(row.id);
      }
      return Date.parse(post.at);
    },
    async news_delete({ p_id }) {
      await look.load(row.id);
      const old = found(p_id);
      if (!old) return;
      await saveLook({ news: look.list("news").filter((x) => x.id !== old.id) });
      for (const s of spots(old).filter(look.has)) await call("save_photo", { p_league: row.id, p_spot: s, p_data: null });
      await look.load(row.id);
    },
  };

  /* ---------- everything else the pages ask the database ---------- */

  const VOTES = ["gotw_view", "gotw_vote", "gotw_admin_vote", "gotw_reset", "award_view", "award_vote", "award_vote_for", "award_set", "award_set_one"];
  const later = { auction_view: { version: 0, setup: false, starts: 0 }, draft_view: { starts: 0, order: null, holders: null, events: [] }, move_view: { moves: [] } };
  async function rpc(name, args = {}) {
    if (VOTES.includes(name)) return call(`league_${name}`, { p_league: row.id, ...args });
    if (news[name]) return news[name](args);
    if (later[name]) return { now: Date.now(), ...later[name] };
    if (/^(notebook|helmet)_/.test(name)) throw new AccountError("That does not exist here."); // the notebook stays on this device
    throw new AccountError("That isn't ready for added leagues yet.");
  }

  /* ---------- the Account page ---------- */

  const adminPart = () => { queueMicrotask(fill); return `<div class="lgset nohelm" id="lgset">${pane.hash === location.hash ? pane.html : '<p class="note mid" role="status">Loading…</p>'}</div>`; };
  const top = (title, sub) => `<header class="accttop"><p class="acctkick"><img src="${esc(league.logo || "art/laurel.svg")}" alt="">${esc(GUEST.name)}</p><h1>${title}</h1><p class="acctsub">${sub}</p></header>`;
  // The Branding page: how the admin makes the league their own.
  const branding = () => `<div class="acct">${top("Branding", "Make this site look like your league.")}${isAdmin() ? adminPart()
    : `<section class="card account"><p>${account.signedIn() && row.is_admin ? 'Turn Admin on, on the <a href="#account">Account page</a>, to change how your league looks.' : "Only the commissioner can change how the league looks."}</p></section>`}</div>`;
  // Its link in the left menu, under Account, shows only while Admin is on.
  // (It is taken out rather than hidden: styles.css hides the whole account corner when anything in it is hidden.)
  const menu = () => {
    document.getElementById("branding-link")?.remove();
    if (isAdmin()) document.getElementById("account-link").insertAdjacentHTML("afterend", `<a id="branding-link" href="#branding" data-page="branding">${icon("brush")}<span>Branding</span></a>`);
  };

  function render() {
    if (!account.signedIn()) return `<div class="acct"><header class="accttop"><h1>Account</h1></header><section class="card account"><p>You were signed out.</p><p><a href="leagues/#l/${esc(row.id)}/account">Sign in again</a></p></section></div>`;
    const mine = team();
    const { email, name } = account.me();
    const who = clean(row.person || name || email);
    const [role, cls] = row.is_admin ? ["Commissioner", "boss"] : mine ? ["Member", ""] : ["No team yet", "waiting"];
    const photo = mine && look.photo(`team-${numberOf(mine)}-coach`);
    const admin = isAdmin();
    return `<div class="acct">${top("Account", "Manage your profile, team, league settings, and administration.")}` +
      `<section class="card account acctprofile"><div class="acctme"><span class="acctface">${esc([...(who || "?")][0].toUpperCase())}${photo ? `<img src="${esc(photo)}" alt="">` : ""}</span><div><h2 class="nohelm" data-own>${esc(who)} <span class="acctrole ${cls}">${role}</span></h2><p>${esc(email)}</p></div></div>` +
      `<div class="acctmine"><small>Your Team</small>${mine ? `<a class="acctteam nohelm" href="#my"><img class="accthelmet" src="${esc(GUEST.logo(mine))}" alt=""><b>${esc(GUEST.names[mine])}</b></a>` : `<p class="acctwait">${row.is_admin ? "Turn Admin on, then pick your team under In the League." : "Waiting for the commissioner to give you a team."}</p>`}</div>` +
      `<button type="button" class="acctout" data-lg="out">${icon("out")}Sign out</button></section>` +
      (row.is_admin ? panel("League Administration", "crown", `<div class="acctstatus"><b>Admin Status</b><button type="button" class="acctpill" data-lg="adminflip" aria-pressed="${adminOn}" aria-label="Admin">${adminOn ? "On" : "Off"}</button></div>` +
        (admin ? `<a class="acctrow link nohelm" href="#news">${icon("doc")}<span>News Editor</span>${icon("chevron", "go")}</a><a class="acctrow link nohelm" href="#voting">${icon("doc")}<span>Awards Voting</span>${icon("chevron", "go")}</a><a class="acctrow link nohelm" href="#branding">${icon("brush")}<span>Branding</span>${icon("chevron", "go")}</a>`
          : '<p class="note">Turn this on to run your league: members, pages, colors, logos, jerseys, news and votes.</p>')) : "") +
      (admin ? adminPart() : "") +
      panel("Your League", "gear", `<ul class="lgfacts"><li><span>League site</span><b>${esc(site.name)}</b></li><li><span>Season</span><b>${league.season}</b></li><li><span>Teams</span><b>${league.teams.length}</b></li>` +
        `<li><span>Playoffs</span><b>${league.playoffTeams ? `${league.playoffTeams} teams` : "None"}</b></li><li><span>Lineup</span><b>${esc(league.slots.map(([l, n]) => `${n} ${l}`).join(", ")) || "—"}</b></li></ul>${league.notes.map((n) => `<p class="note">${esc(n)}</p>`).join("")}` +
        `<div class="picturebuttons"><a class="lgbutton" href="leagues/#">My Leagues</a><a class="lgbutton" href="${esc(league.url)}" target="_blank" rel="noopener">Open on ${esc(site.name)}</a><button type="button" data-lg="${row.is_admin ? "drop" : "leave"}">${row.is_admin ? "Delete this league" : "Leave this league"}</button></div>`) +
      `<div class="acctbottom solo">${window.THEME?.card() || ""}</div></div>`;
  }

  // The league's teams as the settings pages show them.
  const logoOf = (t, cls = "") => `<span class="lglogo ${cls}"><img src="${esc(GUEST.logo(idOf(t.id)))}" alt=""></span>`;
  const notice = (text, bad) => `<p class="notice${bad ? " bad" : ""}" role="${bad ? "alert" : "status"}">${esc(text)}</p>`;

  // The league password, the people asking to join, and everyone's team.
  async function members() {
    const { password, requests, members: people } = await call("league_people", { p_league: row.id });
    const list = [...league.teams].sort((a, b) => a.name.localeCompare(b.name));
    const holders = (id) => people.filter((m) => m.team === id).map((m) => m.name).join(", ");
    const pick = (who, id, now) => `<select id="team-${esc(id)}" aria-label="Team for ${esc(who)}"${now === undefined ? "" : ` data-member="${esc(id)}"`}><option value="" disabled${now ? "" : " selected"}>Choose a team</option>` +
      list.map((t) => `<option value="${esc(t.id)}"${t.id === now ? " selected" : ""}>${esc(t.name)}${t.owner ? ` (${esc(t.owner)})` : ""}${holders(t.id) && t.id !== now ? ` – taken by ${esc(holders(t.id))}` : ""}</option>`).join("") + "</select>";
    const person = (p, extra = "") => `<div class="who"><b>${esc(p.name)}${extra}</b><small>${esc(p.email)}</small></div>`;
    return `<section class="card password"><h2>League Password</h2><p class="code" id="league-code">${esc(password)}</p><p>Give this to the people in your league. They open this site, press <b>Join a League</b> and type it in.</p>` +
      '<div class="tools"><button type="button" class="button" data-lg="copy">Copy password</button><button type="button" class="quiet" data-lg="newpass">Make a new one</button></div></section>' +
      `<section class="card people"><h2>Waiting to Join</h2>${requests.length ? `<ul>${requests.map((r) => `<li>${person(r)}${pick(r.name, r.id)}<span><button type="button" class="button" data-lg="accept" data-id="${esc(r.id)}">Let in</button><button type="button" class="quiet" data-lg="decline" data-id="${esc(r.id)}" data-name="${esc(r.name)}">Decline</button></span></li>`).join("")}</ul>` : '<p class="note">Nobody is waiting.</p>'}</section>` +
      `<section class="card people"><h2>In the League</h2><ul>${people.map((m) => `<li>${person(m, m.me ? " (you)" : m.is_admin ? " (admin)" : "")}${pick(m.name, m.id, m.team)}<span>${m.is_admin ? "" : `<button type="button" class="quiet" data-lg="kick" data-id="${esc(m.id)}" data-name="${esc(m.name)}">Remove</button>`}</span></li>`).join("")}</ul></section>`;
  }
  const votes = () => window.GOTW?.adminCard() || "";

  const settings = settingsPages({ esc, notice, icon, logo: logoOf, league, site, row, to, members, votes, winners: (title) => ctx.awardWinners(title) });
  // Draws the admin's part of the page. What someone is typing stays, unless it has just been saved.
  async function fill({ forget = false } = {}) {
    const hash = location.hash;
    const mine = ++turn;
    const [tab, ...more] = rest();
    if (!isAdmin() || !settingsOpen() || (tab !== "members" && !Object.hasOwn(SUBTABS, tab))) return;
    let html;
    try { html = await settings.draw([tab, ...more]); } catch (error) { html = notice(explain(error), true); }
    const box = document.getElementById("lgset");
    if (mine !== turn || location.hash !== hash || !box) return;
    if (pane.hash === hash && pane.html === html && box.dataset.drawn && !forget) return;
    const typed = pane.hash === hash && !forget ? [...box.querySelectorAll("input[id]:not([type=file]), textarea[id], select[id]:not([data-member])")].map((x) => [x.id, x.value]) : [];
    const focus = document.activeElement?.id;
    pane = { hash, html };
    box.innerHTML = html;
    box.dataset.drawn = "yes";
    for (const [id, value] of typed) { const field = document.getElementById(id); if (field && value) field.value = value; }
    box.querySelectorAll("textarea[data-own]").forEach(settings.check);
    settings.awardForm();
    if (focus && !box.contains(document.activeElement)) box.querySelector(`#${CSS.escape(focus)}`)?.focus({ preventScroll: true });
  }

  /* ---------- the admin's changes ---------- */

  let fade = 0;
  function toast(text, bad) {
    let box = document.getElementById("toast");
    if (!box) { box = document.createElement("div"); box.id = "toast"; box.setAttribute("role", "status"); document.body.append(box); }
    box.textContent = text;
    box.className = bad ? "bad" : "";
    clearTimeout(fade);
    fade = setTimeout(() => { box.textContent = ""; }, bad ? 9000 : 3000);
  }
  async function run(work, done) {
    if (working) return;
    working = true;
    document.body.classList.add("busy");
    let ok = true;
    try { toast((await work()) || done); } catch (error) { ok = false; toast(explain(error), true); }
    working = false;
    document.body.classList.remove("busy");
    await fill({ forget: ok });
  }
  // A change to how the league looks: the menu and colors follow at once, and the other pages are opened fresh.
  const change = (part, done = "Saved.", also) => run(async () => {
    if (part) await call("save_look", { p_league: row.id, p_change: part });
    if (also) await also();
    await look.load(row.id);
    await look.dress(league);
    look.paint();
    tint(document.documentElement.dataset.look);
    arrange();
    stale = true;
  }, done);
  const savePhoto = (spot, data) => call("save_photo", { p_league: row.id, p_spot: spot, p_data: data });
  window.addEventListener("hashchange", () => { if (stale && !settingsOpen()) location.reload(); });

  // Contracts and salaries (money.js) are kept with what shows and what doesn't.
  const saveMoney = (part) => change({ shows: { ...look.get("shows"), money: { ...look.get("shows").money, ...part } } });
  const saveContracts = (edit, done) => {
    const next = edit(Object.values(look.get("shows").contracts || {}));
    return change({ shows: { ...look.get("shows"), contracts: Object.fromEntries(next.map((c) => [keyOf(c), c])) } }, done);
  };

  const ACTS = {
    out: async () => { await account.signOut(); location.href = "leagues/#"; },
    adminflip: () => {
      adminOn = !adminOn;
      try { localStorage.setItem(ADMIN, adminOn ? "on" : "off"); } catch { /* lasts until the page closes */ }
      if (location.hash !== "#account") history.replaceState(null, "", "#account");
      menu();
      ctx.changed();
    },
    why: (b) => {
      const box = document.getElementById(b.getAttribute("aria-controls"));
      box.hidden = !box.hidden;
      b.setAttribute("aria-expanded", String(!box.hidden));
      settings.seen(b.dataset.award, !box.hidden);
      box.querySelectorAll("textarea[data-own]").forEach(settings.check);
    },
    usual: (b) => {
      const { [b.dataset.award]: gone, ...left } = look.get("criteria");
      const made = typeof gone === "object";
      if (confirm(made ? `Remove ${b.dataset.award}? Any winners you added for it stay until you delete them.` : "Go back to the site's way of picking this award? Your requirements will be removed.")) change({ criteria: left }, made ? "Removed." : "Back to the site's way.");
    },
    page: (b) => change({ pages: { ...look.get("pages"), [b.dataset.tab]: !look.isOn(b.dataset.tab) } }, `${look.label(b.dataset.tab)} is ${look.isOn(b.dataset.tab) ? "off" : "on"}.`),
    show: (b) => change({ shows: { ...look.get("shows"), [b.dataset.what]: !look.shows(b.dataset.what) } }),
    money: (b) => saveMoney({ [b.dataset.what]: !money()[b.dataset.what] }),
    uncontract: (b) => {
      if (!confirm(`Take ${b.dataset.name} off the books?`)) return;
      saveContracts((all) => all.filter((c) => keyOf(c) !== b.dataset.player), "Removed.");
    },
    move: (b) => {
      const all = look.order();
      const near = all.filter((t) => Object.values(look.MENU).find((keys) => keys.includes(b.dataset.tab)).includes(t));
      const other = near[near.indexOf(b.dataset.tab) + Number(b.dataset.by)];
      if (!other) return;
      const [i, j] = [all.indexOf(b.dataset.tab), all.indexOf(other)];
      [all[i], all[j]] = [all[j], all[i]];
      change({ order: all });
    },
    color: (b) => change({ color: b.dataset.color }),
    unphoto: (b) => { if (confirm("Remove this photo?")) change(null, "Photo removed.", () => savePhoto(b.dataset.spot, null)); },
    unlist: (b) => {
      const { part, id } = b.dataset;
      if (!confirm(`Delete this ${LISTS[part].one}? This can't be undone.`)) return;
      change({ [part]: look.list(part).filter((x) => x.id !== id) }, "Deleted.", async () => { if (look.has(`${part}-${id}`)) await savePhoto(`${part}-${id}`, null); });
    },
    copy: async (b) => {
      try { await navigator.clipboard.writeText(document.getElementById("league-code").textContent); b.textContent = "Copied ✓"; } catch { b.textContent = "Select it and copy"; }
    },
    newpass: () => { if (confirm("Make a new league password? The old one will stop working. People already in the league stay in.")) run(() => call("new_password", { p_league: row.id }).then(() => ""), "The league has a new password."); },
    accept: (b) => {
      const chosen = document.getElementById(`team-${b.dataset.id}`);
      if (!chosen.value) { chosen.focus(); return toast("Choose a team for them first.", true); }
      run(() => call("answer_request", { p_request: b.dataset.id, p_accept: true, p_team: chosen.value }).then(refresh), "They're in, with the team you chose.");
    },
    decline: (b) => { if (confirm(`Say no to ${b.dataset.name}?`)) run(() => call("answer_request", { p_request: b.dataset.id, p_accept: false, p_team: null }).then(refresh), "Request declined."); },
    kick: (b) => { if (confirm(`Remove ${b.dataset.name} from the league?`)) run(() => call("remove_member", { p_league: row.id, p_member: b.dataset.id }).then(() => ""), `${b.dataset.name} is removed.`); },
    leave: () => { if (confirm(`Leave ${league.name}?`)) run(async () => { await call("leave_league", { p_league: row.id }); location.href = "leagues/#"; }, "You left the league."); },
    drop: () => { if (confirm(`Delete ${league.name} from this site? Everyone in it loses access, and this can't be undone. Nothing changes on ${site.name}.`)) run(async () => { await call("delete_league", { p_league: row.id }); location.href = "leagues/#"; }, "The league is deleted."); },
  };
  // Reads this person's place in the league again: their team, and how many people are waiting.
  async function refresh() {
    const now = (await call("my_home")).leagues.find((l) => l.id === row.id);
    if (!now) return location.replace("leagues/#"), "";
    const moved = now.team !== row.team;
    Object.assign(row, now);
    if (moved) { stale = true; ctx.changed(); }
    return "";
  }

  const value = (id) => document.getElementById(id)?.value || "";
  const FORMS = {
    name: () => change({ name: value("league-name").trim() || league.siteName }),
    rules: () => change({ rules: value("rules") }),
    criteria: (form) => {
      const box = form.querySelector("textarea");
      settings.check(box);
      const { good, why } = settings.understood(box);
      if (!good) { box.focus(); return toast(why, true); }
      change({ criteria: { ...look.get("criteria"), [form.dataset.award]: box.dataset.made ? { kind: box.dataset.made, text: box.value.trim() } : box.value.trim() } }, box.dataset.made ? "Saved." : "Saved. This award now goes by your requirements.");
    },
    newaward: (form) => {
      const name = value("n-name").trim();
      const box = document.getElementById("n-text");
      const there = [...document.getElementById("f-title").options].find((o) => o.value && [o.value, o.text].some((t) => t.toLowerCase() === name.toLowerCase()));
      if (there || /^all[- ]pro\b/i.test(name)) return toast(`${there?.text || "All-Pro"} is already an award.`, true);
      settings.check(box);
      const { good, why } = settings.understood(box);
      if (!good) { box.focus(); return toast(why, true); }
      change({ criteria: { ...look.get("criteria"), [name]: { kind: value("n-kind"), text: box.value.trim() } } }, `${name} is added. It's now in the Add Past Awards list.`);
    },
    money: () => {
      const typed = (id) => document.getElementById(id)?.valueAsNumber;
      const here = Object.keys(NUMBERS).filter((k) => document.getElementById(`m-${k}`));
      const part = Object.fromEntries(here.flatMap((k) => [[k, typed(`m-${k}`)], ...(document.getElementById(`m-${k}By`) ? [[`${k}By`, value(`m-${k}By`)]] : [])]));
      if (part.most && part.most < part.least) return toast("The highest salary has to be more than the lowest.", true);
      if (document.getElementById("least-QB")) part.minimums = Object.fromEntries(POSITIONS.map((p) => [p, typed(`least-${p}`)]));
      saveMoney(part);
    },
    words: (form) => {
      const names = Object.fromEntries([...form.querySelectorAll('[id^="w-"]')].map((x) => [x.id.slice(2), x.value.trim()]));
      const tags = [...new Set(value("tags").split("\n").map((t) => t.trim().slice(0, 24)).filter(Boolean))];
      if (tags.length > 12) return toast("You can have up to 12 tags.", true);
      saveMoney({ names: { ...look.get("shows").money?.names, ...names }, tags });
    },
    extra: (form) => {
      const typed = Object.fromEntries([...form.querySelectorAll("input")].map((x) => [x.id.slice(2), x.valueAsNumber]));
      saveMoney({ extra: { ...look.get("shows").money?.extra, [form.dataset.team]: typed } });
    },
    contracts: (form) => {
      const set = money();
      const season = league.season;
      const old = Object.values(look.get("shows").contracts || {});
      const rows = [...form.querySelectorAll("[data-player]")].map((li) => {
        const pick = (part) => li.querySelector(`[data-part="${part}"]`);
        const who = JSON.parse(li.dataset.player);
        const before = old.find((c) => same(c, who));
        const salary = li.querySelector("input").value.trim();
        const through = set.terms ? pick("through").value : "";
        // A salary with no season picked is for this season only. What isn't on the page now (years or tags turned off) stays as it was.
        return { who, signed: Boolean(salary || through), salary: Number(salary || 0), through: Number(through || (!set.terms && before?.through) || season), tag: pick("tag") ? pick("tag").value : before?.tag || "", box: li.querySelector("input") };
      });
      const signed = rows.filter((r) => r.signed);
      const stop = (text, r) => { r?.box.focus(); toast(text, true); };
      const wrong = signed.find((r) => r.salary < set.least || (set.most && r.salary > set.most));
      if (wrong) return stop(`${wrong.who.name}: salaries have to be ${wrong.salary < set.least ? `at least $${set.least}` : `$${set.most} or less`}.`, wrong);
      if (set.signed && signed.length > set.signed) return stop(`That's ${signed.length} contracts. Your limit is ${set.signed} on a team.`);
      const long = signed.filter((r) => r.through > season).length;
      if (set.terms && set.long && long > set.long) return stop(`That's ${long} contracts past ${season}. Your limit is ${set.long} on a team.`);
      const { team } = form.dataset;
      saveContracts((all) => [...all.filter((c) => (!set.terms || Number(c.through) >= season) && !rows.some((r) => same(r.who, c))), ...signed.map(({ who, salary, through, tag }) => ({ ...who, salary, from: season, through, team, ...(tag ? { tag } : {}) }))], "Contracts saved.");
    },
    team: (form) => {
      const t = league.teams.find((x) => x.id === form.dataset.team);
      const name = value("team-name").trim();
      change({ teams: { ...look.get("teams"), [t.id]: { name: name === t.siteName ? "" : name, coach: value("team-coach").trim() } } });
    },
    item: (form) => {
      const { part, id } = form.dataset;
      const typed = Object.fromEntries((part === "awards" ? ["title", "who", "year"] : LISTS[part].fields.map(([key]) => key)).map((key) => [key, value(`f-${key}`).trim()]));
      let player = null;
      if (part === "awards") {
        const { who } = document.getElementById("f-title").selectedOptions[0].dataset;
        player = who === "player" ? document.getElementById("f-player") : null;
        typed.player = player ? player.value.trim() : "";
        typed.pid = player?.dataset.pid || "";
      }
      typed.team = league.teams.find((t) => t.name.toLowerCase() === typed.who.toLowerCase())?.id || "";
      const file = document.getElementById("f-photo")?.files[0];
      const old = look.list(part);
      const next = id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => "abcdefghijkmnpqrstuvwxyz23456789"[n % 32]).join("");
      change(null, id ? "Saved." : "Added.", async () => {
        if (player && !typed.pid) typed.pid = await numberFor(typed.player); // typed out rather than picked
        const data = file && await look.shrink(file, "post"); // a photo that can't be used stops here, before anything is saved
        await call("save_look", { p_league: row.id, p_change: { [part]: id ? old.map((x) => (x.id === id ? { ...x, ...typed } : x)) : [{ id: next, at: new Date().toISOString(), ...typed }, ...old] } });
        if (id) history.replaceState(null, "", to("branding", part));
        if (data) await savePhoto(`${part}-${next}`, data);
      });
    },
  };

  function attach(helpers) {
    ctx = helpers;
    menu();
    document.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-lg]");
      if (button && !working) ACTS[button.dataset.lg](button);
    });
    document.addEventListener("submit", (event) => {
      const form = event.target.closest(".lgset form[data-form]");
      if (!form) return;
      event.preventDefault();
      if (!working) FORMS[form.dataset.form]?.(form);
    });
    document.addEventListener("input", (event) => { if (event.target.matches(".lgset textarea[data-own]")) settings.check(event.target); });
    document.addEventListener("change", (event) => {
      if (!event.target.closest(".lgset")) return;
      const { spot, kind, label, member } = event.target.dataset;
      const file = spot && event.target.files[0];
      if (file) change(null, "Photo saved.", async () => {
        await savePhoto(spot, await look.shrink(file, kind));
      });
      if (event.target.id === "f-title") settings.awardForm();
      if (event.target.id === "n-kind") settings.check(document.getElementById("n-text"));
      if (label) change({ labels: { ...look.get("labels"), [label]: event.target.value.trim() } });
      if (member) run(() => call("assign_team", { p_league: row.id, p_member: member, p_team: event.target.value }).then(refresh), "Team saved.");
    });
    // People asking to join show up by themselves while the Account page is open.
    setInterval(() => { if (document.visibilityState === "visible" && !working && /^#account(\/members)?$/.test(location.hash) && isAdmin()) fill(); }, 65 * 1000);
  }

  return {
    on: true, attach, render, branding, rpc, team, isAdmin, isEditor: isAdmin, signedIn: () => account.signedIn(), member: () => Boolean(team() || row.is_admin),
    user: () => (account.signedIn() ? `${row.id}.${row.team || "none"}` : ""), // keeps this league's notebook apart from any other
    choices: async () => [], putChoice: async () => { throw new AccountError("That isn't ready for added leagues yet."); }, dropChoice: async () => {},
    state: async () => null, saveState: async () => { throw new AccountError("That isn't ready for added leagues yet."); }, startText: () => "", startTime: () => 0,
  };
}
