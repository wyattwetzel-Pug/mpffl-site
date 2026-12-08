/* A team's Hall Of Fame tab (called Goats in the code): every team has the same hall of glass capsules, made from the owner's
   picture, with the league's entry rules under it. The picture is in layers, all measured on a 1806 x 1173 stage: the room,
   six capsules and the bar. The capsules rest evenly spaced along the wall and light up gold under the pointer; click one
   (or an arrow) and it comes forward to the platform and the bar slides up. Click it again (or press Escape) to send it back.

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
        accolades: ["2025 League Champion", "Champion Path inductee"] },
      { cap: "4", name: "Josh Allen", about: "QB · With Ludda in 2025", photo: "art/goats/ludda/josh-allen.webp",
        stats: [["Games", "16"], ["Points", "374.6"], ["Per game", "23.4"], ["Playoff pts", "54.6"], ["Title game", "23.2"]],
        accolades: ["2025 League Champion", "#1 QB of 2025", "Legendary Season inductee"] },
    ],
  };
  const STAGE = { w: 1806, h: 1173 };
  const FRONT = { centre: 945, bottom: 793, tall: 664 }; // where a chosen capsule stands
  const BAR = [92, 831, 1647, 329];
  // Left to right: [name, picture, [left, top, width, height], mirrored]. The right half mirrors the left, with equal gaps.
  const SPOTS = [
    ["1", "c1", [112, 254, 236, 482]], ["2", "c2", [415, 282, 214, 438]], ["3", "c3", [696, 301, 194, 409]],
    ["4", "c3", [958, 301, 194, 409], true], ["5", "c2", [1219, 282, 214, 438], true], ["6", "c1", [1500, 254, 236, 482], true],
  ];
  let chosen = null; // the capsule standing at the front, kept through page redraws

  const place = ([x, y, w, hh]) => `left:${(x / STAGE.w) * 100}%;top:${(y / STAGE.h) * 100}%;width:${(w / STAGE.w) * 100}%;height:${(hh / STAGE.h) * 100}%`;

  // One player's details, for the bar (on a computer) and the card under the hall (on a phone).
  const details = (p) => `<div class="hofinfo${chosen === p.cap ? " on" : ""}" data-for="${p.cap}"><span class="hofface"><img src="${p.photo}" alt=""></span>` +
    `<div class="hofwho"><b>${p.name}</b><span>${p.about}</span></div><dl>${p.stats.map(([label, value]) => `<div><dd>${value}</dd><dt>${label}</dt></div>`).join("")}</dl>` +
    `<ul>${p.accolades.map((a) => `<li>${a}</li>`).join("")}</ul></div>`;

  // A player behind glass, back to front: their shadow on the floor, them, the capsule's own lights and mist shining over
  // them (and the gold ones on hover), then the curve of the glass with its reflections.
  const inside = (art, player) => `<i class="hofshadow"></i><img class="hofman" src="${player.photo}" alt="">` +
    `<img class="hofshine" src="${ART}${art}.webp" alt=""><img class="hofshine hofgold" src="${ART}${art}-gold.webp" alt=""><i class="hofglass"></i>`;

  function pictureHall(players) {
    const arrow = (path) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    const capsules = SPOTS.map(([name, art, box, mirrored]) => {
      const [x, y, w, tall] = box;
      const move = `--tx:${((FRONT.centre - (x + w / 2)) / w) * 100}%;--ty:${((FRONT.bottom - (y + tall)) / tall) * 100}%;--grow:${FRONT.tall / tall}`;
      const open = chosen === name ? " open" : "";
      const player = players.find((p) => p.cap === name);
      return `<button type="button" class="hofcap${mirrored ? " mirrored" : ""}${open}" data-cap="${name}" aria-pressed="${!!open}" aria-label="${player ? player.name : `Capsule ${name} of ${SPOTS.length}, empty`}" style="${place(box)};${move}">` +
        `<img src="${ART}${art}.webp" alt=""><img class="hofgold" src="${ART}${art}-gold.webp" alt="">${player ? inside(art, player) : ""}</button>`;
    }).join("");
    const info = players.map(details).join("");
    return `<div class="hof${players.length ? " filled" : ""}${chosen ? " showing" : ""}"><img class="goatpicture" src="${ART}wall.jpg" width="${STAGE.w}" height="${STAGE.h}" alt="Hall of Fame, MPFFL Franchise Legends: a hall of glass capsules.">` +
      `${capsules}<div class="hofbar" style="${place(BAR)}"><img src="${ART}bar.webp" alt="">${info}</div>` +
      `<button type="button" class="hofarrow" data-step="-1" style="${place([30, 450, 65, 65])}" aria-label="Previous capsule">${arrow("M19 12H5M12 5l-7 7 7 7")}</button>` +
      `<button type="button" class="hofarrow" data-step="1" style="${place([1741, 450, 65, 65])}" aria-label="Next capsule">${arrow("M5 12h14M12 5l7 7-7 7")}</button></div>` +
      (info ? `<div class="hofsheet" aria-live="polite">${info}</div>` : "");
  }

  // Brings one capsule to the front (or none), the one before it going back at the same time.
  function show(hall, name) {
    chosen = name;
    hall.classList.toggle("showing", !!name);
    hall.querySelectorAll(".hofcap").forEach((cap) => {
      const on = cap.dataset.cap === name;
      cap.classList.toggle("open", on);
      cap.setAttribute("aria-pressed", String(on));
    });
    // When the capsule goes back, its details stay on the bar while the bar slides away.
    if (name) hall.parentElement.querySelectorAll(".hofinfo").forEach((info) => info.classList.toggle("on", info.dataset.for === name));
  }

  document.addEventListener("click", (event) => {
    const hall = event.target.closest(".hof");
    if (!hall) return;
    const cap = event.target.closest(".hofcap");
    const arrow = event.target.closest(".hofarrow");
    if (arrow) {
      const names = SPOTS.map(([name]) => name);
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
    '<p>The Hall of Fame recognizes players who have made a historic impact on a franchise. There are three paths, and a player needs only one.</p><div class="goatpaths">' +
    '<article><small>Path 1</small><h4>The Champion</h4><p>Win a championship, and:</p><ul><li>be on the franchise roster for the entire regular season</li><li>stay on the roster through the championship game</li></ul><p>Plus all four of:</p>' +
    table(["Category", "Requirement"], [["Franchise Starter", "Played 90%+ of regular-season games"], ["Elite Producer", "250+ regular-season PPR points (QB: 350+)"], ["Playoff Performer", "65+ fantasy points across the playoffs"], ["Championship Hero", "20+ points in the championship game while starting"]]) + "</article>" +
    "<article><small>Path 2</small><h4>The Franchise Great</h4><p>Career fantasy points scored for the same franchise.</p>" +
    table(["Position", "Career PPR points"], [["QB", "3,500"], ["RB", "1,750"], ["WR", "1,750"], ["TE", "1,250"], ["K", "1,000"], ["DST", "1,000"]]) +
    "<ul><li>Only points scored while on that franchise count</li><li>Points follow the player, not the franchise, when traded</li><li>Regular season and playoff points both count</li></ul></article>" +
    "<article><small>Path 3</small><h4>The Legendary Season</h4><p>Both in the same season:</p><ul><li>finish as the overall #1 fantasy scorer at his position for the entire season</li><li>win the championship with his franchise</li></ul>" +
    "<p>Reserved for players who dominate their position and help bring home a championship.</p></article></div>" +
    "<h4>Official rules</h4><ol><li>A player needs only one of the three paths.</li><li>Once inducted, a player is in the franchise Hall of Fame for good.</li><li>A player can qualify through more than one path.</li>" +
    "<li>All career points are franchise-specific.</li><li>The championship path requires the full season on the roster and all four of its individual marks.</li><li>Being on a championship roster is not enough by itself.</li></ol></section>";

  const render = (team) => `<div class="goatspage nohelm">${pictureHall(INDUCTEES[team.id] || [])}${rules()}</div>`;

  window.GOATS = { render };
})();
