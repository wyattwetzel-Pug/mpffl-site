// Tries the database rules with pretend people: node tools/leagues/check.mjs
import { database, call } from "./practice.mjs";
const { db, results } = await database();
let bad = 0;
const say = (ok, what, more = "") => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what, ok ? "" : more); };
results.forEach((r) => say(r.startsWith("OK"), r));
const user = async (email, provider = "google", age = "0 minutes") => {
  const { id } = (await db.query("insert into auth.users (email, created_at) values ($1, now() - $2::interval) returning id", [email, age])).rows[0];
  await db.query("insert into auth.identities values ($1, $2)", [id, provider]);
  return id;
};
const profile = async (id) => (await db.query("select * from public.profiles where id = $1", [id])).rows[0];
const [admin, joe, eve, zoe] = [await user("admin@practice.test"), await user("joe@practice.test"), await user("eve@practice.test"), await user("zoe@practice.test")];
const no = async (what, me, name, args, text) => { try { const out = await call(db, me, name, args); say(false, what, JSON.stringify(out)); } catch (e) { say(!text || e.message.includes(text), what, e.message); } };
const mails = async () => (await db.query("select body from net.sent order by id")).rows.map((r) => r.body);
const home = (me) => call(db, me, "my_home", {});
const people = () => call(db, admin, "league_people", { p_league: id });

const id = await call(db, admin, "add_league", { p_site: "sleeper", p_site_id: "123456", p_name: "Test <b>League", p_season: 2026, p_person: " Al  Admin " });
const other = await call(db, eve, "add_league", { p_site: "espn", p_site_id: "77", p_name: "Eve's", p_season: 2026, p_person: "Eve" });
const { password } = await people();
say(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(password), "a password is made", password);
await no("the same league twice", admin, "add_league", { p_site: "sleeper", p_site_id: "123456", p_name: "x", p_season: 2026, p_person: "Al" }, "already added");
await no("an unknown league site", admin, "add_league", { p_site: "yahoo", p_site_id: "1", p_name: "x", p_season: 2026, p_person: "Al" });
await no("signed out: joining", null, "join_league", { p_password: password, p_person: "Nobody" });
await no("signed out: home", null, "my_home", {});
await no("signed out: people", null, "league_people", { p_league: id });

say((await call(db, joe, "join_league", { p_password: "WRONG", p_person: "Joe" })).problem, "a wrong password is turned away");
const asked = await call(db, joe, "join_league", { p_password: ` ${password.toLowerCase()} `, p_person: "Joe <i>" });
say(asked.league === "Test <b>League", "the right password works, in small letters too", JSON.stringify(asked));
await call(db, joe, "join_league", { p_password: password, p_person: "Joe" });
let sent = await mails();
say(sent.length === 1 && sent[0].to[0].email === "admin@practice.test", "one email, to that league's admin only", JSON.stringify(sent));
say(!sent[0].htmlContent.includes("<i>") && sent[0].htmlContent.includes(`#l/${id}/people`), "the email is safe and links to the request");
say((await home(joe)).leagues.length === 0 && (await home(joe)).requests[0].status === "waiting", "asking does not let anyone in");
say((await home(admin)).leagues[0].waiting === 1, "the admin sees one waiting");
const { requests: [r] } = await people();
for (const [who, me] of [["the joiner", joe], ["another league's admin", eve]]) {
  await no(`${who}: accepting the request`, me, "answer_request", { p_request: r.id, p_accept: true, p_team: "3" }, "Only the league's admin");
  await no(`${who}: seeing the people and password`, me, "league_people", { p_league: id }, "Only the league's admin");
  await no(`${who}: assigning a team`, me, "assign_team", { p_league: id, p_member: admin, p_team: "3" }, "Only the league's admin");
  await no(`${who}: a new password`, me, "new_password", { p_league: id }, "Only the league's admin");
  await no(`${who}: deleting the league`, me, "delete_league", { p_league: id }, "Only the league's admin");
}
await no("accepting without a team", admin, "answer_request", { p_request: r.id, p_accept: true, p_team: null }, "Choose a team");
await call(db, admin, "answer_request", { p_request: r.id, p_accept: true, p_team: "3" });
const joined = await home(joe);
say(joined.leagues[0]?.team === "3" && !joined.leagues[0].is_admin && !joined.requests.length, "accepted: in the league with that team, not an admin", JSON.stringify(joined));
say(!JSON.stringify(joined).includes(password.replace("-", "")), "a member is not shown the password");
await no("a member: seeing the password", joe, "league_people", { p_league: id }, "Only the league's admin");
say((await call(db, joe, "join_league", { p_password: password, p_person: "Joe" })).problem?.includes("already in"), "joining twice");
await call(db, admin, "assign_team", { p_league: id, p_member: joe, p_team: "5" });
await call(db, admin, "assign_team", { p_league: id, p_member: admin, p_team: "1" });
say((await home(joe)).leagues[0].team === "5", "the admin can change a team");

