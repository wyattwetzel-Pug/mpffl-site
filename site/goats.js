/* A team's Hall Of Fame tab (called Goats in the code), laid out like Iron Man's hall of armor: a curved wall of glass capsules
   in 3D, a glowing round platform in the middle of the floor in front of them. Click a capsule and the player inside steps out
   of it, glides across to the middle of the platform and stands there, and his stats come up beside him; the capsule is left
   open and empty. Click the capsule again (or press Escape) and he goes back in.

   Who is in the capsules: GOATS[team id] = [{ name, number, pos, nfl, years, note, photo, ... }, ...] (up to 7), chosen by hand.
   A player's picture goes in art/goats/<team id>/<name>.png (a cut-out of him in the team's jersey, transparent around him)
   and is named in GOATS as photo. Until he has one, the capsule shows the team's helmet over its jersey.
   Capsules with nobody in them stay dark and empty, like the open bays in the picture. */
(function () {
  "use strict";

  const SLOTS = 7;
  // The first goat goes in the far-left capsule, the second far right, and so on inward (the middle spot is the platform).
  const FILL = [0, 6, 1, 5, 2, 4];
  // Who is in each team's Hall Of Fame. To add another, add a line (or add to a team's list), for example:
  //   wyatt: [{ name: "Jaxon Smith-Njigba", number: 11, photo: "art/goats/wyatt/jaxon-smith-njigba.png" }, { name: "...", ... }],
  const GOATS = {
    wyatt: [{ name: "Jaxon Smith-Njigba", number: 11, photo: "art/goats/wyatt/jaxon-smith-njigba.png" }],
  };

  // A team listed here has the picture hall in place of the hall drawn below (take it out of the list to go back).
  // The picture is in layers, all measured on a 1806 x 1173 stage: the empty room, six capsules and the bar. Everything
  // rests in its place; click a capsule and it comes forward to the platform, turns gold and the bar slides up.
  const PICTURES = { wyatt: "art/goats/wyatt/" };
  const STAGE = { w: 1806, h: 1173 };
  const FRONT = [749, 129, 420, 664]; // where a chosen capsule stands: left, top, width, height
  const BAR = [92, 831, 1647, 329];
  // Left to right along the wall. The middle one rests at the back, behind the platform.
  const SPOTS = [["c1", [104, 252, 244, 487]], ["c2", [367, 286, 212, 438]], ["c3", [591, 307, 192, 409]],
    ["mid", [839, 324, 239, 378]], ["c4", [1240, 288, 232, 428]], ["c5", [1495, 253, 228, 478]]];
  let chosen = null; // the capsule standing at the front, kept through page redraws

  const place = ([x, y, w, hh]) => `left:${(x / STAGE.w) * 100}%;top:${(y / STAGE.h) * 100}%;width:${(w / STAGE.w) * 100}%;height:${(hh / STAGE.h) * 100}%`;

  function pictureHall(dir) {
    const capsules = SPOTS.map(([name, box], i) => {
      const [x, y, w, tall] = box;
      const grow = FRONT[3] / tall;
      const move = `--tx:${((FRONT[0] + FRONT[2] / 2 - (x + w / 2)) / w) * 100}%;--ty:${((FRONT[1] + FRONT[3] - (y + tall)) / tall) * 100}%;--grow:${grow}`;
      const gold = `--gw:${((tall * FRONT[2]) / FRONT[3] / w) * 100}%`;
      const open = chosen === name ? " open" : "";
      // a side capsule leaves a darkened copy of itself in its place; the middle one leaves clear floor
      const left = name === "mid" ? "" : `<img class="hofleft${open}" style="${place(box)}" src="${dir}${name}.webp" alt="">`;
      const own = name === "mid" ? "" : `<img class="hofown" src="${dir}${name}.webp" alt="">`;
      return `${left}<button type="button" class="hofcap ${name}${open}" data-cap="${name}" aria-pressed="${!!open}" aria-label="Capsule ${i + 1} of ${SPOTS.length}" style="${place(box)};${move};${gold}">` +
        `${own}<img class="hofgold" src="${dir}mid.webp" alt=""></button>`;
    }).join("");
    return `<div class="hof${chosen ? " showing" : ""}"><img class="goatpicture" src="${dir}room.jpg" width="${STAGE.w}" height="${STAGE.h}" alt="Hall of Fame, MPFFL Franchise Legends: a hall of empty glass capsules.">` +
      `${capsules}<img class="hofbar" style="${place(BAR)}" src="${dir}bar.webp" alt="">` +
      `<button type="button" class="hofarrow" data-step="-1" style="${place([30, 450, 65, 65])}" aria-label="Previous capsule"></button>` +
      `<button type="button" class="hofarrow" data-step="1" style="${place([1746, 450, 60, 65])}" aria-label="Next capsule"></button></div>`;
  }

  // Brings one capsule to the front (or none), the one before it going back at the same time.
  function show(hall, name) {
    chosen = name;
    hall.classList.toggle("showing", !!name);
    hall.querySelectorAll(".hofcap").forEach((cap) => {
      const on = cap.dataset.cap === name;
      cap.classList.toggle("open", on);
      cap.setAttribute("aria-pressed", String(on));
      if (cap.previousElementSibling?.classList.contains("hofleft")) cap.previousElementSibling.classList.toggle("open", on);
    });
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

  let h; // helpers handed over by app.js: { esc, clubName }

  const jersey = (team, number) => {
    const H = window.HELMETS;
    const u = H?.uniform(team.id);
    const color = (H && H.shade(team.id)) || "#4b5d52";
    return u?.jersey
      ? `<image href="${h.esc(u.jersey)}" x="12" y="92" width="176" height="176" preserveAspectRatio="xMidYMin meet"/>`
      : `<g transform="translate(0 90) scale(.78 .78)"><path d="M62 18 Q115 52 168 18 L214 40 L226 102 L190 112 L186 226 L44 226 L40 112 L4 102 L16 40Z" fill="${color}" transform="translate(-6 0) scale(1.1 1)"/>` +
        '<path d="M62 18 Q115 52 168 18" fill="none" stroke="#fff" stroke-width="4" opacity=".55" transform="translate(-6 0) scale(1.1 1)"/>' +
        (number ? `<text x="116" y="150" text-anchor="middle" font-size="64" font-weight="800" fill="#fff" opacity=".85">${h.esc(String(number))}</text>` : "") + "</g>";
  };

  // What stands in a capsule: the player's own picture when there is one, otherwise the team's helmet over its jersey.
  function figure(team, p) {
    if (p.photo) return `<img class="goatphoto" src="${h.esc(p.photo)}" alt="">`;
    const H = window.HELMETS;
    const helmet = H && H.has(team.id) ? `<image href="${h.esc(H.src(team.id, false, false))}" x="40" y="0" width="120" height="96"/>` : "";
    return `<svg class="goatsuit" viewBox="0 0 200 270" aria-hidden="true">${helmet}${jersey(team, p.number)}</svg>`;
  }

  // A goat on the team's roster now brings his position, NFL team, salary, contract and age with him.
  const rosterPlayer = (team, name) => {
    const p = (team.players || []).find((x) => x.name === name);
    return p ? { pos: p.pos, nfl: p.nfl, salary: p.salary, through: p.through, age: p.age, sleeper: p.sleeper } : {};
  };
  const goatsOf = (team) => (GOATS[team.id] || []).slice(0, SLOTS - 1).map((g) => ({ ...rosterPlayer(team, g.name), ...g }));

  const stat = (label, value) => (value === undefined || value === null || value === "" ? "" : `<div><dd>${h.esc(String(value))}</dd><dt>${h.esc(label)}</dt></div>`);
  // Where each capsule sits on the 1456-wide picture of the hall (the middle slot is the platform), and how big it is.
  const X = [177, 370, 542, 728, 930, 1104, 1296];
  const SCALE = [1, 0.86, 0.76, 0, 0.78, 0.86, 1];
  // A gold laurel branch for either side of the title.
  const laurel = (flip) => {
    let leaves = "";
    for (let k = 0; k < 9; k++) {
      const x = 20 + 9 * Math.sin(k / 8 * 1.6), y = 106 - k * 11.5, r = 28 - k * 2;
      leaves += `<ellipse cx="${x - 8}" cy="${y}" rx="9" ry="3.2" transform="rotate(${-r - 20} ${x - 8} ${y})"/><ellipse cx="${x + 8}" cy="${y - 3}" rx="9" ry="3.2" transform="rotate(${r + 20 - 90 + 90} ${x + 8} ${y - 3})"/>`;
    }
    return `<svg class="goatlaurel${flip ? " flip" : ""}" viewBox="0 0 56 116" aria-hidden="true"><path d="M16 112 Q36 60 26 6" fill="none" stroke="#f1c96b" stroke-width="2.4"/><g fill="#f1c96b">${leaves}</g></svg>`;
  };
  const ICONS = {
    crown: '<path d="M3 17 L1 6 L7 11 L12 3 L17 11 L23 6 L21 17Z M3 20 H21" />',
    trophy: '<path d="M7 3 H17 V10 Q17 15 12 16 Q7 15 7 10Z M7 5 H3 Q3 10 7 11 M17 5 H21 Q21 10 17 11 M12 16 V19 M8 21 H16" />',
    star: '<path d="M12 2 L14.8 8.6 L22 9.2 L16.5 13.9 L18.2 21 L12 17.2 L5.8 21 L7.5 13.9 L2 9.2 L9.2 8.6Z" />',
    laurel: '<circle cx="12" cy="12" r="7" fill="none"/><path d="M12 21 Q3 18 3 9 M12 21 Q21 18 21 9 M9 7 L12 4 L15 7" />',
  };
  const icon = (name) => `<svg class="goaticon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

  function capsule(team, p, slot) {
    const style = `style="--x:${X[slot]};--s:${SCALE[slot]}" data-slot="${slot}"`;
    const frame = '<span class="capcap" aria-hidden="true"><i></i></span>';
    const base = '<span class="capbase" aria-hidden="true"><i></i></span>';
    const glass = (inside, plate) => `<span class="capglass"><span class="capback" aria-hidden="true"></span>${inside}` +
      '<span class="capmist" aria-hidden="true"></span><span class="capdoor l" aria-hidden="true"></span><span class="capdoor r" aria-hidden="true"></span><span class="capshine" aria-hidden="true"></span>' +
      `${plate || ""}</span>`;
    if (!p) return `<li class="goatbay empty" ${style} aria-hidden="true"><span class="goatbtn">${frame}${glass("")}${base}</span></li>`;
    const years = p.years || (p.number ? "#" + p.number : "");
    const plate = `<span class="goatplate">${icon("laurel")}<b>${h.esc(p.name)}</b><small>${h.esc(years)}</small></span>`;
    const stats = (p.stats || []).map((s) => stat(s[0], s[1])).join("") + stat("Salary", p.salary != null ? `$${p.salary}` : "") +
      stat("Contract", p.through ? `Thru ${p.through}` : "") + stat("Age", p.age) + stat("NFL team", p.nfl);
    const logo = window.HELMETS ? `<img class="goatlogo" src="${h.esc(window.HELMETS.logo(team.id))}" alt="">` : "";
    const names = ["crown", "trophy", "star"];
    const accolades = `<div class="goataccolades"><h4>Franchise accolades</h4><ul>${(p.accolades || []).map((x, i) => `<li>${icon(names[i % 3])}${h.esc(x)}</li>`).join("")}<li>${icon("laurel")}Hall of Fame Inductee</li></ul></div>`;
    return `<li class="goatbay" ${style}><button type="button" class="goatbtn" aria-expanded="false" aria-label="${h.esc(p.name)}">${frame}` +
      glass(`<span class="capfigure">${figure(team, p)}</span>`, plate) + `${base}</button>` +
      `<template class="goatdata"><span class="goatfig${p.full ? "" : " half"}">${figure(team, p)}</span><div class="goatstats"><span class="goatportrait">${figure(team, p)}</span>` +
      `<div class="goatmain"><div class="goatname">${logo}<div><b>${h.esc(p.name)}</b><span>${h.esc([p.pos, years].filter(Boolean).join("  |  "))}</span></div></div>` +
      `<dl>${stats}</dl></div>${accolades}` +
      `<button type="button" class="goatfull" data-player="${h.esc(p.name)}" data-sleeper="${h.esc(p.sleeper || "")}">Full player profile</button></div></template></li>`;
  }

  // The league's entry rules, shown under every team's hall. A player needs only one of the three paths.
  const table = (head, rows) => `<table><thead><tr><th>${head[0]}</th><th>${head[1]}</th></tr></thead><tbody>${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table>`;
  const rules = () => '<section class="goatrules"><h3>How a player gets in</h3>' +
    '<p>The Hall of Fame recognizes players who have made a historic impact on a franchise. There are three paths, and a player needs only one.</p><div class="goatpaths">' +
    '<article><small>Path 1</small><h4>The Champion</h4><p>Win a championship, and:</p><ul><li>be on the franchise roster for the entire regular season</li><li>stay on the roster through the championship game</li></ul><p>Plus all four of:</p>' +
    table(["Category", "Requirement"], [["Franchise Starter", "Played 90%+ of regular-season games"], ["Elite Producer", "250+ PPR points (QB: 350+)"], ["Playoff Performer", "65+ fantasy points across the playoffs"], ["Championship Hero", "20+ points in the championship game while starting"]]) + "</article>" +
    "<article><small>Path 2</small><h4>The Franchise Great</h4><p>Career fantasy points scored for the same franchise.</p>" +
    table(["Position", "Career PPR points"], [["QB", "3,500"], ["RB", "1,750"], ["WR", "1,750"], ["TE", "1,250"], ["K", "1,000"], ["DST", "1,000"]]) +
    "<ul><li>Only points scored while on that franchise count</li><li>Points follow the player, not the franchise, when traded</li><li>Regular season and playoff points both count</li></ul></article>" +
    "<article><small>Path 3</small><h4>The Legendary Season</h4><p>Both in the same season:</p><ul><li>finish as the overall #1 fantasy scorer at his position for the entire season</li><li>win the championship with his franchise</li></ul>" +
    "<p>Reserved for players who dominate their position and help bring home a championship.</p></article></div>" +
    "<h4>Official rules</h4><ol><li>A player needs only one of the three paths.</li><li>Once inducted, a player is in the franchise Hall of Fame for good.</li><li>A player can qualify through more than one path.</li>" +
    "<li>All career points are franchise-specific.</li><li>The championship path requires the full season on the roster and all four of its individual marks.</li><li>Being on a championship roster is not enough by itself.</li></ol></section>";

  function render(team) {
    if (PICTURES[team.id]) return `<div class="goatspage nohelm">${pictureHall(PICTURES[team.id])}${rules()}</div>`;
    const list = goatsOf(team);
    const slots = Array.from({ length: SLOTS }, () => null);
    list.forEach((p, i) => { slots[FILL[i]] = p; });
    const bays = slots.map((p, slot) => (slot === (SLOTS - 1) / 2 ? "" : capsule(team, p, slot))).join("");
    const arrows = list.length ? '<button type="button" class="goatarrow prev" aria-label="Previous player">&#8249;</button><button type="button" class="goatarrow next" aria-label="Next player">&#8250;</button>' : "";
    // The first player steps out on his own once the page is showing (the page may redraw a few times while it loads).
    let tries = 0;
    const timer = setInterval(() => {
      const hall = document.querySelector(".goathall");
      const bay = hall && hall.querySelector(".goatbay:not(.empty)");
      if (++tries > 14 || (active && document.contains(active.hall))) return clearInterval(timer);
      if (bay && !hall.classList.contains("lit")) { clearInterval(timer); raise(bay); }
    }, 350);
    return `<div class="goatspage nohelm"><div class="goathall"><div class="goatroom" aria-hidden="true"><i class="lamp a"></i><i class="lamp b"></i><i class="lamp c"></i><i class="lamp d"></i><i class="lamp h"></i></div>` +
      `<div class="goattitle">${laurel(false)}<div><h2>HALL <small>OF</small> FAME</h2><p>MPFFL Franchise Legends</p></div>${laurel(true)}</div>` +
      `<ol class="goatwall">${bays}</ol>${arrows}` +
      '<div class="goatfloor" aria-hidden="true"><div class="goatbeam"></div><div class="goatdisc"><i></i><i></i><i></i></div></div>' +
      `<div class="goatstand"></div>${list.length ? "" : '<p class="goatempty">No one has been inducted yet.</p>'}<div class="goatinfo" aria-live="polite"></div></div>${rules()}</div>`;
  }

  /* The player steps out of his capsule and glides to the middle of the platform. */
  let active = null;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  // Moves a copy of an element from one place on the screen to another (so it can cross between parts of the page).
  async function glide(element, from, to, ms) {
    const ghost = element.cloneNode(true);
    ghost.classList.add("goatghost");
    Object.assign(ghost.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, visibility: "visible" });
    document.body.append(ghost);
    ghost.getBoundingClientRect();
    ghost.style.transition = `transform ${ms}ms cubic-bezier(.35, .1, .2, 1)`;
    ghost.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width}, ${to.height / from.height})`;
    await wait(ms + 40);
    ghost.remove();
  }

  async function raise(bay) {
    if (active && !document.contains(active.hall)) active = null;
    if (active) { await lower(); if (active) return; }
    const hall = bay.closest(".goathall");
    active = { hall, bay, busy: true };
    const fig = bay.querySelector(".capfigure > *");
    const stand = hall.querySelector(".goatstand");
    const data = bay.querySelector(".goatdata").content.cloneNode(true);
    stand.replaceChildren(data.querySelector(".goatfig"));
    hall.querySelector(".goatinfo").replaceChildren(data.querySelector(".goatstats"));
    stand.style.visibility = "hidden";
    stand.classList.add("on");
    bay.classList.add("out");
    bay.querySelector(".goatbtn").setAttribute("aria-expanded", "true");
    hall.classList.add("lit");
    const from = fig.getBoundingClientRect();
    const target = stand.querySelector(".goatfig > *").getBoundingClientRect();
    await wait(650); // the doors slide open first
    await glide(fig, from, target, 1100);
    stand.style.visibility = "visible";
    hall.classList.add("showing");
    active.busy = false;
  }

  async function lower() {
    if (!active || active.busy) return;
    const { hall, bay } = active;
    active.busy = true;
    const stand = hall.querySelector(".goatstand");
    const fig = bay.querySelector(".capfigure > *");
    const mover = stand.querySelector(".goatfig > *");
    const from = mover.getBoundingClientRect();
    const target = fig.getBoundingClientRect();
    hall.classList.remove("showing");
    stand.style.visibility = "hidden";
    await glide(mover, from, target, 1000);
    fig.style.visibility = "";
    bay.classList.remove("out");
    bay.querySelector(".goatbtn").setAttribute("aria-expanded", "false");
    await wait(700);
    hall.classList.remove("lit");
    stand.classList.remove("on");
    stand.replaceChildren();
    hall.querySelector(".goatinfo").replaceChildren();
    active = null;
  }

  document.addEventListener("click", (event) => {
    if (active && !document.contains(active.hall)) active = null;
    const arrow = event.target.closest("button.goatarrow");
    if (arrow) {
      const bays = [...arrow.closest(".goathall").querySelectorAll(".goatbay:not(.empty)")].sort((a, b) => a.dataset.slot - b.dataset.slot);
      const at = active ? bays.indexOf(active.bay) : -1;
      raise(bays[at < 0 ? 0 : (at + (arrow.classList.contains("next") ? 1 : bays.length - 1)) % bays.length]);
      return;
    }
    const button = event.target.closest("button.goatbtn");
    if (button) {
      const bay = button.closest(".goatbay");
      if (active && active.bay === bay) lower();
      else raise(bay);
      return;
    }
    if (active && !active.busy && event.target.closest(".goatstand")) lower();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") lower(); });
  window.addEventListener("hashchange", () => { document.querySelectorAll(".goatghost").forEach((g) => g.remove()); active = null; });

  window.GOATS = { attach: (helpers) => { h = helpers; }, render };
})();
