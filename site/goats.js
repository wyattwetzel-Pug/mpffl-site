/* A team's Hall Of Fame tab (called Goats in the code): every team has the same hall of glass capsules, made from the owner's
   picture, with the league's entry rules under it. The picture is in layers, all measured on a 1806 x 1173 stage: the room,
   six capsules and the bar. The capsules rest evenly spaced along the wall and light up gold under the pointer; click one
   (or an arrow) and its glass slides open from left to right, the player walks out to stand in the middle of the platform and the
   bar slides up. Click them or the capsule again (or press Escape) to send them back and close the glass. An empty capsule
   only opens and closes.

   Who is in the capsules: INDUCTEES[team id], added by hand. Each has the capsule number (1-6, left to right), a full-length
   cut-out picture with nothing behind it, and only what they did for that franchise. On phones the bar's words would be too
   small to read, so the same details show in a card under the hall instead. */
(function () {
  "use strict";

  const ART = "art/goats/wyatt/"; // made from Wyatt's picture, used by every team
  // 2025 stats are weeks 1-17 (playoffs 15-17, title game 17), standard PPR.
  const INDUCTEES = {
    ludda: [
      { cap: "3", name: "Bijan Robinson", about: "RB · With Ludda in 2025", photo: "art/goats/ludda/bijan-robinson.webp",
        stats: [["Games", "16"], ["Points", "363.5"], ["Per game", "22.7"], ["Playoff pts", "99.2"], ["Title game", "39.9"]],
        path: "champion", accolades: ["2025 League Champion", "Champion Path inductee"] },
      { cap: "4", name: "Josh Allen", about: "QB · With Ludda in 2025", photo: "art/goats/ludda/josh-allen.webp",
        stats: [["Games", "16"], ["Points", "374.6"], ["Per game", "23.4"], ["Playoff pts", "54.6"], ["Title game", "23.2"]],
        path: "legendary", accolades: ["2025 League Champion", "#1 QB of 2025", "Legendary Season inductee"] },
    ],
  };
  const STAGE = { w: 1806, h: 1173 };
  const STAND = { centre: 945, feet: 800, tall: 520 }; // where a player who has come out stands
  const MAN = { feet: 0.885, tall: 0.705 }; // a player inside a capsule, as parts of its height (matches styles.css)
  const BAR = [92, 831, 1647, 329];
  // Left to right: [name, picture, [left, top, width, height], mirrored]. The right half mirrors the left, with equal gaps.
  const SPOTS = [
    ["1", "c1", [112, 254, 236, 482]], ["2", "c2", [415, 282, 214, 438]], ["3", "c3", [696, 301, 194, 409]],
    ["4", "c3", [958, 301, 194, 409], true], ["5", "c2", [1219, 282, 214, 438], true], ["6", "c1", [1500, 254, 236, 482], true],
  ];
  let chosen = null; // the open capsule, kept through page redraws

  const place = ([x, y, w, hh]) => `left:${(x / STAGE.w) * 100}%;top:${(y / STAGE.h) * 100}%;width:${(w / STAGE.w) * 100}%;height:${(hh / STAGE.h) * 100}%`;

  // One player's details, for the bar (on a computer) and the card under the hall (on a phone).
  const details = (p) => `<div class="hofinfo${chosen === p.cap ? " on" : ""}" data-for="${p.cap}"><span class="hofface"><img src="${p.photo}" alt=""></span>` +
    `<div class="hofwho"><b>${p.name}</b><span>${p.about}</span></div><dl>${p.stats.map(([label, value]) => `<div><dd>${value}</dd><dt>${label}</dt></div>`).join("")}</dl>` +
    `<ul>${p.accolades.map((a) => `<li>${a}</li>`).join("")}</ul></div>`;

  // A capsule, back to front: the picture (and its gold copy), the dark hollow seen once it is open, the player with their
  // shadow, then the front glass in two sheets that slide open together: its lights and mist, and the curve of the glass.
  const sheet = (kind, content) => `<span class="hofdoor ${kind}"><span class="hofpane"><span class="hofframe">${content}</span></span></span>`;
  const inside = (art, player) => `<i class="hofhollow"></i>` +
    (player ? `<span class="hofrider"><i class="hofshadow"></i><img class="hofman" src="${player.photo}" alt=""></span>` : "") +
    sheet("light", `<img class="hofshine" src="${ART}${art}.webp" alt=""><img class="hofshine hofgold" src="${ART}${art}-gold.webp" alt="">`) +
    sheet("curve", '<i class="hofglass"></i>');

  function pictureHall(players) {
    const arrow = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    const capsules = SPOTS.map(([name, art, box, mirrored]) => {
      const [x, y, w, tall] = box;
      const move = `--tx:${((STAND.centre - (x + w / 2)) / w) * 100}%;--ty:${((STAND.feet - (y + MAN.feet * tall)) / tall) * 100}%;--grow:${STAND.tall / (MAN.tall * tall)}`;
      const open = chosen === name ? " open" : "";
      const player = players.find((p) => p.cap === name);
      return `<button type="button" class="hofcap${mirrored ? " mirrored" : ""}${player ? " holds" : ""}${open}" data-cap="${name}" aria-pressed="${!!open}" aria-label="${player ? player.name : `Capsule ${name} of ${SPOTS.length}, empty`}" style="${place(box)};${move}">` +
        `<img src="${ART}${art}.webp" alt=""><img class="hofgold" src="${ART}${art}-gold.webp" alt="">${inside(art, player)}</button>`;
    }).join("");
    const info = players.map(details).join("");
    return `<div class="hof${players.length ? " filled" : ""}${players.some((p) => p.cap === chosen) ? " showing" : ""}"><img class="goatpicture" src="${ART}wall.jpg" width="${STAGE.w}" height="${STAGE.h}" alt="Hall of Fame, MPFFL Franchise Legends: a hall of glass capsules.">${window.GUEST ? '<span class="hofown" aria-hidden="true">FRANCHISE LEGENDS</span>' : ""}` +
      `${capsules}<div class="hofbar" style="${place(BAR)}"><img src="${ART}bar.webp" alt="">${info}</div>` +
      `<button type="button" class="hofarrow" data-step="-1" style="${place([30, 450, 65, 65])}" aria-label="Previous capsule">${arrow("M19 12H5M12 5l-7 7 7 7")}</button>` +
      `<button type="button" class="hofarrow" data-step="1" style="${place([1741, 450, 65, 65])}" aria-label="Next capsule">${arrow("M5 12h14M12 5l7 7-7 7")}</button></div>` +
      (info ? `<div class="hofsheet" aria-live="polite">${info}</div>` : "");
  }

  // Opens one capsule (or none); the one open before closes at the same time.
  function show(hall, name) {
    chosen = name;
    const held = !!hall.querySelector(`.hofcap.holds[data-cap="${name}"]`);
    hall.classList.toggle("showing", held);
    hall.querySelectorAll(".hofcap").forEach((cap) => {
      const on = cap.dataset.cap === name;
      cap.classList.toggle("open", on);
      cap.setAttribute("aria-pressed", String(on));
    });
    // When the player goes back, their details stay on the bar while the bar slides away.
    if (held) hall.parentElement.querySelectorAll(".hofinfo").forEach((info) => info.classList.toggle("on", info.dataset.for === name));
  }

  document.addEventListener("click", (event) => {
    const hall = event.target.closest(".hof");
    if (!hall) return;
    const cap = event.target.closest(".hofcap");
    const arrow = event.target.closest(".hofarrow");
    if (arrow) {
      // The arrows go from player to player, or through every capsule in a hall with nobody in it yet.
      const filled = [...hall.querySelectorAll(".hofcap.holds")].map((c) => c.dataset.cap);
      const names = filled.length ? filled : SPOTS.map(([name]) => name);
      const step = Number(arrow.dataset.step);
      const at = names.indexOf(chosen);
      show(hall, names[at < 0 ? (step > 0 ? 0 : names.length - 1) : (at + step + names.length) % names.length]);
    } else show(hall, cap && cap.dataset.cap !== chosen ? cap.dataset.cap : null);
  });
  document.addEventListener("keydown", (event) => { const hall = document.querySelector(".hof"); if (event.key === "Escape" && hall) show(hall, null); });
  window.addEventListener("hashchange", () => { chosen = null; });

  // The league's entry rules, shown under every team's hall. A player needs only one of the three paths.
  const table = (head, rows) => `<table><thead><tr><th>${head[0]}</th><th>${head[1]}</th></tr></thead><tbody>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table>`;
  const rules = () => '<section class="goatrules"><h3>How a player gets in</h3>' +
    '<p>The Hall of Fame recognizes players who have made a historic impact on a franchise. There are three paths, and a player needs only one. A team can induct only one player each year.</p><div class="goatpaths">' +
    '<article><small>Path 1</small><h4>The Champion</h4><p>Win a championship, and:</p><ul><li>be on the franchise roster for the entire regular season</li><li>stay on the roster through the championship game</li><li>be picked for an All-Pro team (1st or 2nd) that season</li></ul><p>Plus all four of:</p>' +
    table(["Category", "Requirement"], [["Franchise Starter", "Started for the franchise in 100% of regular-season games (bye week not counted)"], ["Elite Producer", "Regular-season PPR points: QB\u00a0285+, RB\u00a0260+, WR\u00a0250+, TE\u00a0200+, K\u00a0140+"], ["Playoff Performer", "Score 25%+ above his regular-season average in every playoff game"], ["Championship Hero", "Score 30%+ above his regular-season average in the championship game while starting"]]) + "</article>" +
    "<article><small>Path 2</small><h4>The Franchise Great</h4><p>Career fantasy points scored for the same franchise.</p>" +
    table(["Position", "Career PPR points"], [["QB", "2,500"], ["RB", "1,500"], ["WR", "1,500"], ["TE", "1,100"], ["K", "900"], ["DST", "900"]]) +
    "<p>And all of:</p><ul><li>at least 4 total seasons with the franchise</li><li>picked for at least 3 All-Pro teams (1st or 2nd) while with the franchise</li><li>500+ fantasy points combined across two of those seasons, which do not have to be in a row (QB: 600+)</li><li>only points scored for that franchise count</li><li>regular season and playoff points both count</li></ul></article>" +
    "<article><small>Path 3</small><h4>The Legendary Season</h4><p>QB, RB, WR and TE only. All in the same season:</p><ul><li>finish as the overall #1 fantasy scorer at his position for the entire season</li><li>score at least 10% more than the #2 at his position</li><li>reach QB\u00a0350, RB\u00a0320, WR\u00a0310 or TE\u00a0250 PPR points</li><li>start 100% of the franchise\u2019s regular-season games (bye week not counted)</li><li>start the championship game and score 30%+ above his regular-season average in it</li><li>win the championship with his franchise</li><li>be picked for the All Pro 1st Team</li></ul>" +
    "<p>Reserved for players who dominate their position and help bring home a championship.</p></article></div>" +
    "<h4>Official rules</h4><ol><li>A player needs only one of the three paths.</li><li>A team can induct only one player each year. If two or more qualify in the same year, the team picks one.</li><li>Once inducted, a player is in the franchise Hall of Fame for good.</li><li>A player can qualify through more than one path.</li>" +
    "<li>All career points are franchise-specific.</li><li>The championship path requires the full season on the roster, an All-Pro pick and all four of its individual marks.</li><li>Being on a championship roster is not enough by itself.</li></ol></section>";

  const render = (team) => `<div class="goatspage nohelm">${pictureHall(INDUCTEES[team.id] || [])}${rules()}</div>`;

  window.GOATS = { render, inductees: INDUCTEES };
})();