// Voting: the Game of the Week and the awards
await db.query("insert into public.gotw_weeks (season, week, kickoff) values (2099, 1, now() + interval '1 day'), (2099, 2, now() - interval '8 days')");
const S = { p_league: id, p_season: 2099 };
const game = { ...S, p_week: 1, p_a: "t1", p_b: "t5" };
await no("someone outside the league: seeing the votes", eve, "league_gotw_view", S, "not in this league");
await no("someone outside the league: voting", eve, "league_gotw_vote", { ...game, p_pick: "t1" }, "not in this league");
await no("signed out: voting", null, "league_gotw_vote", { ...game, p_pick: "t1" });
await no("a vote for a team not in the game", joe, "league_gotw_vote", { ...game, p_pick: "t3" }, "one of the two");
await no("a vote after kickoff", joe, "league_gotw_vote", { ...game, p_week: 2, p_pick: "t1" }, "closed");
await call(db, joe, "league_gotw_vote", { ...game, p_pick: "t1" });
await no("a second vote", joe, "league_gotw_vote", { ...game, p_pick: "t5" }, "already voted");
await no("a member entering a vote for a team", joe, "league_gotw_admin_vote", { ...game, p_team: "t2", p_pick: "t5" }, "Only the league's admin");
await call(db, admin, "league_gotw_admin_vote", { ...game, p_team: "t2", p_pick: "t5" });
await no("a vote on another game that week", admin, "league_gotw_vote", { ...game, p_b: "t4", p_pick: "t4" }, "changed");
const week = async (me) => (await call(db, me, "league_gotw_view", S)).weeks.find((w) => w.week === 1);
say((await week(joe)).voted === 2 && (await week(joe)).votes.length === 1 && (await week(admin)).votes.length === 2, "before kickoff a member sees only their own vote, the admin all of them", JSON.stringify([await week(joe), await week(admin)]));
await no("a member clearing a week", joe, "league_gotw_reset", { ...S, p_week: 1 }, "Only the league's admin");
await call(db, admin, "league_gotw_reset", { ...S, p_week: 1 });
say((await week(admin)).voted === 0 && !(await week(admin)).a, "the admin can clear a week");
const list = { MVP: [{ key: "s1", team: "t5" }, { key: "s2", team: "t9" }], "All Pro RB 1": [{ key: "s7" }], "All Pro RB 2": [{ key: "s7" }, { key: "s8" }] };
await no("a member opening the awards", joe, "league_award_set", { ...S, p_status: "open", p_nominees: list }, "Only the league's admin");
await no("voting before it opens", joe, "league_award_vote", { ...S, p_award: "MVP", p_nominee: "s2" }, "not open");
await call(db, admin, "league_award_set_one", { ...S, p_award: "MVP", p_status: "open", p_nominees: { MVP: list.MVP } });
await no("an award that is not open yet", joe, "league_award_vote", { ...S, p_award: "All Pro RB 1", p_nominee: "s7" }, "not open");
await no("a vote for their own player", joe, "league_award_vote", { ...S, p_award: "MVP", p_nominee: "s1" }, "itself");
await no("a vote for someone not nominated", joe, "league_award_vote", { ...S, p_award: "MVP", p_nominee: "zz" }, "nominees");
await call(db, joe, "league_award_vote", { ...S, p_award: "MVP", p_nominee: "s2" });
await no("voting twice for an award", joe, "league_award_vote", { ...S, p_award: "MVP", p_nominee: "s2" }, "already voted");
await call(db, admin, "league_award_set_one", { ...S, p_award: "All Pro", p_status: "open", p_nominees: { "All Pro RB 1": list["All Pro RB 1"], "All Pro RB 2": list["All Pro RB 2"] } });
await call(db, joe, "league_award_vote", { ...S, p_award: "All Pro RB 1", p_nominee: "s7" });
await no("the same player twice", joe, "league_award_vote", { ...S, p_award: "All Pro RB 2", p_nominee: "s7" }, "already picked");
const awards = (me) => call(db, me, "league_award_view", S);
say((await awards(joe)).mine.MVP === "s2" && !(await awards(joe)).counts.MVP && !(await awards(joe)).ballots.length && (await awards(admin)).counts.MVP.s2 === 1, "totals stay hidden from members while voting is open", JSON.stringify(await awards(joe)));
await call(db, admin, "league_award_set_one", { ...S, p_award: "MVP", p_status: "done" });
say((await awards(joe)).counts.MVP.s2 === 1 && !(await awards(joe)).counts["All Pro RB 1"], "once an award is over, everyone sees its totals");
await no("someone outside the league: seeing the awards", eve, "league_award_view", S, "not in this league");
say((await db.query("select count(*)::int as n from public.gotw_votes")).rows[0].n === 0, "none of it touched MPFFL's votes");

