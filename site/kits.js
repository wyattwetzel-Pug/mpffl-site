/* A team's Kits tab: every look it had in a season, helmet, jersey and pants. The pictures, and which season
   had which, are listed in helmets.js. Anyone can look at any team's kits with the pickers at the top.
   Click a piece to flip it to its other side. The arrows trade a Home piece with the Away one, to try any mix;
   the Alternate stays as it is. Nothing is saved. */
(() => {
  "use strict";

  const PIECES = [["helmet", "Helmet"], ["jersey", "Jersey"], ["pants", "Pants"]]; // cleats are not shown

  let season = null; // the season picked, kept while looking from team to team
  let shown = null; // what was last drawn, to draw again when the season changes

  // current: the season the tab opens on, from app.js.
  function render(team, teams, esc, current) {
    shown = [team, teams, esc, current];
    const H = window.HELMETS;
    const year = season || (H.kitYears.includes(current) ? current : H.kitYears[0]);
    const kit = H.kit(team.id, year);
    const looks = kit?.looks || [];
    const sent = looks.length > 1 || looks.some((l) => l.jersey || l.pants);
    const years = `<label class="kitpick">Season <select class="yearpick" id="kit-year">${H.kitYears
      .map((y) => `<option value="${y}"${y === year ? " selected" : ""}>${y}</option>`).join("")}</select></label>`;
    const nowYear = H.kitYears.includes(current) ? current : H.kitYears[0];
    const currentButton = `<button type="button" class="kitcurrent" aria-pressed="${year === nowYear}">Current</button>`;
    // The team and its logo are a button: it opens every team, and a click on one goes to that team's kits.
    const menu = `<div class="kitmenu" id="kit-menu" hidden>${[...teams].sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => `<a href="#teams/${esc(t.id)}/kits"${t.id === team.id ? ' aria-current="page"' : ""}><img src="${esc(H.logo(t.id))}" alt=""><span>${esc(t.name)}</span></a>`).join("")}</div>`;
    const logo = kit?.logo ? `<img class="kitlogo" src="${esc(kit.logo)}" alt="">` : "";
    // One side of a piece. A back with no picture is the front's shape, turned around, saying so.
    const side = (view, back, front, name) => `<span class="kitside"${back ? " hidden" : ""}>` +
      (view ? `<img src="${esc(view.src)}"${view.flip ? ' class="flip"' : ""} alt="${esc(back ? `${name}, other side` : name)}">`
        : `<span class="kitblank"><img class="flip" src="${esc(front)}" alt=""><b>No back picture yet</b></span>`) +
      "</span>";
    // An arrow on the outer edge of the Home and Away boxes.
    const swapper = (look, key, label) => (sent && look.look !== "alt" && looks.some((l) => l.look === "away")
      ? `<button type="button" class="kitswap ${look.look}" aria-label="Swap the home and away ${label.toLowerCase()}">` +
        `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${look.look === "home" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}"/></svg></button>`
      : "");
    // A look with more than one helmet: the others sit hidden beside the first, with an arrow on each side to switch.
    const extra = (look, key, name) => (key === "helmet" && look.variants && look.helmet
      ? look.variants.map((v, i) => `<button type="button" class="kitflip" hidden aria-label="Flip ${esc(name)}, version ${i + 2}">` +
        `${side({ src: v.helmet }, false, v.helmet, name)}${side(v.back, true, v.helmet, name)}</button>`).join("") : "");
    const varrows = (look, key) => (key === "helmet" && look.variants && look.helmet
      ? ["left", "right"].map((dir) => `<button type="button" class="kitvar ${dir}" aria-label="Show the other ${look.name.toLowerCase()} helmet">` +
        `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dir === "left" ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"}"/></svg></button>`).join("") : "");
    const piece = (look, [key, label]) => {
      const name = `${team.name} ${look.name.toLowerCase()} ${label.toLowerCase()}`;
      const count = key === "helmet" && look.variants && look.helmet ? look.variants.length + 1 : 0;
      return `<figure class="kit-${key}">` +
        (look[key] ? `<button type="button" class="kitflip" aria-label="Flip ${esc(name)}">` +
          `${side({ src: look[key] }, false, look[key], name)}${side(look.backs[key], true, look[key], name)}</button>${extra(look, key, name)}`
          : '<span class="kitnone">No picture yet</span>') +
        `<figcaption>${label}${count ? ` <span class="kitcount">1 of ${count}</span>` : ""}</figcaption>${swapper(look, key, label)}${varrows(look, key)}</figure>`;
    };
    const racks = !kit
      ? '<p class="kitna">N/A</p>'
      : !sent
      ? `<p class="kitempty">${esc(team.name)} has not sent a uniform yet.</p>` +
        (looks[0]?.helmet ? `<div class="kitracks one"><section class="kitrack"><h3>Helmet</h3>${piece(looks[0], PIECES[0])}</section></div>` : "")
      : `<div class="kitracks">${looks.map((look) =>
        `<section class="kitrack"><h3>${look.name}</h3>${PIECES.map((p) => piece(look, p)).join("")}</section>`).join("")}</div>`;
    const hint = kit ? `<p class="kithint">Click any piece to flip it to the other side.${sent ? " Use the arrows to swap Home and Away pieces." : ""}${looks.some((l) => l.variants && l.helmet) ? " The Alternate helmet has more than one version: use the arrows beside it." : ""}</p>` : "";
    return `<div class="kits nohelm"><header><div class="kitteam"><h2><button type="button" class="kittitle" aria-expanded="false" aria-controls="kit-menu" aria-haspopup="true">` +
      `${logo}<span>${esc(team.name)} Kits</span><svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.500 6 6.500 11 1.500"/></svg></button></h2>${menu}</div>${currentButton}${years}</header>${hint}${racks}</div>`;
  }

  const closeMenu = () => {
    const menu = document.getElementById("kit-menu");
    if (menu) menu.hidden = true;
    document.querySelector(".kittitle")?.setAttribute("aria-expanded", "false");
  };
  document.addEventListener("click", (event) => {
    const title = event.target.closest?.(".kittitle");
    if (title) {
      const menu = document.getElementById("kit-menu");
      const open = menu.hidden;
      menu.hidden = !open;
      title.setAttribute("aria-expanded", String(open));
      return;
    }
    if (event.target.closest?.(".kitmenu a") || !event.target.closest?.(".kitteam")) closeMenu();
    // Current: this team's look for the season the league is in.
    if (event.target.closest?.(".kitcurrent") && shown) {
      season = null;
      event.target.closest(".kits").outerHTML = render(...shown);
      document.querySelector(".kitcurrent")?.focus({ preventScroll: true });
    }
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMenu(); });
  // Leave the Kits tab and come back: it opens on the current look again.
  window.addEventListener("hashchange", () => { if (!/\/kits$/.test(location.hash)) season = null; });

  document.addEventListener("change", (event) => {
    if (event.target.id === "kit-year" && shown) {
      season = Number(event.target.value);
      event.target.closest(".kits").outerHTML = render(...shown);
      document.getElementById("kit-year")?.focus({ preventScroll: true });
    }
  });

  // Trade one row's Home and Away pictures. Each keeps whichever side it was flipped to.
  document.addEventListener("click", (event) => {
    const arrow = event.target.closest?.(".kitswap");
    if (!arrow) return;
    const kind = arrow.closest("figure").className;
    const [home, away] = [...arrow.closest(".kitracks").querySelectorAll(`figure.${kind}`)]
      .map((figure) => figure.querySelector(":scope > .kitflip, :scope > .kitnone"));
    const mark = document.createComment("");
    home.replaceWith(mark);
    away.replaceWith(home);
    mark.replaceWith(away);
    for (const piece of [home, away]) piece.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  });

  // Switch a helmet between its versions.
  document.addEventListener("click", (event) => {
    const arrow = event.target.closest?.(".kitvar");
    if (!arrow) return;
    const figure = arrow.closest("figure");
    const all = [...figure.querySelectorAll(":scope > .kitflip")];
    const here = all.findIndex((b) => !b.hidden);
    const next = (here + (arrow.classList.contains("left") ? -1 : 1) + all.length) % all.length;
    all.forEach((b, i) => { b.hidden = i !== next; });
    const count = figure.querySelector(".kitcount");
    if (count) count.textContent = `${next + 1} of ${all.length}`;
    all[next].animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
  });

  // Is the pointer on the equipment itself, not the empty space around it in the picture?
  const shapes = new Map(); // picture address -> its see-through map, kept small
  function onPiece(button, x, y) {
    const img = button.querySelector(".kitside:not([hidden]) img");
    if (!img?.naturalWidth) return true;
    const box = img.getBoundingClientRect();
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const [wide, tall] = [img.naturalWidth * scale, img.naturalHeight * scale]; // as drawn inside its box
    let across = (x - box.left - (box.width - wide) / 2) / wide;
    const down = (y - box.top - (box.height - tall) / 2) / tall;
    if (across < 0 || across > 1 || down < 0 || down > 1) return false;
    if (img.classList.contains("flip")) across = 1 - across;
    try {
      let map = shapes.get(img.src);
      if (!map) {
        const canvas = document.createElement("canvas");
        canvas.width = 100;
        canvas.height = Math.max(1, Math.round((100 * img.naturalHeight) / img.naturalWidth));
        const pen = canvas.getContext("2d", { willReadFrequently: true });
        pen.drawImage(img, 0, 0, canvas.width, canvas.height);
        map = pen.getImageData(0, 0, canvas.width, canvas.height);
        shapes.set(img.src, map);
      }
      const [cx, cy] = [Math.round(across * (map.width - 1)), Math.round(down * (map.height - 1))];
      // a couple of dots of leeway, so a finger on the edge still counts
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const [px, py] = [cx + dx, cy + dy];
        if (px >= 0 && py >= 0 && px < map.width && py < map.height && map.data[(py * map.width + px) * 4 + 3] > 60) return true;
      }
      return false;
    } catch {
      return true; // a picture the browser will not let us read: its whole rectangle counts
    }
  }
  document.addEventListener("pointermove", (event) => {
    const button = event.target.closest?.(".kitflip");
    if (button) button.classList.toggle("onpiece", onPiece(button, event.clientX, event.clientY));
  });

  // A flat flip: the piece narrows to nothing, swaps sides and widens again.
  document.addEventListener("click", async (event) => {
    const button = event.target.closest?.(".kitflip");
    if (!button || button.dataset.busy) return;
    if (event.detail && !onPiece(button, event.clientX, event.clientY)) return; // the keyboard has no detail
    const swap = () => button.querySelectorAll(":scope > .kitside").forEach((side) => { side.hidden = !side.hidden; });
    if (!button.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return swap();
    button.dataset.busy = "yes";
    const thin = [{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }];
    await button.animate(thin, { duration: 130, easing: "ease-in" }).finished.catch(() => {});
    swap();
    await button.animate([...thin].reverse(), { duration: 130, easing: "ease-out" }).finished.catch(() => {});
    delete button.dataset.busy;
  });

  window.KITS = { render };
})();
