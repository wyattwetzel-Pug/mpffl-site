/* A team's Goats tab: a row of glass capsules, a player standing inside each one. Click a capsule and its glass doors slide
   open, mist rolls out, the light comes up and the player's stats appear; click it again (or another capsule) to close it.

   Who stands in the capsules: GOATS[team id] = [{ name, number, pos, nfl, years, note, photo, ... }, ...] (up to 7), chosen by
   hand. A player's picture goes in art/goats/<team id>/<name>.png (a cut-out of him in the team's jersey, transparent around
   him) and is named in GOATS as photo. Until he has one, the capsule shows the team's helmet over its jersey.
   A team with no list yet shows a preview: its highest paid players now, marked "Preview" on the page.
   The plain jersey is the team's own picture when it has sent one (art/uniforms/), otherwise one in its helmet color. */
(function () {
  "use strict";

  const BAYS = 7;
  const GOATS = {};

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

  function figures(team) {
    const given = GOATS[team.id];
    if (given?.length) return { preview: false, list: given.slice(0, BAYS) };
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
      `Click a capsule to open it.</p><div class="goathall"><ol class="goatwall">${bays || "<li class=\"goatnone\">No players yet.</li>"}</ol>` +
      '<div class="goatfloor"><div class="goatinfo" aria-live="polite"></div></div></div></section></div>';
  }

  // One capsule open at a time; the stats come up on the floor in front.
  document.addEventListener("click", (event) => {
    const button = event.target.closest(".goatbtn");
    if (!button) return;
    const hall = button.closest(".goathall");
    const bay = button.closest(".goatbay");
    const open = !bay.classList.contains("out");
    hall.querySelectorAll(".goatbay.out").forEach((other) => {
      other.classList.remove("out");
      other.querySelector(".goatbtn").setAttribute("aria-expanded", "false");
    });
    const info = hall.querySelector(".goatinfo");
    hall.classList.toggle("showing", open);
    if (open) {
      bay.classList.add("out");
      button.setAttribute("aria-expanded", "true");
      info.replaceChildren(bay.querySelector(".goatdata").content.cloneNode(true));
    } else {
      info.replaceChildren();
    }
  });

  window.GOATS = { attach: (helpers) => { h = helpers; }, render };
})();
