/* A team's Kits tab: every look it had in a season, from the helmet down to the cleats. The pictures, and which season
   had which, are listed in helmets.js. Anyone can look at any team's kits with the pickers at the top.
   Drag a piece sideways (or click it, or use the arrow keys) to turn it round. */
(() => {
  "use strict";

  const PIECES = [["helmet", "Helmet"], ["jersey", "Jersey"], ["pants", "Pants"], ["cleats", "Cleats"]];

  let season = null; // the season picked, kept while looking from team to team
  let shown = null; // what was last drawn, to draw again when the season changes

  function render(team, teams, esc) {
    shown = [team, teams, esc];
    const H = window.HELMETS;
    const year = season || H.kitYears[0];
    const kit = H.kit(team.id, year);
    const looks = kit?.looks || [];
    const sent = looks.some((l) => l.jersey);
    const years = `<label class="kitpick">Season <select class="yearpick" id="kit-year">${H.kitYears
      .map((y) => `<option value="${y}"${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label>`;
    const picker = `<label class="kitpick">Show kits for <select class="yearpick" id="kit-team">${[...teams].sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => `<option value="${esc(t.id)}"${t.id === team.id ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>`;
    const logo = kit?.logo ? `<img class="kitlogo" src="${esc(kit.logo)}" alt="">` : "";
    // One side of a piece. A side with no picture is the front's shape, turned around, saying so.
    const side = (view, at, front, name) => `<span class="kitside"${at ? " hidden" : ""}>` +
      (view ? `<img src="${esc(view.src)}"${view.flip ? ' class="flip"' : ""} alt="${at ? "" : esc(name)}" draggable="false" loading="eager">`
        : `<span class="kitblank"><img class="flip" src="${esc(front)}" alt="" draggable="false"><b>No back picture yet</b></span>`) +
      "</span>";
    const piece = (look, [key, label]) => {
      const name = `${team.name} ${look.name.toLowerCase()} ${label.toLowerCase()}`;
      return `<figure class="kit-${key}">` +
        (look[key] ? `<div class="kitturn"${look.spins[key] ? " data-spin" : ""} tabindex="0" role="button" aria-label="Turn ${esc(name)}">${
          (look.spins[key] || look.sides[key]).map((view, at) => side(view, at, look[key], name)).join("")}</div>`
          : '<span class="kitnone">No picture yet</span>') +
        `<figcaption>${label}</figcaption></figure>`;
    };
    const racks = !kit
      ? '<p class="kitna">N/A</p>'
      : !sent
      ? `<p class="kitempty">${esc(team.name)} has not sent a uniform yet.</p>` +
        (looks[0]?.helmet ? `<div class="kitracks one"><section class="kitrack"><h3>Helmet</h3>${piece(looks[0], PIECES[0])}</section></div>` : "")
      : `<div class="kitracks">${looks.map((look) =>
        `<section class="kitrack"><h3>${look.name}</h3>${PIECES.map((p) => piece(look, p)).join("")}</section>`).join("")}</div>`;
    const hint = kit ? '<p class="kithint">Drag any piece sideways to turn it, or click it.</p>' : "";
    return `<div class="kits nohelm"><header>${logo}<h2>${esc(team.name)} Kits</h2>${years}${picker}</header>${hint}${racks}</div>`;
  }

  document.addEventListener("change", (event) => {
    if (event.target.id === "kit-team") location.hash = `#teams/${event.target.value}/kits`;
    if (event.target.id === "kit-year" && shown) {
      season = Number(event.target.value);
      event.target.closest(".kits").outerHTML = render(...shown);
      document.getElementById("kit-year")?.focus({ preventScroll: true });
    }
  });

  /* Turning a piece. Its pictures are spread evenly round a circle. A piece with pictures from all round (data-spin) simply
     shows the nearest. One with only two or four sides is drawn in 3D between them (kit3d.js); where that can't be done,
     the nearest picture is tilted instead and swaps when it is edge on. */
  const face = (turn, angle) => {
    const sides = turn.querySelectorAll(":scope > .kitside");
    const step = 360 / sides.length;
    const nearest = Math.round(angle / step);
    const lean = angle - nearest * step;
    turn.dataset.angle = angle;
    if ("spin" in turn.dataset) { // dragging right brings the next view round from the left
      const shows = ((-nearest % sides.length) + sides.length) % sides.length;
      sides.forEach((el, i) => { el.hidden = i !== shows; });
      return;
    }
    if (Math.abs(lean) > .05 && window.KIT3D?.draw(turn, angle)) {
      turn.style.transform = "";
      return;
    }
    window.KIT3D?.rest(turn);
    const at = ((nearest % sides.length) + sides.length) % sides.length;
    sides.forEach((el, i) => { el.hidden = i !== at; });
    turn.style.transform = lean ? `perspective(900px) rotateY(${lean}deg)` : "";
  };
  const stop = (turn) => cancelAnimationFrame(Number(turn.dataset.frame));
  const glide = (turn, to) => {
    stop(turn);
    turn.dataset.to = to;
    const from = Number(turn.dataset.angle) || 0;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return face(turn, to);
    const began = performance.now();
    const long = 260 + Math.abs(to - from) * 3.5; // slow enough to watch it go round
    const tick = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / long));
      face(turn, from + (to - from) * (1 - (1 - t) ** 3));
      if (t < 1) turn.dataset.frame = requestAnimationFrame(tick);
    };
    turn.dataset.frame = requestAnimationFrame(tick);
  };
  const gap = (turn) => 360 / turn.querySelectorAll(":scope > .kitside").length;
  const spot = (turn, angle) => Math.round(angle / gap(turn)) * gap(turn);
  const next = (turn, way) => glide(turn, spot(turn, Number(turn.dataset.to) || 0) + way * gap(turn));

  // A click goes round to the other side.
  const around = (turn) => ("spin" in turn.dataset ? Math.round(180 / gap(turn)) : 1);

  let drag = null;
  document.addEventListener("pointerdown", (event) => {
    const turn = event.target.closest?.(".kitturn");
    if (!turn || event.button) return;
    stop(turn);
    drag = { turn, id: event.pointerId, x: event.clientX, y: event.clientY, from: Number(turn.dataset.angle) || 0, moved: false };
    turn.setPointerCapture(event.pointerId);
  });
  document.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const across = event.clientX - drag.x;
    if (Math.abs(across) > 5) drag.moved = true;
    if (drag.moved) face(drag.turn, drag.from + across * 1.2);
  });
  const letGo = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { turn, moved } = drag;
    drag = null;
    const angle = Number(turn.dataset.angle) || 0;
    // A plain click turns it round; a drag settles on the nearest one. A cancelled touch is the page scrolling.
    if (!moved && event.type === "pointerup") next(turn, around(turn));
    else glide(turn, spot(turn, angle));
  };
  document.addEventListener("pointerup", letGo);
  document.addEventListener("pointercancel", letGo);
  document.addEventListener("keydown", (event) => {
    const turn = event.target.closest?.(".kitturn");
    const way = turn && { ArrowRight: 1, ArrowLeft: -1, Enter: around(turn), " ": around(turn) }[event.key];
    if (!turn || !way) return;
    event.preventDefault();
    next(turn, way);
  });

  window.KITS = { render };
})();
