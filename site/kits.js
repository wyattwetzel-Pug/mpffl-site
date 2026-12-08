/* A team's Kits tab: every look it has, from the helmet down to the cleats. The pictures are listed in helmets.js.
   Anyone can look at any team's kits with the picker at the top. */
(() => {
  "use strict";

  const PIECES = [["helmet", "Helmet"], ["jersey", "Jersey"], ["pants", "Pants"], ["cleats", "Cleats"]];

  function render(team, teams, esc) {
    const H = window.HELMETS;
    const looks = H.kit(team.id);
    const sent = looks.some((l) => l.jersey);
    const picker = `<label class="kitpick">Show kits for <select class="yearpick" id="kit-team">${[...teams].sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => `<option value="${esc(t.id)}"${t.id === team.id ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>`;
    const logo = H.hasLogo(team.id) ? `<img class="kitlogo" src="${esc(H.logo(team.id))}" alt="">` : "";
    const piece = (look, [key, label]) => `<figure class="kit-${key}">` +
      (look[key] ? `<img src="${esc(look[key])}" alt="${esc(`${team.name} ${look.name.toLowerCase()} ${label.toLowerCase()}`)}" loading="lazy">`
        : '<span class="kitnone">No picture yet</span>') +
      `<figcaption>${label}</figcaption></figure>`;
    const racks = !sent
      ? `<p class="kitempty">${esc(team.name)} has not sent a uniform yet.</p>` +
        (looks[0]?.helmet ? `<div class="kitracks one"><section class="kitrack"><h3>Helmet</h3>${piece(looks[0], PIECES[0])}</section></div>` : "")
      : `<div class="kitracks">${looks.map((look) =>
        `<section class="kitrack"><h3>${look.name}</h3>${PIECES.map((p) => piece(look, p)).join("")}</section>`).join("")}</div>`;
    return `<div class="kits nohelm"><header>${logo}<h2>${esc(team.name)} Kits</h2>${picker}</header>${racks}</div>`;
  }

  document.addEventListener("change", (event) => {
    if (event.target.id === "kit-team") location.hash = `#teams/${event.target.value}/kits`;
  });

  window.KITS = { render };
})();
