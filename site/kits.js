/* A team's Kits tab: every look it had in a season, from the helmet down to the cleats. The pictures, and which season
   had which, are listed in helmets.js. Anyone can look at any team's kits with the pickers at the top. */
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
    const piece = (look, [key, label]) => `<figure class="kit-${key}">` +
      (look[key] ? `<img src="${esc(look[key])}" alt="${esc(`${team.name} ${look.name.toLowerCase()} ${label.toLowerCase()}`)}" loading="lazy">`
        : '<span class="kitnone">No picture yet</span>') +
      `<figcaption>${label}</figcaption></figure>`;
    const racks = !kit
      ? '<p class="kitna">N/A</p>'
      : !sent
      ? `<p class="kitempty">${esc(team.name)} has not sent a uniform yet.</p>` +
        (looks[0]?.helmet ? `<div class="kitracks one"><section class="kitrack"><h3>Helmet</h3>${piece(looks[0], PIECES[0])}</section></div>` : "")
      : `<div class="kitracks">${looks.map((look) =>
        `<section class="kitrack"><h3>${look.name}</h3>${PIECES.map((p) => piece(look, p)).join("")}</section>`).join("")}</div>`;
    return `<div class="kits nohelm"><header>${logo}<h2>${esc(team.name)} Kits</h2>${years}${picker}</header>${racks}</div>`;
  }

  document.addEventListener("change", (event) => {
    if (event.target.id === "kit-team") location.hash = `#teams/${event.target.value}/kits`;
    if (event.target.id === "kit-year" && shown) {
      season = Number(event.target.value);
      event.target.closest(".kits").outerHTML = render(...shown);
      document.getElementById("kit-year")?.focus({ preventScroll: true });
    }
  });

  window.KITS = { render };
})();
