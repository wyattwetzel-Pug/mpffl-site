/* A team's Goats tab: a row of glass capsules, a player standing inside each one. Click a capsule and it flies to the middle
   of the screen, grows, its glass doors slide open and the player's stats appear beside it; click the backdrop to close it.

   Who stands in the capsules: GOATS[team id] = [{ name, number, pos, nfl, years, note, photo, ... }, ...] (up to 7), chosen by
   hand. A player's picture goes in art/goats/<team id>/<name>.png (a cut-out of him in the team's jersey, transparent around
   him) and is named in GOATS as photo. Until he has one, the capsule shows the team's helmet over its jersey.
   A team with no list yet shows a preview: its highest paid players now, marked "Preview" on the page.
   The plain jersey is the team's own picture when it has sent one (art/uniforms/), otherwise one in its helmet color. */
(function () {
  "use strict";

  const BAYS = 7;
  const GOATS = {
    wyatt: [{ name: "Jaxon Smith-Njigba", number: 11, photo: "art/goats/wyatt/jaxon-smith-njigba.png" }],
  };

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
  function figure(team, p, facing) {
    if (p.photo) return `<img class="goatphoto" src="${h.esc(p.photo)}" alt="">`;
    const H = window.HELMETS;
    const flip = facing === "left";
    const helmet = H && H.has(team.id)
      ? `<image href="${h.esc(H.src(team.id, false, flip))}" x="40" y="0" width="120" height="96"${flip ? ' transform="translate(200 0) scale(-1 1)"' : ""}/>` : "";
    return `<svg class="goatsuit" viewBox="0 0 200 270" aria-hidden="true">${helmet}${jersey(team, p.number)}</svg>`;
  }

  const rosterPlayer = (team, name) => {
    const p = (team.players || []).find((x) => x.name === name);
    return p ? { pos: p.pos, nfl: p.nfl, salary: p.salary, through: p.through, age: p.age, sleeper: p.sleeper } : {};
  };

  function figures(team) {
    const given = GOATS[team.id];
    // A goat on the team's roster now brings his position, NFL team, salary, contract and age with him.
    if (given?.length) return { preview: false, list: given.slice(0, BAYS).map((g) => ({ ...rosterPlayer(team, g.name), ...g })) };
    const list = [...(team.players || [])].sort((a, b) => (b.salary || 0) - (a.salary || 0)).slice(0, BAYS)
      .map((p) => ({ name: p.name, pos: p.pos, nfl: p.nfl, salary: p.salary, through: p.through, age: p.age, sleeper: p.sleeper }));
    return { preview: true, list };
  }

  const stat = (label, value) => (value === undefined || value === null || value === "" ? "" : `<div><dt>${h.esc(label)}</dt><dd>${h.esc(String(value))}</dd></div>`);

  function capsule(team, p, i, total) {
    const mid = (total - 1) / 2;
    const facing = i < mid ? "right" : i > mid ? "left" : "right";
    const stats = stat("Position", p.pos) + stat("NFL team", p.nfl) + stat("Salary", p.salary != null ? `$${p.salary}` : "") +
      stat("Contract through", p.through) + stat("Age", p.age) + stat("Years with the team", p.years);
    return `<li class="goatbay"><button type="button" class="goatbtn" aria-expanded="false" aria-label="${h.esc(p.name)}">` +
      '<span class="capcap" aria-hidden="true"><i></i></span>' +
      `<span class="capglass"><span class="capback" aria-hidden="true"></span><span class="capfigure">${figure(team, p, facing)}</span>` +
      '<span class="capmist" aria-hidden="true"></span><span class="capdoor l" aria-hidden="true"></span><span class="capdoor r" aria-hidden="true"></span>' +
      '<span class="capshine" aria-hidden="true"></span></span>' +
      `<span class="capbase" aria-hidden="true"><i></i></span><span class="goatplate">${h.esc(p.name)}</span></button>` +
      `<template class="goatdata"><b>${h.esc(p.name)}</b><dl>${stats}</dl>${p.note ? `<p>${h.esc(p.note)}</p>` : ""}` +
      `<button type="button" class="goatfull" data-player="${h.esc(p.name)}" data-sleeper="${h.esc(p.sleeper || "")}">Full player profile</button></template></li>`;
  }

  function render(team) {
    const { preview, list } = figures(team);
    const bays = list.map((p, i) => capsule(team, p, i, list.length)).join("");
    return `<div class="goatspage nohelm"><section class="card goatscard"><h2>${h.esc(team.name)} Goats</h2>` +
      `<p class="note">${preview ? "Preview: this team’s goats have not been chosen yet, so its highest paid players stand here. " : ""}` +
      `Click a capsule to bring it to the middle of the screen.</p><div class="goathall"><ol class="goatwall">${bays || "<li class=\"goatnone\">No players yet.</li>"}</ol>` +
      '</div></section></div>';
  }

  /* A clicked capsule flies to the middle of the screen over a dimmed backdrop, grows, and opens its doors; the stats come up
     beside it. Click the backdrop, the close button or press Escape to close the doors and fly it back. */
  let stage = null;
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function openCapsule(bay) {
    if (stage) return;
    const rect = bay.querySelector(".goatbtn").getBoundingClientRect();
    const u = getComputedStyle(bay).getPropertyValue("--u").trim() || "1px";
    const clone = bay.cloneNode(true);
    clone.querySelector(".goatdata")?.remove();
    clone.classList.add("goatflying");
    Object.assign(clone.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, maxWidth: "none", minWidth: "0", margin: "0" });
    clone.style.setProperty("--u", u);
    const wide = window.innerWidth > 900;
    const info = document.createElement("div");
    info.className = `goatinfo${wide ? " side" : ""}`;
    info.style.setProperty("--u", u);
    info.append(bay.querySelector(".goatdata").content.cloneNode(true));
    const close = document.createElement("button");
    close.type = "button";
    close.className = "goatclose";
    close.setAttribute("aria-label", "Close");
    close.textContent = "×";
    const overlay = document.createElement("div");
    overlay.className = "goatstage";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", bay.querySelector(".goatbtn").getAttribute("aria-label") || "Player");
    const holder = document.createElement("ul");
    holder.className = "goatstagelist";
    holder.append(clone);
    overlay.append(holder, info, close);
    document.body.append(overlay);
    stage = { overlay, bay, clone, info, rect };
    bay.classList.add("away");
    // To the middle of the screen, as big as fits (the stats sit to the right of it, or below on a phone).
    const scale = Math.min(2.1, (window.innerHeight * (wide ? .74 : .52)) / rect.height, (window.innerWidth * .8) / rect.width);
    const cx = wide ? window.innerWidth * .4 : window.innerWidth / 2;
    const cy = wide ? window.innerHeight / 2 : window.innerHeight * .4;
    stage.target = `translate(${cx - (rect.left + rect.width / 2)}px, ${cy - (rect.top + rect.height / 2)}px) scale(${scale})`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      overlay.classList.add("on");
      clone.style.transform = stage.target;
    }));
    await wait(750);
    if (!stage) return;
    clone.classList.add("out");
    clone.querySelector(".goatbtn").setAttribute("aria-expanded", "true");
    await wait(500);
    overlay.classList.add("showing");
    close.focus({ preventScroll: true });
  }

  async function closeCapsule() {
    if (!stage) return;
    const { overlay, bay, clone } = stage;
    stage = { ...stage, closing: true };
    overlay.classList.remove("showing");
    clone.classList.remove("out");
    await wait(650);
    overlay.classList.remove("on");
    clone.style.transform = "none";
    await wait(750);
    overlay.remove();
    bay.classList.remove("away");
    bay.querySelector(".goatbtn").focus({ preventScroll: true });
    stage = null;
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest(".goatbtn");
    if (button && !button.closest(".goatflying")) {
      openCapsule(button.closest(".goatbay"));
      return;
    }
    if (stage && !stage.closing && (event.target.closest(".goatclose") || event.target === stage.overlay || event.target.closest(".goatstagelist") === stage.overlay.firstChild && event.target.closest(".goatbtn"))) closeCapsule();
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && stage && !stage.closing) closeCapsule(); });
  window.addEventListener("hashchange", () => { if (stage) { stage.overlay.remove(); stage = null; } });

  window.GOATS = { attach: (helpers) => { h = helpers; }, render };
})();