// What the admin sets, and photos
const PIC = "data:image/png;base64,iVBORw0KGgo=";
const look = (me) => call(db, me, "league_look", { p_league: id });
await call(db, admin, "save_look", { p_league: id, p_change: { pages: { kits: true }, name: "New Name" } });
await call(db, admin, "save_look", { p_league: id, p_change: { rules: "Be nice" } });
await call(db, admin, "save_photo", { p_league: id, p_spot: "team-3-kit1", p_data: PIC });
const seen = await look(joe);
say(seen.settings.pages.kits && seen.settings.rules === "Be nice" && seen.photos["team-3-kit1"], "a member sees what the admin set, and saving one part keeps the others", JSON.stringify(seen));
say((await home(joe)).leagues[0].name === "New Name", "the new league name shows on the start page");
say((await call(db, joe, "league_photos", { p_league: id, p_spots: ["team-3-kit1", "logo"] }))["team-3-kit1"] === PIC, "a member can open the photo");
for (const [who, me] of [["another league's admin", eve], ["someone in no league", zoe], ["signed out", null]]) {
  await no(`${who}: seeing the look`, me, "league_look", { p_league: id });
  await no(`${who}: seeing the photos`, me, "league_photos", { p_league: id, p_spots: ["team-3-kit1"] });
}
for (const [who, me] of [["a member", joe], ["another league's admin", eve], ["signed out", null]]) {
  await no(`${who}: changing the look`, me, "save_look", { p_league: id, p_change: { rules: "x" } }, me ? "Only the league's admin" : "");
  await no(`${who}: adding a photo`, me, "save_photo", { p_league: id, p_spot: "logo", p_data: PIC }, me ? "Only the league's admin" : "");
  await no(`${who}: removing a photo`, me, "save_photo", { p_league: id, p_spot: "team-3-kit1", p_data: null }, me ? "Only the league's admin" : "");
}
await no("an unknown setting", admin, "save_look", { p_league: id, p_change: { password: "x" } }, "cannot be saved");
await no("too much text", admin, "save_look", { p_league: id, p_change: { rules: "x".repeat(210000) } }, "too much");
say((await look(joe)).settings.rules === "Be nice", "a refused save changes nothing");
for (const spot of ["team-3-helmet2", "team-3-pants3"]) {
  await call(db, admin, "save_photo", { p_league: id, p_spot: spot, p_data: PIC });
  say((await look(admin)).photos[spot], `a photo at ${spot}`);
  await call(db, admin, "save_photo", { p_league: id, p_spot: spot, p_data: null });
}
await no("a photo in an unknown place", admin, "save_photo", { p_league: id, p_spot: "team-3-hat", p_data: PIC });
await no("a file that is not a photo", admin, "save_photo", { p_league: id, p_spot: "logo", p_data: "data:image/svg+xml;base64,AAAA" });
await no("code dressed up as a photo", admin, "save_photo", { p_league: id, p_spot: "logo", p_data: 'data:image/png;base64,AA" onerror="x' });
await no("a photo that is too big", admin, "save_photo", { p_league: id, p_spot: "logo", p_data: `data:image/png;base64,${"A".repeat(400001)}` }, "too big");
await db.query("update public.league_photos set size = 19999990 where league_id = $1", [id]);
await no("a photo past the space limit", admin, "save_photo", { p_league: id, p_spot: "logo", p_data: PIC }, "out of photo space");
await call(db, admin, "save_photo", { p_league: id, p_spot: "team-3-kit1", p_data: PIC });
say((await look(admin)).photos["team-3-kit1"] !== seen.photos["team-3-kit1"], "a full league can still swap a photo");
await call(db, admin, "save_photo", { p_league: id, p_spot: "team-3-kit1", p_data: null });
say(!Object.keys((await look(admin)).photos).length, "the admin can remove a photo");
await call(db, admin, "save_look", { p_league: id, p_change: { name: "Test <b>League" } });

