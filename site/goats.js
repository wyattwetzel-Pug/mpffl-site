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
  // The first goat goes in the capsule just left of the middle, then right of it, and so on outward (the middle one is
  // hidden behind the platform when a player is standing on it).
  const FILL = [2, 4, 1, 5, 0, 6, 3];
  // Who is in each team's Hall Of Fame. To add another, add a line (or add to a team's list), for example:
  //   wyatt: [{ name: "Jaxon Smith-Njigba", number: 11, photo: "art/goats/wyatt/jaxon-smith-njigba.png" }, { name: "...", ... }],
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
  const goatsOf = (team) => (GOATS[team.id] || []).slice(0, SLOTS).map((g) => ({ ...rosterPlayer(team, g.name), ...g }));

  const stat = (label, value) => (value === undefined || value === null || value === "" ? "" : `<div><dt>${h.esc(label)}</dt><dd>${h.esc(String(value))}</dd></div>`);

  function capsule(team, p, slot) {
    const style = `style="--i:${slot - (SLOTS - 1) / 2}"`;
    const frame = '<span class="capcap" aria-hidden="true"><i></i></span>';
    const base = '<span class="capbase" aria-hidden="true"><i></i></span>';
    const glass = (inside) => `<span class="capglass"><span class="capback" aria-hidden="true"></span>${inside}` +
      '<span class="capmist" aria-hidden="true"></span><span class="capdoor l" aria-hidden="true"></span><span class="capdoor r" aria-hidden="true"></span><span class="capshine" aria-hidden="true"></span></span>';
    if (!p) return `<li class="goatbay empty" ${style} aria-hidden="true"><span class="goatbtn">${frame}${glass("")}${base}<span class="goatplate"></span></span></li>`;
    const stats = stat("Position", p.pos) + stat("NFL team", p.nfl) + stat("Salary", p.salary != null ? `$${p.salary}` : "") +
      stat("Contract through", p.through) + stat("Age", p.age) + stat("Years with the team", p.years);
    return `<li class="goatbay" ${style}><button type="button" class="goatbtn" aria-expanded="false" aria-label="${h.esc(p.name)}">${frame}` +
      glass(`<span class="capfigure">${figure(team, p)}</span>`) + `${base}<span class="goatplate">${h.esc(p.name)}</span></button>` +
      `<template class="goatdata"><span class="goatfig">${figure(team, p)}</span><div class="goatstats"><b>${h.esc(p.name)}</b>${p.number ? `<em>#${h.esc(String(p.number))}</em>` : ""}` +
      `<dl>${stats}</dl>${p.note ? `<p>${h.esc(p.note)}</p>` : ""}` +
      `<button type="button" class="goatfull" data-player="${h.esc(p.name)}" data-sleeper="${h.esc(p.sleeper || "")}">Full player profile</button></div></template></li>`;
  }

  function render(team) {
    const list = goatsOf(team);
    const slots = Array.from({ length: SLOTS }, () => null);
    list.forEach((p, i) => { slots[FILL[i]] = p; });
    const bays = slots.map((p, slot) => capsule(team, p, slot)).join("");
    return `<div class="goatspage nohelm"><section class="card goatscard"><h2>${h.esc(team.name)} Hall Of Fame</h2>` +
      `<p class="note">${list.length ? "Click a capsule to bring the player to the middle." : "No one has been inducted yet."}</p>` +
      `<div class="goathall"><div class="goatroom" aria-hidden="true"></div><ol class="goatwall">${bays}</ol>` +
      '<div class="goatfloor" aria-hidden="true"><div class="goatdisc"><i></i><i></i></div></div>' +
      '<div class="goatstand"></div><div class="goatinfo" aria-live="polite"></div></div></section></div>';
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
    fig.style.visibility = "hidden";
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
