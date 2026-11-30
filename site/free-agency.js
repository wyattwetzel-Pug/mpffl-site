/* The Free Agency page: everyone nobody has in the ESPN league (free agents and players on waivers),
   by position, ordered by ESPN's projection for this week. The data comes with the rest of the ESPN data. */
(function () {
  "use strict";

  const POSITIONS = ["QB", "RB", "WR", "TE", "K"];
  const STEP = 60; // how many players show at first, and each "Show more" adds
  const FOOTBALL = '<svg viewBox="0 0 40 40" aria-hidden="true"><g transform="rotate(-38 20 20)"><path d="M3 20c4-8 10-11.500 17-11.500S33 12 37 20c-4 8-10 11.500-17 11.500S7 28 3 20Z"/>' +
    '<path class="laces" d="M13 20h14M16 17.500v5M20 17.500v5M24 17.500v5"/></g></svg>';
  const FIND = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.500" cy="10.500" r="6.500"/><path d="m15.500 15.500 5 5"/></svg>';

  let ctx; // { esc, espn(), redraw() }
  let position = "QB";
  let query = "";
  let shown = STEP;

  const searchable = (text) => text.toLowerCase().replace(/[^a-z ]/g, "");
  const one = (n) => (n || 0).toFixed(1);
  const everyone = () => ctx.espn().data?.free || null;

  function face(player) {
    const initials = player.name.split(" ").slice(0, 2).map((word) => word[0]).join("");
    const photo = /^\d+$/.test(player.sleeper || "") ? `<img src="https://sleepercdn.com/content/nfl/players/thumb/${player.sleeper}.jpg" alt="" ` +
      'referrerpolicy="no-referrer" onerror="this.remove()">' : "";
    return `<span class="face" aria-hidden="true">${ctx.esc(initials)}${photo}</span>`;
  }

  // This week's game: when it is, how it is going, or a bye.
  function game(player) {
    const g = player.game;
    if (!g) return player.nfl === "FA" ? "No NFL team" : "Bye";
    if (g.state !== "pre") return `${g.opp} · ${g.state === "post" ? "Final" : g.detail}`;
    // Kickoff in this computer's time, kept short: "Sun 10a", "Sun 1:25p".
    const start = new Date(g.start);
    const hour = start.getHours() % 12 || 12;
    const minute = start.getMinutes() ? `:${String(start.getMinutes()).padStart(2, "0")}` : "";
    return `${g.opp} · ${start.toLocaleDateString("en-US", { weekday: "short" })} ${hour}${minute}${start.getHours() < 12 ? "a" : "p"}`;
  }

  function list() {
    const q = searchable(query.trim());
    // Highest projection first; level players are ordered by the season's points.
    const ordered = everyone().filter((p) => p.pos === position)
      .sort((a, b) => b.proj - a.proj || (b.total || 0) - (a.total || 0) || a.name.localeCompare(b.name))
      .map((p, i) => ({ p, rank: i + 1 }));
    // Searching keeps each player's rank.
    const matches = ordered.filter(({ p }) => searchable(p.name).includes(q));
    const items = matches.slice(0, shown).map(({ p, rank }) => {
      const started = p.game && p.game.state !== "pre";
      const notes = [p.waivers && "On waivers", p.injury && `Injury: ${p.injury}`].filter(Boolean).join(" · ");
      return `<li><button type="button" class="playerlink" data-player="${ctx.esc(p.name)}" data-sleeper="${ctx.esc(p.sleeper || "")}">` +
        `<b class="rank">${rank}</b>${face(p)}<span><span class="pname">${ctx.esc(p.name)}</span>` +
        `<small>${ctx.esc(p.nfl)} · ${ctx.esc(game(p))}</small><small>${one(p.total)} pts · ${one(p.average)} avg</small>` +
        `${notes ? `<em>${ctx.esc(notes)}</em>` : ""}</span>` +
        `<span class="projected"><b>${one(p.proj)}</b><small>proj</small>${started ? `<small class="actual">${one(p.points)} pts</small>` : ""}</span></button></li>`;
    }).join("");
    if (!items) return `<p class="sub">No free ${position} matches.</p>`;
    const more = matches.length > shown ? `<button type="button" data-act="free-more">Show more (${matches.length - shown} left)</button>` : "";
    return `<ul class="poolgrid">${items}</ul>${more}`;
  }

  function heading(sub) {
    return `<div class="livehead poolhead"><div><p class="eyebrow">League</p><h1>Free Agency</h1><p class="sub">${sub}</p></div></div>`;
  }

  window.FREE_AGENCY = {
    attach(helpers) {
      ctx = helpers;
      const page = document.getElementById("page");
      page.addEventListener("click", (event) => {
        if (event.target.closest('button[data-act="free-more"]')) {
          shown += STEP;
          document.getElementById("free-list").innerHTML = list();
          return;
        }
        const tab = event.target.closest("button[data-free-pos]");
        if (!tab) return;
        position = tab.dataset.freePos;
        shown = STEP;
        ctx.redraw();
        page.querySelector(`button[data-free-pos="${position}"]`)?.focus({ preventScroll: true });
      });
      page.addEventListener("input", (event) => {
        if (event.target.id !== "free-search") return;
        query = event.target.value;
        shown = STEP;
        document.getElementById("free-list").innerHTML = list();
      });
    },
    render() {
      const { data, live } = ctx.espn();
      if (!everyone()) {
        return `<div class="freeagents">${heading("Players nobody has in your ESPN league.")}` +
          `<section class="card"><p>${window.MPFFL_ONLINE ? "The list from ESPN has not loaded. Try again in a few minutes."
            : "The list comes from ESPN and needs Start MPFFL and an internet connection. It appears here as soon as ESPN answers."}</p></section></div>`;
      }
      const updated = new Date(data.updated).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      const tabs = POSITIONS.map((pos) => `<button type="button" data-free-pos="${pos}" aria-pressed="${pos === position}">${pos} ` +
        `<small>${everyone().filter((p) => p.pos === pos).length}</small></button>`).join("");
      return `<div class="freeagents">${heading(`Week ${data.week} free agents and waivers in your ESPN league. ${live || window.MPFFL_ONLINE ? `Updated ${updated}.` : `Saved copy from ${updated}; not live.`}`)}` +
        `<div class="poolview"><div class="toggle positions">${tabs}</div><section class="card"><div class="poolcardhead">` +
        `<span class="poolball">${FOOTBALL}</span><div><h2>Available ${position}s</h2>` +
        `<p class="note">Ordered by ESPN’s projected points for Week ${data.week}, left to right and then down. “On waivers” players need a claim.</p></div>` +
        `<label class="poolfind">${FIND}<input type="search" id="free-search" value="${ctx.esc(query)}" placeholder="Search players..." aria-label="Search players" autocomplete="off"></label></div>` +
        `<div id="free-list">${list()}</div></section></div></div>`;
    },
  };
})();