await call(db, zoe, "join_league", { p_password: password, p_person: "Zoe" });
await call(db, admin, "answer_request", { p_request: (await people()).requests[0].id, p_accept: false, p_team: null });
await call(db, zoe, "cancel_request", { p_request: (await home(zoe)).requests[0].id });
say((await call(db, zoe, "join_league", { p_password: password, p_person: "Zoe" })).problem?.includes("tomorrow"), "declined: cannot ask again straight away");
say((await mails()).length === 2, "and sends no more email");
await call(db, admin, "new_password", { p_league: id });
say((await people()).password !== password && (await call(db, eve, "join_league", { p_password: password, p_person: "Eve" })).problem, "an old password stops working");
for (let i = 0; i < 9; i++) await call(db, eve, "join_league", { p_password: `BAD${i}`, p_person: "Eve" });
say((await call(db, eve, "join_league", { p_password: (await people()).password, p_person: "Eve" })).problem?.includes("Too many"), "guessing is stopped after 10 wrong tries");
await call(db, admin, "assign_team", { p_league: id, p_member: admin, p_team: "2" });
{
  const spam = await user("spam@practice.test"); const before = (await mails()).length; const now = (await people()).password;
  for (let i = 0; i < 15; i++) { await call(db, spam, "join_league", { p_password: now, p_person: "Spam" }); const q = (await home(spam)).requests[0]; if (q) await call(db, spam, "cancel_request", { p_request: q.id }); }
  say((await mails()).length - before === 10, "asking over and over is stopped", String((await mails()).length - before));
}
await no("the admin leaving", admin, "leave_league", { p_league: id }, "cannot leave");
await no("removing the admin", admin, "remove_member", { p_league: id, p_member: admin }, "cannot be removed");
await call(db, admin, "remove_member", { p_league: id, p_member: joe });
say(!(await home(joe)).leagues.length, "a removed member is out");
for (const t of ["leagues", "members", "join_requests", "password_tries", "site_settings"]) for (const role of ["anon", "authenticated"]) {
  let open = true;
  try { await db.transaction(async (tx) => { await tx.exec(`set local role ${role}`); await tx.query(`select * from public.${t}`); }); } catch { open = false; }
  say(!open, `${role} cannot read ${t}`);
}
// MPFFL's own accounts
{
  say(!await profile(joe), "someone new here is not on MPFFL's list");
  await call(db, joe, "mpffl_arrive", {});
  say((await profile(joe)).email === "joe@practice.test" && !(await profile(joe)).is_admin && !(await profile(joe)).team_id, "signing in to MPFFL puts them on it, with no team and no powers");
  const old = await user("old@practice.test", "google", "2 days"); await home(old);
  say(await profile(old), "an MPFFL account waiting for its team stays");
  const owner = await user("owner@practice.test"); await db.query("update public.profiles set team_id = 'trey' where id = $1", [owner]); await home(owner);
  const boss = await user("boss@practice.test"); await db.query("update public.profiles set is_admin = true where id = $1", [boss]); await home(boss);
  await call(db, owner, "mpffl_arrive", {});
  say((await profile(owner))?.team_id === "trey" && (await profile(boss))?.is_admin, "MPFFL owners and the commissioner keep their team and powers");
  await no("an MPFFL owner: seeing MPFFL's password", owner, "mpffl_password", {}, "Only the commissioner");
  await no("a league's admin: seeing MPFFL's password", admin, "mpffl_password", {}, "Only the commissioner");
  await no("a league's admin: changing MPFFL's password", admin, "mpffl_password", { p_new: true }, "Only the commissioner");
  await no("signed out: seeing MPFFL's password", null, "mpffl_password", {});
  const pass = await call(db, boss, "mpffl_password", {});
  say(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(pass) && pass === await call(db, boss, "mpffl_password", {}), "the commissioner gets MPFFL's password, the same each time");
  const nia = await user("nia@practice.test"); await home(nia); const before = (await mails()).length;
  say((await call(db, nia, "join_league", { p_password: pass.toLowerCase(), p_person: "Nia <b>" })).mpffl, "MPFFL's password works");
  await call(db, nia, "join_league", { p_password: pass, p_person: "Nia" }); await home(nia);
  const row = await profile(nia); const mail = (await mails()).slice(before);
  say(row && !row.team_id && !row.is_admin, "they are on MPFFL's list with no team, and stay on it");
  say(mail.length === 1 && mail[0].to[0].email === "boss@practice.test" && !mail[0].htmlContent.includes("<b>\"") && mail[0].htmlContent.includes("Nia &lt;b&gt;") && mail[0].htmlContent.includes("/#account"), "one email, to the commissioner", JSON.stringify(mail));
  say((await call(db, owner, "join_league", { p_password: pass, p_person: "Owner" })).problem?.includes("already in MPFFL") && (await profile(owner)).team_id === "trey", "an MPFFL owner typing it changes nothing");
  const next = await call(db, boss, "mpffl_password", { p_new: true }); const late = await user("late@practice.test");
  say(next !== pass && (await call(db, late, "join_league", { p_password: pass, p_person: "Late" })).problem, "MPFFL's old password stops working");
  const unproven = await user("someone@practice.test", "email");
  await no("an email that was never checked", unproven, "my_home", {}, "Google");
  await no("an email that was never checked: joining", unproven, "join_league", { p_password: "A", p_person: "B" }, "Google");
  await no("signed out: arriving at MPFFL", null, "mpffl_arrive", {});
}
await no("calling a helper directly", admin, "x_password", {}, "permission denied");
await call(db, admin, "delete_league", { p_league: id });
say(!(await home(admin)).leagues.length && (await home(eve)).leagues[0].id === other, "deleting one league leaves the others");
console.log(bad ? `${bad} FAILED` : "All good");
process.exit(bad ? 1 : 0);
