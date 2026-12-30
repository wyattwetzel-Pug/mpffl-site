/* A team's History tab: how long the team has been in the league, who has owned it, and how every season went.
   Seasons come from the weekly scores in data.js. Who owned a team is not in the league sheet, so it is kept in OWNERS
   below: edit it by hand when a team changes hands (see the README, "History tab").

   OWNERS[team id] = { joined: first season in the league, owners: [{ name, from, to }, ...] }
   "from" is the first season that owner had the team; "to" is the last (leave it out for the current owner).
   A team that is not listed here began in LEAGUE_STARTED with an owner named like the team. */
(function () {
  "use strict";

  const G = window.GUEST; // a league someone added: its seasons are the ones its site has
  const LEAGUE_STARTED = G ? 0 : 2025;
  const REBRANDS_FROM = G ? G.kitYears[0] : 2027; // teams start choosing logos and helmets this season; earlier seasons read N/A
  // The 2027 look a team has sent, off its uniform sheet. The table shows 2027 before that season starts.
  const next = (name, city, logo, helmet, abbr) => ({ from: REBRANDS_FROM, name, city, abbr,
    logo: logo && `art/logos/${logo}.png`, helmet: helmet && `art/helmets/${helmet}.png` });
  const OWNERS = {
    // Every other team has had one owner since 2025, named like the team. To add a change of hands, copy this one:
    marco: { joined: 2025, owners: [{ name: "Zach Sokol", from: 2025, to: 2025 }, { name: "Marco", from: 2026 }] },
    // A co-owner is shown beside the owner in the Team Identity table for the seasons they shared the team.
    robby: { joined: 2025, owners: [{ name: "Robby", from: 2025 }], coOwners: [{ name: "Noah", from: 2026 }] },
  };

  /* IDENTITY[team id] = a list of looks the team has had: { from, to, name, city, logo, helmet }. "from" is the first season of
     the look and "to" the last (leave "to" out for the current one). name, city and abbr (the short letters, like "ABB") are words; logo and helmet are picture paths
     (for example "art/logos/wyatt.png"). Anything left out is the team's current name and a dash for the city; a season before REBRANDS_FROM (2027) shows N/A for the logo and helmet unless given, and later seasons show the team's current helmet and logo (if it has one). Copy this example into the object, once for each change the team went through:
       wyatt: [{ from: 2025, to: 2025, name: "Old Name", city: "Madison", logo: "art/logos/wyatt-2025.png" }, { from: 2026, city: "Madison" }] */
  const IDENTITY = {
    wyatt: [{ from: 2025, to: 2025, name: "PugLover", city: "Menlo Park", abbr: "PGL" },
      { from: 2026, to: 2026, name: "Pug", city: "Menlo Park", abbr: "PGL", logo: "art/logos/wyatt-2026.png", helmet: "art/helmets/pug.png" },
      next("West District", "Menlo Park", "wyatt", "xo", "WD")],
    "will-t": [{ from: 2025, to: 2025, name: "Pigskin", city: "Portland", abbr: "PSW", logo: "art/logos/will-t-2025.png", helmet: "art/helmets/pigskin.png" },
      { from: 2026, to: 2026, name: "Aiken Win", city: "San Mateo", abbr: "AW", logo: "art/logos/will-t.png", helmet: "art/helmets/aw.png" }, next("Aiken Win", "San Mateo", "will-t", "aw", "AW")],
    robby: [{ from: 2025, to: 2025, name: "Bukkak Boys", city: "Bayou", abbr: "BUK", helmet: "art/helmets/bukkak.png" },
      { from: 2026, to: 2026, name: "Bukkak Boys", city: "Bayou", abbr: "BUK", logo: "art/logos/robby-2026.png", helmet: "art/helmets/bukkak.png" },
      next("Bukkak Boys", "Bayou", "robby", "bukkak", "BUK")],
    marco: [{ from: 2025, to: 2025, name: "Zsokl", city: "Ann Arbor", abbr: "ZKL" }, { from: 2026, to: 2026, name: "Swift", city: "Seattle", abbr: "SSM", logo: "art/logos/marco.png", helmet: "art/helmets/swift.png" }, next("Swift", "Seattle", "marco", "swift", "SSM")],
    trey: [{ from: 2025, to: 2025, name: "Birky Bags", city: "Albuquerque", abbr: "ABB" },
      { from: 2026, to: 2026, name: "Birky Bags", city: "Albuquerque", abbr: "ABB", logo: "art/logos/trey.png", helmet: "art/helmets/bb.png" },
      next("Birky Bags", "Albuquerque", "trey", "bb", "ABB")],
    xavier: [{ from: 2025, to: 2025, name: "Xavier" }, { from: 2026, to: 2026, name: "X-Men", city: "EPA", abbr: "XM", logo: "art/logos/xavier.png", helmet: "art/helmets/xmen.png" }, next("X-Men", "EPA", "xavier", "xmen", "XM")],
    ludda: [{ from: 2025, to: 2025, name: "Buuls", city: "Baltimore", abbr: "BAB" },
      { from: 2026, to: 2026, name: "Buuls", city: "Sweden", abbr: "SWB", logo: "art/logos/ludda.png", helmet: "art/helmets/bulls.png" },
      next("Buuls", "Sweden", "ludda", "bulls", "SWB")],
    adrian: [{ from: 2025, to: 2025, name: "Strib Club", city: "San Diego", abbr: "SC", logo: "art/logos/adrian-2026.png", helmet: "art/helmets/strib.png" }, { from: 2026, to: 2026, name: "Strib Club", city: "San Diego", abbr: "SC", logo: "art/logos/adrian-2026.png", helmet: "art/helmets/strib.png" }, next("Dick N Delly", "San Diego", "adrian", "dnd", "SSC")],
    diego: [{ from: 2025, to: 2025, name: "Cero", city: "Cicero", abbr: "CC" }, { from: 2026, to: 2026, name: "Cero Fears", city: "Cicero", abbr: "CCF", logo: "art/logos/diego.png", helmet: "art/helmets/cero.png" }, next("Cero Fears", "Cicero", "diego", "cero", "CCF")],
    dalton: [{ from: 2025, to: 2025, name: "Dalton" }, { from: 2026, to: 2026, city: "Detroit", abbr: "DAP", logo: "art/logos/dalton.png", helmet: "art/helmets/dalt.png" }, next("Dalt and Pep", "Detroit", "dalton", "dalt", "DAP")],
    "griff-x-lucca": [{ from: 2025, to: 2025, name: "Griff x Lucca" },
      { from: 2026, to: 2026, name: "LG Monarchs", city: "Milwaukee", abbr: "MLM", logo: "art/logos/griff-x-lucca.png", helmet: "art/helmets/monarchs.png" },
      next("LG Monarchs", "Milwaukee", "griff-x-lucca", "monarchs", "MLM")],
    dylan: [{ from: 2025, to: 2025, name: "Dylan" }, { from: 2026, to: 2026, name: "Dyl", abbr: "DYL", logo: "art/logos/dylan.png", helmet: "art/helmets/pickle.png" }, next("Dyl", "", "dylan", "pickle", "DYL")],
    qasim: [{ from: 2025, to: 2025, name: "Qasim" }, { from: 2026, to: 2026, name: "Qasanova", abbr: "QAS", logo: "art/logos/qasim.png", helmet: "art/helmets/laurel.png" }, next("Qasanova", "", "qasim", "laurel", "QAS")],
    "rob-t": [{ from: 2025, to: 2025, name: "Rob" }, { from: 2026, to: 2026, name: "Robweilers", abbr: "RWL", logo: "art/logos/rob-t.png", helmet: "art/helmets/rotty.png" }, next("Robweilers", "", "rob-t", "rotty", "RWL")],
    "zane-x-charlie": [{ from: 2025, to: 2026, name: "Zane x Charlie" }, next("Elite", "New England", "zane-x-charlie", "elite", "NEE")],
  };

  let h; // helpers handed over by app.js: { league, esc, teams, clubName }

  const place = (n) => `${n}${[, "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const points = (n) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // What the commissioner has changed under Branding > Teams & Photos: { years: { 2025: { city, name, abbr, owner } }, name: this season's name }.
  const PARTS = ["city", "name", "abbr", "owner"];
  const changed = (team, year) => {
    const mine = window.TEAM_HISTORY?.(team.id)?.years?.[year];
    return Object.fromEntries(PARTS.filter((k) => typeof mine?.[k] === "string").map((k) => [k, mine[k].slice(0, 60)]));
  };
  const split = (names) => names.split(",").map((n) => n.trim()).filter(Boolean);

  // The seasons the league has games for, and this one. (A league in its first year has an empty season before it.)
  const playedYears = () => [...new Set(h.league.teams.flatMap((t) => Object.keys(t.seasons).filter((y) => t.seasons[y].length).map(Number)).concat(h.league.season))];
  // Earlier seasons the commissioner added under Branding > Teams & Photos. Until it is typed in, each reads like the season after it.
  const addedYears = () => {
    const real = playedYears();
    const saved = window.ADDED_SEASONS?.();
    return Array.isArray(saved) ? [...new Set(saved)].filter((y) => Number.isInteger(y) && y > 1900 && y < Math.min(...real)) : [];
  };

  // The season listed after one that was added (years in between may have been left out).
  const after = (year) => Math.min(...[...playedYears(), ...addedYears()].filter((y) => y > year));

  function usualOwners(team) {
    const given = OWNERS[team.id];
    const started = given?.joined || LEAGUE_STARTED || Math.min(...playedYears());
    const joined = Math.min(started, ...addedYears());
    const owners = given?.owners?.length ? given.owners : [{ name: team.owner || team.name, from: started }];
    return { joined, owners: owners.map((o) => (o.from === started ? { ...o, from: joined } : o)), coOwners: given?.coOwners || [] };
  }
  const ownerIn = (info, year) => [...info.owners].sort((a, b) => b.from - a.from).find((o) => o.from <= year && (!o.to || year <= o.to));

  // Everyone who had the team in a season, the owner first and then any co-owners. The season to come follows this one.
  function peopleIn(team, year) {
    const mine = split(changed(team, year).owner || "");
    if (mine.length) return mine;
    const now = h.league.season;
    if (year > now && changed(team, now).owner) return peopleIn(team, now);
    if (addedYears().includes(year)) return peopleIn(team, after(year));
    const info = usualOwners(team);
    const owner = ownerIn(info, year);
    return owner ? [owner.name, ...info.coOwners.filter((o) => o.from <= year && (!o.to || year <= o.to)).map((o) => o.name)] : [];
  }
  function ownersOf(team) {
    const info = usualOwners(team);
    const now = h.league.season;
    const years = seasonsOf(team, info).reverse();
    if (!years.some((y) => changed(team, y).owner)) return info;
    const owners = [];
    for (const [i, year] of years.entries()) {
      const [name] = peopleIn(team, year);
      const last = owners[owners.length - 1];
      if (!name) continue;
      if (last?.name === name && last.to === years[i - 1]) last.to = year; else owners.push({ name, from: year, to: year });
    }
    for (const o of owners) if (o.to === now) delete o.to;
    return { ...info, owners };
  }

  // Regular season results for one season.
  function regular(team, year) {
    const r = { w: 0, l: 0, t: 0, pf: 0, pa: 0, played: 0 };
    for (const g of team.seasons[year] || []) {
      if (g.pf === null || g.round || g.week > h.league.regularWeeks) continue;
      if (g.pf > g.pa) r.w++;
      else if (g.pf < g.pa) r.l++;
      else r.t++;
      r.pf += g.pf;
      r.pa += g.pa;
      r.played++;
    }
    r.pct = r.played ? (r.w + r.t / 2) / r.played : 0;
    return r;
  }

  // Where the team finished in the regular season, among every team that played that year.
  function finish(team, year) {
    const rows = h.league.teams.map((t) => ({ id: t.id, ...regular(t, year) })).filter((r) => r.played)
      .sort((a, b) => b.pct - a.pct || b.pf - a.pf);
    const at = rows.findIndex((r) => r.id === team.id);
    return at < 0 ? null : at + 1;
  }

  // How the season ended: the champion, the round that ended it, or no playoffs.
  function ending(team, year) {
    const games = (team.seasons[year] || []).filter((g) => g.round);
    const done = year < h.league.season;
    if (done && !team.seasons[year]?.length) return { text: "–", kind: "none" }; // a season that was added
    if (!games.length) return { text: done ? "Missed the playoffs" : "Season in progress", kind: done ? "missed" : "live" };
    const played = games.filter((g) => g.pf !== null);
    const lost = (g) => g.pf < g.pa;
    const title = games.find((g) => g.round === "Title");
    if (title && title.pf !== null) return title.pf > title.pa ? { text: "Champion", kind: "champ" } : { text: "Runner-up", kind: "final" };
    const second = games.find((g) => g.round === "Round 2");
    const first = games.find((g) => g.round === "Round 1");
    if (second && second.pf !== null && lost(second)) return { text: "Lost the conference championship", kind: "playoff" };
    if (first && first.pf !== null && lost(first)) return { text: "Lost in the wild card round", kind: "playoff" };
    return { text: played.length ? "In the playoffs" : "Made the playoffs", kind: "live" };
  }

  const tile = (label, value, note = "") =>
    `<div class="histtile"><span>${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ""}</div>`;

  // What the team was called, where it played from, and what its logo and helmet looked like, season by season.
  function lookOf(team, year, mine = changed(team, year)) {
    const set = IDENTITY[team.id] || [];
    const { city, name, abbr } = addedYears().includes(year) ? lookOf(team, after(year)) : {};
    const look = set.find((l) => l.from <= year && (!l.to || year <= l.to)) || { city, name, abbr };
    // Seasons before the rebrands have no logo or helmet picture unless IDENTITY gives one: they show N/A.
    const past = year < REBRANDS_FROM;
    const coming = year > h.league.season; // not started yet: only what the team has sent is shown
    const logo = look.logo || (!past && !coming && window.HELMETS?.hasLogo(team.id) ? window.HELMETS.logo(team.id) : "");
    const helmet = look.helmet || (!past && !coming && window.HELMETS?.has(team.id) ? window.HELMETS.src(team.id) : "");
    return { past, name: mine.name || (year === h.league.season && window.TEAM_HISTORY?.(team.id)?.name) || look.name || (coming ? "" : h.clubName(team)),
      city: mine.city ?? look.city ?? "", abbr: mine.abbr ?? look.abbr ?? "", logo, helmet };
  }
  // The seasons the Team Identity table lists, newest first: every one played, and the one the new looks start in.
  const listed = (years) => (years.includes(REBRANDS_FROM) ? years : [REBRANDS_FROM, ...years]);
  const seasonsOf = (team, info) => [...playedYears(), ...addedYears()].filter((y) => y >= info.joined).sort((a, b) => b - a);
  // The same seasons for the Branding page to change, with what each would say if nothing had been changed.
  function rows(id) {
    const team = h.league.teams.find((t) => t.id === id);
    if (!team) return [];
    const info = usualOwners(team);
    return listed(seasonsOf(team, info)).map((year) => {
      const { name, city, abbr } = lookOf(team, year);
      const usual = lookOf(team, year, {});
      return { year, now: year === h.league.season, next: year > h.league.season, city, name, abbr, owner: peopleIn(team, year).join(", "), usual: { city: usual.city, name: usual.name, abbr: usual.abbr } };
    });
  }

  // What the Add Past Season page starts a season with: the same as the season after it.
  function preview(id, year) {
    const team = h.league.teams.find((t) => t.id === id);
    const { name, city, abbr } = lookOf(team, after(year));
    return { city, name, abbr, owner: peopleIn(team, after(year)).join(", ") };
  }

  function identity(team, years) {
    const esc = h.esc;
    const picture = (src, kind, past) => (src ? `<img class="histpic ${kind}" src="${esc(src)}" alt="" onerror="this.remove()">` : past ? "N/A" : "–");
    const rows = listed(years).map((y) => {
      const l = lookOf(team, y);
      const mark = y === h.league.season ? " <small>now</small>" : y > h.league.season ? " <small>next</small>" : "";
      return `<tr><td class="year">${y}${mark}</td><td>${l.city ? esc(l.city) : "–"}</td>` +
        `<td><b class="nohelm">${esc(l.name || "–")}</b></td><td>${l.abbr ? esc(l.abbr) : "–"}</td><td>${esc(peopleIn(team, y).join(", ")) || "–"}</td><td class="pic">${picture(l.logo, "logo", l.past)}</td><td class="pic">${picture(l.helmet, "helmet", l.past)}</td></tr>`;
    }).join("");
    return `<section class="card histcard histseasons histidentity"><h2>Team Identity by Season</h2><div class="scroll"><table><thead><tr>` +
      `<th>Season</th><th>City</th><th>Team Name</th><th>Abbreviation</th><th>Owner</th><th class="pic">Logo</th><th class="pic">Helmet</th></tr></thead>` +
      `<tbody>${rows || '<tr><td colspan="7">No seasons yet.</td></tr>'}</tbody></table></div></section>`;
  }

  function render(team) {
    const esc = h.esc;
    const info = ownersOf(team);
    const now = h.league.season;
    const years = seasonsOf(team, info);
    const current = ownerIn(info, now) || info.owners[info.owners.length - 1];
    const since = Math.min(...info.owners.filter((o) => o.name === current.name).map((o) => o.from));
    // Added up from the seasons listed below, so the tile always matches the table.
    const total = years.reduce((n, y) => {
      const r = regular(team, y);
      const kind = ending(team, y).kind;
      return { w: n.w + r.w, l: n.l + r.l, t: n.t + r.t, titles: n.titles + (kind === "champ" ? 1 : 0), trips: n.trips + (["champ", "final", "playoff"].includes(kind) || (team.seasons[y] || []).some((g) => g.round) ? 1 : 0) };
    }, { w: 0, l: 0, t: 0, titles: 0, trips: 0 });
    const seasonsIn = (from, to) => years.filter((y) => y >= from && y <= to).length;
    const won = (y) => Boolean(team.seasons[y]?.length) && h.divisionWinners(y).includes(team.id);
    const divisionTitles = years.filter(won).length;

    const tiles = tile("In the league since", info.joined, plural(seasonsIn(info.joined, now), "season")) +
      tile("Current owner", esc(current.name), `since ${since}`) +
      tile("Owners", info.owners.length, info.owners.length === 1 ? "has never changed hands" : "over the years") +
      tile("Regular season record", `${total.w}-${total.l}${total.t ? `-${total.t}` : ""}`, `${plural(total.titles, "title")}, ${plural(divisionTitles, "division title")}, ${plural(total.trips, "playoff trip")}`);

    const owners = [...info.owners].sort((a, b) => b.from - a.from).map((o) => {
      const last = o.to || now;
      const span = o.to ? (o.to === o.from ? `${o.from}` : `${o.from} – ${o.to}`) : `${o.from} – Present`;
      return `<li${o.to ? "" : ' class="now"'}><span class="histdot" aria-hidden="true"></span><div><b>${esc(o.name)}</b>` +
        `<small>${span} · ${plural(seasonsIn(o.from, last), "season")}${o.to ? "" : " · Current owner"}</small></div></li>`;
    }).join("");

    const rows = years.map((y) => {
      const r = regular(team, y);
      const end = ending(team, y);
      const rank = finish(team, y);
      const owner = ownerIn(info, y);
      const rec = `${r.w}-${r.l}${r.t ? `-${r.t}` : ""}`;
      const label = y === now ? `${y} <small>so far</small>` : y;
      return `<tr><td class="year">${label}</td><td>${owner ? esc(owner.name) : "–"}</td><td class="num">${r.played ? rec : "–"}</td>` +
        `<td class="num">${r.played ? points(r.pf) : "–"}</td><td class="num">${r.played ? points(r.pa) : "–"}</td>` +
        `<td class="num">${rank ? place(rank) : "–"}</td><td>${end.kind === "none" ? end.text : `<span class="histend ${end.kind}">${end.text}</span>`}${won(y) ? ' <span class="histend divtitle">Division champion</span>' : ""}</td></tr>`;
    }).join("");

    return `<div class="histpage nohelm"><section class="card histcard"><h2>${esc(team.name)} History</h2>` +
      `<div class="histtiles">${tiles}</div></section>` + identity(team, years) +
      `<div class="histcols"><section class="card histcard"><h2>Ownership</h2><ol class="histowners">${owners}</ol></section>` +
      `<section class="card histcard histseasons"><h2>Season by Season</h2><div class="scroll"><table><thead><tr>` +
      `<th>Season</th><th>Owner</th><th class="num">Record</th><th class="num">Points For</th><th class="num">Points Against</th><th class="num">Finish</th><th>Result</th>` +
      `</tr></thead><tbody>${rows || '<tr><td colspan="7">No seasons yet.</td></tr>'}</tbody></table></div>` +
      `<p class="note">Finish is the regular season place among all ${h.league.teams.length} teams, by record and then points scored.</p></section></div></div>`;
  }

  window.HISTORY = { attach: (helpers) => { h = helpers; }, render, rows, preview, years: () => ({ played: playedYears().sort((a, b) => b - a), added: addedYears().sort((a, b) => b - a) }) };
})();
