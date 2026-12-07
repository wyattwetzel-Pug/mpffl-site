/* A team's Goats tab: the franchise's best players, standing in a line in the team's jersey.
   For now the line is empty places ("To be added"). Fill GOATS in by hand once the players are chosen:
   GOATS[team id] = [{ name: "Josh Allen", number: 17, years: "2025 – 2026", note: "Why he is a goat" }, ...]
   The jersey is the team's own picture when it has sent one (art/uniforms/), otherwise a plain jersey in its helmet color. */
(function () {
  "use strict";

  const PLACES = 5; // empty places shown until a team has its goats
  const GOATS = {};

  let h; // helpers handed over by app.js: { esc, clubName }

  const jersey = (team, number) => {
    const H = window.HELMETS;
    const u = H?.uniform(team.id);
    const color = (H && H.shade(team.id)) || "#4b5d52";
    const body = u?.jersey
      ? `<image href="${h.esc(u.jersey)}" x="0" y="0" width="230" height="230" preserveAspectRatio="xMidYMid meet"/>`
      : `<path d="M62 18 Q115 52 168 18 L214 40 L226 102 L190 112 L186 226 L44 226 L40 112 L4 102 L16 40Z" fill="${color}"/>` +
        '<path d="M62 18 Q115 52 168 18" fill="none" stroke="#fff" stroke-width="4" opacity=".55"/>' +
        '<path d="M4 102 L40 112 L42 96 L12 88Z M226 102 L190 112 L188 96 L218 88Z" fill="#fff" opacity=".4"/>' +
        (number ? `<text x="115" y="150" text-anchor="middle" font-size="64" font-weight="800" fill="#fff" opacity=".85">${h.esc(String(number))}</text>` : "");
    return `<svg class="goatjersey" viewBox="0 0 230 230" aria-hidden="true">${body}</svg>`;
  };

  function render(team) {
    const list = GOATS[team.id] || [];
    const places = list.length ? list : Array.from({ length: PLACES }, () => null);
    const figures = places.map((p, i) => `<li class="goat${p ? "" : " empty"}">${jersey(team, p?.number)}` +
      `<b>${p ? h.esc(p.name) : "To be added"}</b><small>${p ? h.esc(p.years || "") : `Goat #${i + 1}`}</small>${p?.note ? `<em>${h.esc(p.note)}</em>` : ""}</li>`).join("");
    return `<div class="goatspage nohelm"><section class="card goatscard"><h2>${h.esc(team.name)} Goats</h2>` +
      `<p class="note">The best players in ${h.esc(h.clubName(team))} history.</p><ol class="goatline">${figures}</ol></section></div>`;
  }

  window.GOATS = { attach: (helpers) => { h = helpers; }, render };
})();
