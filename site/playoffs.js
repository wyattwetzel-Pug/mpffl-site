/* The Playoff Picture: the league's poster, with the teams, records and numbers drawn on it live.
   art/playoffs.jpg is the poster's scenery, title and trophy; every box is drawn here, in the poster's own
   measurements (1672 wide by 941 tall). */
(function () {
  "use strict";

  const WIDTH = 1672;
  const HEIGHT = 941;
  const PRINTED = 2026; // the season written on the poster
  const CREAM = "#efe9dc";
  const PALE = "#f5efe1";
  const DARK = "#0c2317";
  const INK = "#111a12";

  let esc;
  const text = (x, y, value, { size = 24, fill = INK, anchor = "start", weight = 700, spacing = 0, italic = false } = {}) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="${anchor}" font-weight="${weight}"` +
    `${spacing ? ` letter-spacing="${spacing}"` : ""}${italic ? ' font-style="italic"' : ""}>${value}</text>`;
  const box = (x, y, w, h, r, fill, extra = "") => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
  const line = (x1, y1, x2, y2, stroke, extra = "") => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="1.5" ${extra}/>`;
  const team = (t, drawn) => `<a href="#teams/${esc(t.id)}">${drawn}</a>`;
  // The type size at which a name fits in "room": long team names are written smaller.
  const fitted = (name, size, room) => Math.min(size, room / (name.length * 0.5));
  const record = (t) => `${t.w} – ${t.l}${t.t ? ` – ${t.t}` : ""}`;
  // A dark header across the top of a cream card.
  const topped = (x, y, w, h, head, r) => box(x, y, w, h, r, CREAM, 'stroke="#fbf6ea" stroke-width="2" filter="url(#pp-shadow)"') +
    `<path d="M${x} ${y + head}V${y + r}a${r} ${r} 0 0 1 ${r} -${r}H${x + w - r}a${r} ${r} 0 0 1 ${r} ${r}V${y + head}Z" fill="url(#pp-green)"/>`;

  function badge(data) {
    return box(1445, 45, 198, 54, 27, "#13301f", `stroke="${CREAM}" stroke-width="2"`) +
      text(1546, 80, data.final ? "FINAL" : `WEEK ${data.week}`, { size: 24, fill: PALE, anchor: "middle", spacing: 4 });
  }

  // The seven playoff teams, with the line under the four division winners.
  function playoffs(data) {
    const rows = data.seeds.map((t, i) => {
      const y = 326 + i * 74 + (i >= 4 ? 36 : 0);
      return team(t, box(55, y, 502, 68, 15, "url(#pp-green)", 'stroke="#2e4a37" stroke-width="1"') +
        // The seed's box turns gold once the team has clinched a playoff place.
        box(66, y + 8, 71, 52, 10, t.clinched ? "url(#pp-gold)" : CREAM) + text(101, y + 45, i + 1, { size: 31, anchor: "middle" }) +
        (t.clinched ? `<title>${esc(t.name)} has clinched the playoffs</title>` : "") +
        text(162, y + 32, esc(t.name), { size: fitted(t.name, 31, 305), fill: PALE }) + text(162, y + 58, record(t), { size: 20, fill: PALE, weight: 600 }) +
        `<image href="${window.HELMETS.has(t.id) ? window.HELMETS.src(t.id) : "art/laurel.svg"}" x="480" y="${y + 9}" width="60" height="52"/>`);
    }).join("");
    const middle = 326 + 4 * 74 + 18;
    return topped(37, 241, 538, 649, 90, 28) +
      box(39, 312, 534, 576, 22, CREAM) +
      text(311, 290, "PLAYOFFS", { size: 36, fill: PALE, anchor: "middle", spacing: 9, italic: true }) + rows +
      line(57, middle, 150, middle, "#2b3a2e", 'stroke-dasharray="16 5"') + line(463, middle, 556, middle, "#2b3a2e", 'stroke-dasharray="16 5"') +
      text(309, middle + 6, "IN THE PLAYOFFS", { size: 18, anchor: "middle", spacing: 5 });
  }

  function format(data) {
    return topped(621, 684, 404, 197, 55, 22) +
      text(823, 721, "PLAYOFF FORMAT", { size: 23, fill: PALE, anchor: "middle", spacing: 4 }) +
      text(711, 806, data.seeds.length, { size: 56, anchor: "middle" }) + text(711, 843, "TEAMS", { size: 18, anchor: "middle", spacing: 3 }) +
      line(798, 770, 798, 846, "#b9b2a1") +
      // "#1 / SEED GETS A BYE", or "TOP 2 / SEEDS GET BYES".
      text(910, 801, data.byes === 1 ? "#1" : `TOP ${data.byes}`, { size: 40, anchor: "middle" }) +
      text(910, 836, data.byes === 1 ? "SEED GETS A BYE" : "SEEDS GET BYES", { size: 18, anchor: "middle", spacing: 1 });
  }

  // "In the Hunt" over "Eliminated". The rows share the height, however the teams are split.
  function chasing(data) {
    const count = Math.max(1, data.hunt.length) + Math.max(1, data.out.length);
    const row = Math.min(56, 366 / count);
    const panel = (y, title, tone, list, gone, none) => {
      const height = 112 + Math.max(1, list.length) * row + 14;
      const head = box(1068, y, 574, height, 24, CREAM, 'stroke="#fbf6ea" stroke-width="2" filter="url(#pp-shadow)"') +
        text(1355, y + 49, title, { size: 37, fill: tone, anchor: "middle", spacing: 2 }) +
        (gone ? "" : text(1097, y + 93, "SEED", { size: 17, fill: "#6d6f63", spacing: 1 })) +
        text(gone ? 1176 : 1190, y + 93, "TEAM", { size: 17, fill: "#6d6f63", spacing: 1 }) +
        text(1475, y + 93, "RECORD", { size: 17, fill: "#6d6f63", anchor: "middle", spacing: 1 }) +
        text(1590, y + 93, "GB", { size: 17, fill: "#6d6f63", anchor: "middle", spacing: 1 }) +
        line(1096, y + 108, 1616, y + 108, "#cfc8b8");
      const size = Math.min(27, row * 0.58);
      const rows = list.map((t, i) => {
        const top = y + 112 + i * row;
        const base = top + row / 2 + size * 0.34;
        const mark = Math.min(43, row - 7);
        const fill = gone ? "#767b6f" : i ? "#1d4a2c" : "#0b2014";
        return team(t, box(1097, top + (row - mark) / 2, 63, mark, 9, fill) +
          text(1128.5, top + row / 2 + size * 0.3, t.seed, { size: size * 0.85, fill: PALE, anchor: "middle" }) +
          (window.HELMETS.has(t.id) ? `<image href="${window.HELMETS.src(t.id)}" x="1180" y="${top + (row - mark) / 2}" width="${mark * 1.15}" height="${mark}"/>` : "") +
          text(window.HELMETS.has(t.id) ? 1186 + mark * 1.15 : 1191, base, esc(t.name), { size: fitted(t.name, size, 195) }) + text(1475, base, record(t), { size: size * 0.92, anchor: "middle", weight: 600 }) +
          text(1590, base, t.gb.toFixed(1), { size: size * 0.92, anchor: "middle", weight: 600 })) +
          (i < list.length - 1 ? line(1096, top + row, 1616, top + row, "#d8d1c1") : "");
      }).join("");
      const empty = list.length ? "" : text(1355, y + 112 + row / 2 + 7, none, { size: 20, fill: "#6d6f63", anchor: "middle", weight: 600 });
      return { height, drawn: head + rows + empty };
    };
    const hunt = panel(244, "IN THE HUNT", DARK, data.hunt, false, data.final ? "The regular season is over." : "No other team is in the hunt.");
    const out = panel(244 + hunt.height + 20, "ELIMINATED", "#4d5446", data.out, true, "No team is eliminated yet.");
    return hunt.drawn + out.drawn;
  }

  function render(data, escape) {
    esc = escape;
    const G = window.GUEST; // a league someone added has its own name written over MPFFL's
    const defs = '<defs><linearGradient id="pp-green" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#173a26"/>' +
      '<stop offset="1" stop-color="#07180f"/></linearGradient><linearGradient id="pp-gold" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0" stop-color="#f0d68f"/><stop offset=".55" stop-color="#d4b063"/><stop offset="1" stop-color="#b58f45"/></linearGradient><filter id="pp-shadow" x="-10%" y="-10%" width="120%" height="125%">' +
      '<feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#000" flood-opacity=".28"/></filter><filter id="pp-soft" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="7"/></filter></defs>';
    const season = data.season === PRINTED ? ""
      : box(640, 208, 392, 42, 21, "#0d2418") + text(836, 238, `${data.season} SEASON`, { size: 26, fill: PALE, anchor: "middle", spacing: 10 });
    const whole = `${defs}<image href="art/playoffs.jpg" width="${WIDTH}" height="${HEIGHT}"/>${G ? `<rect x="764" y="32" width="228" height="58" rx="10" fill="#15301f" filter="url(#pp-soft)"/>` + text(878, 60 + Math.min(44, 380 / [...G.name].length) * 0.34, esc(G.name), { size: Math.min(44, 380 / [...G.name].length), fill: PALE, anchor: "middle" }) : ""}${season}${badge(data)}${playoffs(data)}${format(data)}${chasing(data)}`;
    /* One view of the poster: all of it, or one part of it for a narrow screen. Each view names its colours and
       shadow for itself, because those defined in a hidden drawing do not show in another. */
    let views = 0;
    const view = (x, y, w, h, label, cls) => {
      views += 1;
      const own = whole.replace(/pp-(green|gold|shadow)/g, `pp-$1-${views}`);
      return `<svg class="${cls}" viewBox="${x} ${y} ${w} ${h}" role="group" aria-label="${label}">${own}</svg>`;
    };
    return '<div class="playoffpage"><p><a href="#home">← Standings</a></p>' +
      view(0, 0, WIDTH, HEIGHT, "Playoff Picture", "poster wide") +
      '<div class="posterstack">' + view(330, 18, 1012, 218, "Playoff Picture", "poster") + view(1436, 36, 216, 72, "Week", "poster week") +
      view(28, 232, 556, 668, "Playoff teams", "poster") + view(1058, 234, 594, 660, "In the hunt and eliminated", "poster") +
      view(610, 674, 426, 218, "Playoff format", "poster") + "</div></div>";
  }

  window.PLAYOFFS = { render };
})();
