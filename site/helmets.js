/* Each team's helmet. A team listed in COLORS gets its helmet beside its name wherever the site writes it,
   and big on the Matchup tab. To give a team a color, use a picture in art/helmets/
   (tools/helmets.py paints new colors) and set it here. No two teams share one. */
(() => {
  "use strict";

  const COLORS = {
    wyatt: "xo",
    robby: "bukkak",
    marco: "swift",
    trey: "bb",
    xavier: "xmen",
    "will-t": "aw",
    "zane-x-charlie": "elite",
    // The rest were handed out at random until their owners pick.
    diego: "cero",
    dalton: "dalt",
    ludda: "bulls",
    adrian: "dnd",
    dylan: "pickle",
    qasim: "laurel",
    "rob-t": "rotty",
    leif: "silver",
    "griff-x-lucca": "monarchs",
  };

  // Teams with a new look for 2027 keep the old one until their 2026 is over. app.js says whose is with rebrands().
  const REBRANDS = { wyatt: { old: "pug", next: "xo" }, "zane-x-charlie": { old: "maroon", next: "elite" }, adrian: { old: "strib", next: "dnd" } };
  // Teams that have an old logo to show while they wait: art/logos/<name>.png.
  const OLD_LOGOS = { wyatt: "wyatt-2026", adrian: "adrian-2026" };
  const waiting = new Set((window.LEAGUE?.season || 2026) < 2027 ? Object.keys(REBRANDS) : []);
  waiting.forEach((id) => { COLORS[id] = REBRANDS[id].old; });

  // The extra helmets a team has made (art/helmets/<color>-away.png and <color>-alt.png). A team without them wears the
  // same helmet whichever it picks.
  const EXTRA = { pickle: ["away", "alt"], rotty: ["away", "alt"], laurel: ["alt"], monarchs: ["away", "alt"], dalt: ["away", "alt"], xo: ["away", "alt"], doggers: ["away", "alt"], bukkak: ["away", "alt"], swift: ["away", "alt"], bb: ["away", "alt"], xmen: ["away", "alt"], bulls: ["away", "alt"], dnd: ["away", "alt"], strib: ["away", "alt"], pug: ["away", "alt"], aw: ["away", "alt"], cero: ["away", "alt"], pigskin: ["away", "alt"], elite: ["away", "alt"] };
  const NAMES = { home: "Home", away: "Away", alt: "Alternate" };

  const G = window.GUEST; // a league someone added (league.html) has its own logos and jerseys, and none of these pictures
  // Pictures the commissioner has added on the Branding page (brand.js): { logo, helmets, pants }, and the jerseys as home, away
  // and alt. They take the place of the site's own.
  const added = {};
  const has = (id) => Boolean(G) || Object.hasOwn(COLORS, id);
  // The choices a team can make, besides Auto.
  const options = (id) => {
    const more = has(id) ? ["away", "alt"].filter((k) => (EXTRA[COLORS[id]] || []).includes(k) || added[id]?.helmets?.[k]) : [];
    return more.length ? ["home", ...more] : [];
  };
  // The picture for one named helmet: "home", "away" or "alt".
  // (Elite, from 2027, has no "-r" picture in use: its other side is the picture turned around.)
  // Helmets with words or a logo have an "-r" picture for when the site shows them turned around:
  // the words are mirrored in it, so they read correctly once the page flips the helmet.
  const WORDS = new Set(["pickle", "pickle-away", "pickle-alt", "rotty", "rotty-away", "rotty-alt", "laurel", "laurel-alt", "monarchs", "monarchs-away", "monarchs-alt", "dalt", "dalt-away", "dalt-alt", "xo", "xo-away", "xo-alt", "doggers", "doggers-away", "doggers-alt", "swift", "swift-away", "swift-alt", "dnd", "dnd-away", "dnd-alt", "strib", "strib-away", "strib-alt", "xmen", "xmen-away", "xmen-alt", "bulls", "bulls-away", "bulls-alt", "bukkak", "bukkak-away", "bukkak-alt", "pug", "pug-away", "pug-alt", "aw", "aw-away", "aw-alt", "cero", "cero-away", "cero-alt", "pigskin", "pigskin-away", "pigskin-alt"]);
  const file = (id, kind = "home", flip = false) => {
    if (G) return G.logo(id);
    const color = has(id) ? COLORS[id] : "blank";
    const mine = added[id]?.helmets;
    if (mine?.[kind]) return mine[kind];
    if (mine?.home && !(EXTRA[color] || []).includes(kind)) return mine.home; // no picture of its own for this one
    const name = `${color}${kind !== "home" && (EXTRA[color] || []).includes(kind) ? `-${kind}` : ""}`;
    return `art/helmets/${name}${flip && WORDS.has(name) ? "-r" : ""}.png`;
  };

  /* What each team has chosen to wear (database/helmets.sql): home, away or alt. A team that has not chosen is on Auto:
     the away helmet when it is visiting this week, the home one otherwise. Pass away = true for the visiting side of a
     matchup; a helmet a team picked itself wins over that. */
  const CACHE = "mpffl.helmets";
  let picked = {};
  try { picked = JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { picked = {}; }
  const chosen = (id) => (options(id).includes(picked[id]) ? picked[id] : "");
  const src = (id, away = false, flip = false) => file(id, chosen(id) || (away ? "away" : "home"), flip);

  /* Real uniforms a team has sent, drawn behind its box score on the Matchup page (art/uniforms/). Keyed by helmet color, then by
     home, away or alt: the jersey picture. A look that is missing
     uses the home one; a team with none gets a plain uniform in its helmet color. */
  const UNIFORMS = {
    pug: { home: { jersey: "pug-home-jersey" }, away: { jersey: "pug-away-jersey" }, alt: { jersey: "pug-alt-jersey" } }, // Wyatt in 2026
    aw: { home: { jersey: "aw-home-jersey" }, away: { jersey: "aw-away-jersey" }, alt: { jersey: "aw-alt-jersey" } }, // Will from 2027
    cero: { home: { jersey: "cero-home-jersey" }, away: { jersey: "cero-away-jersey" }, alt: { jersey: "cero-alt-jersey" } }, // Diego from 2026
    pigskin: { home: { jersey: "pigskin-home-jersey" }, away: { jersey: "pigskin-away-jersey" }, alt: { jersey: "pigskin-alt-jersey" } }, // Will in 2025
    elite: { home: { jersey: "elite-home-jersey" }, away: { jersey: "elite-away-jersey" }, alt: { jersey: "elite-alt-jersey" } }, // Zane x Charlie from 2027
    xo: { home: { jersey: "xoski-home-jersey" }, away: { jersey: "xoski-away-jersey" }, alt: { jersey: "xoski-alt-jersey" } },
    doggers: { home: { jersey: "doggers-home-jersey" }, away: { jersey: "doggers-away-jersey" }, alt: { jersey: "doggers-alt-jersey" } },
    bukkak: { home: { jersey: "bukkak-home-jersey" }, away: { jersey: "bukkak-away-jersey" }, alt: { jersey: "bukkak-alt-jersey" } },
    swift: { home: { jersey: "swift-home-jersey" }, away: { jersey: "swift-away-jersey" }, alt: { jersey: "swift-alt-jersey" } },
    bb: { home: { jersey: "bb-home-jersey" }, away: { jersey: "bb-away-jersey" }, alt: { jersey: "bb-alt-jersey" } },
    xmen: { home: { jersey: "xmen-home-jersey" }, away: { jersey: "xmen-away-jersey" }, alt: { jersey: "xmen-alt-jersey" } },
    bulls: { home: { jersey: "bulls-home-jersey" }, away: { jersey: "bulls-away-jersey" }, alt: { jersey: "bulls-alt-jersey" } },
    dalt: { home: { jersey: "dalt-home-jersey" }, away: { jersey: "dalt-away-jersey" }, alt: { jersey: "dalt-alt-jersey" } }, // Dalton from 2027
    strib: { home: { jersey: "strib-home-jersey" }, away: { jersey: "strib-away-jersey" }, alt: { jersey: "strib-alt-jersey" } },
    dnd: { home: { jersey: "dnd-home-jersey" }, away: { jersey: "dnd-away-jersey" }, alt: { jersey: "dnd-alt-jersey" } },
    pickle: { home: { jersey: "pickle-home-jersey" }, away: { jersey: "pickle-away-jersey" }, alt: { jersey: "pickle-alt-jersey" } }, // Dylan (Dyl)
    rotty: { home: { jersey: "rotty-home-jersey" }, away: { jersey: "rotty-away-jersey" }, alt: { jersey: "rotty-alt-jersey" } }, // Rob (Robweilers)
    laurel: { home: { jersey: "laurel-home-jersey" }, alt: { jersey: "laurel-alt-jersey" } }, // Qasim (Qasanova); the white away kit is still to come
    monarchs: { home: { jersey: "monarchs-home-jersey" }, away: { jersey: "monarchs-away-jersey" }, alt: { jersey: "monarchs-alt-jersey" } }, // Griff x Lucca (LG Monarchs)
  };
  const own = (id, pictures) => { added[id] = pictures; };
  const uniform = (id, away = false) => {
    if (G) return G.uniform(id, away);
    const mine = added[id]?.[chosen(id) || (away ? "away" : "home")] || added[id]?.home;
    if (mine) return { jersey: mine };
    const set = has(id) && UNIFORMS[COLORS[id]];
    if (!set) return null;
    const look = set[chosen(id) || (away ? "away" : "home")] || set.home;
    return { jersey: `art/uniforms/${look.jersey}.png` };
  };

  // The site's own helmet, jersey or pants for one look, "" when the team has none (for the Branding page).
  const piece = (id, kind, look) => {
    const color = !G && has(id) ? COLORS[id] : "";
    if (!color) return "";
    if (kind === "helmet") return look === "home" || (EXTRA[color] || []).includes(look) ? `art/helmets/${color}${look === "home" ? "" : `-${look}`}.png` : "";
    if (!UNIFORMS[color]?.[look]) return "";
    return kind === "jersey" ? `art/uniforms/${UNIFORMS[color][look].jersey}.png` : PANTS.has(color) ? `art/kits/${color}-${look}-pants.png` : "";
  };

  /* The Kits tab: helmet, jersey, pants and cleats for each look. Pants and cleats are art/kits/<color>-<look>-pants.png
     and -cleats.png: list a color here once its pictures are added. A look wears another look's helmet only where the
     team's sheet shows that; otherwise a missing helmet is left empty. */
  const PANTS = new Set(["dalt", "xo", "doggers", "bukkak", "swift", "bb", "xmen", "bulls", "dnd", "strib", "pug", "aw", "elite", "pigskin", "cero", "monarchs", "pickle", "rotty", "laurel"]);
  const CLEATS = new Set(["xo", "doggers", "swift", "bb", "xmen", "bulls"]);
  // Colors whose Kits tab has its own jersey pictures (art/kits/<color>-<look>-jersey.png), turned like the pants.
  // The Matchup page keeps the front-on ones in art/uniforms/.
  const TURNED = new Set(["xo"]);
  const SHARED = {};
  // Colors with no helmet picture: their Kits tab leaves the helmet empty.
  const NO_HELMET = new Set();
  // Other versions of a look's helmet, shown on the Kits tab only: arrows beside the helmet switch between them.
  // Each is art/helmets/<name>.png with an "-r" picture for its other side.
  const VARIANTS = { "xo-alt": ["xo-alt2"], "bukkak-alt": ["bukkak-alt2"] };

  /* Clicking a piece flips it to its other side. A helmet's is its "-r" picture (or the same one) turned around, and a
     cleat's is its picture turned around, unless the color is in OTHER (art/kits/<color>-<look>-cleats-other.png).
     BACKS lists the jerseys and pants with a back picture, art/kits/<name>-back.png; the others show their shape and
     say there is none. */
  const BACKS = new Set(["dalt-home-jersey", "dalt-away-jersey", "dalt-alt-jersey", "dalt-home-pants", "dalt-away-pants", "dalt-alt-pants",
    "xo-home-jersey", "xo-away-jersey", "xo-alt-jersey", "xo-home-pants", "xo-away-pants", "xo-alt-pants",
    "aw-home-jersey", "aw-away-jersey", "aw-alt-jersey", "aw-home-pants", "aw-away-pants", "aw-alt-pants",
    "elite-home-jersey", "elite-away-jersey", "elite-alt-jersey", "elite-home-pants", "elite-away-pants", "elite-alt-pants",
    "bulls-home-jersey", "bulls-away-jersey", "bulls-alt-jersey", "bulls-home-pants", "bulls-away-pants", "bulls-alt-pants",
    "cero-home-jersey", "cero-away-jersey", "cero-alt-jersey", "cero-home-pants", "cero-away-pants", "cero-alt-pants",
    "pigskin-home-jersey", "pigskin-away-jersey", "pigskin-alt-jersey", "pigskin-home-pants", "pigskin-away-pants", "pigskin-alt-pants",
    "bb-home-jersey", "bb-away-jersey", "bb-alt-jersey", "bb-home-pants", "bb-away-pants", "bb-alt-pants",
    "strib-home-jersey", "strib-away-jersey", "strib-alt-jersey", "strib-home-pants", "strib-away-pants", "strib-alt-pants",
    "dnd-home-jersey", "dnd-away-jersey", "dnd-alt-jersey", "dnd-home-pants", "dnd-away-pants", "dnd-alt-pants",
    "bukkak-home-jersey", "bukkak-away-jersey", "bukkak-alt-jersey", "bukkak-home-pants", "bukkak-away-pants", "bukkak-alt-pants",
    "monarchs-home-jersey", "monarchs-away-jersey", "monarchs-alt-jersey", "monarchs-home-pants", "monarchs-away-pants", "monarchs-alt-pants",
    "pickle-home-jersey", "pickle-away-jersey", "pickle-alt-jersey", "pickle-home-pants", "pickle-away-pants", "pickle-alt-pants",
    "rotty-home-jersey", "rotty-away-jersey", "rotty-alt-jersey", "rotty-home-pants", "rotty-away-pants", "rotty-alt-pants",
    "laurel-home-jersey", "laurel-alt-jersey", "laurel-home-pants", "laurel-alt-pants"]);
  const OTHER = new Set(["xo"]);
  const backs = (color, look, helmet, front) => {
    const name = helmet && `${color}${helmet === "home" ? "" : `-${helmet}`}`;
    const behind = (piece) => (BACKS.has(`${color}-${look}-${piece}`) ? { src: `art/kits/${color}-${look}-${piece}-back.png` } : null);
    return {
      helmet: name ? { src: `art/helmets/${name}${WORDS.has(name) ? "-r" : ""}.png`, flip: true } : null,
      jersey: behind("jersey"),
      pants: behind("pants"),
      cleats: OTHER.has(color) ? { src: `art/kits/${color}-${look}-cleats-other.png` } : { src: front.cleats, flip: true },
    };
  };

  /* Which kit a team wore each season. Every season up to NO_KITS_THROUGH reads N/A. A team not listed under a season
     wore what it has now; null reads N/A. When a team changes its look, list the old one here under the seasons it had it. */
  const KIT_YEARS = [2027, 2026, 2025];
  const NO_KITS_THROUGH = 2025;
  const WORE = { 2025: { adrian: { color: "strib", logo: "art/logos/adrian-2026.png" }, "will-t": { color: "pigskin", logo: "art/logos/will-t-2025.png" }, robby: { color: "bukkak", logo: "" } }, 2027: { adrian: { color: "dnd", logo: "art/logos/adrian.png" }, wyatt: { color: "xo", logo: "art/logos/wyatt.png" }, "will-t": { color: "aw", logo: "art/logos/will-t.png" },
    "zane-x-charlie": { color: "elite", logo: "art/logos/zane-x-charlie.png" }, robby: { color: "bukkak", logo: "art/logos/robby.png" } },
    2026: { adrian: { color: "strib", logo: "art/logos/adrian-2026.png" }, wyatt: { color: "pug", logo: "art/logos/wyatt-2026.png" }, robby: { color: "bukkak", logo: "art/logos/robby-2026.png" },
      // these teams' looks are new for 2027, so 2026 reads N/A
      dalton: null, "zane-x-charlie": null } };
  const wore = (id, year) => {
    if (year <= NO_KITS_THROUGH && !(WORE[year] && Object.hasOwn(WORE[year], id))) return null;
    if (WORE[year] && Object.hasOwn(WORE[year], id)) return WORE[year][id];
    return has(id) ? { color: COLORS[id], logo: hasLogo(id) ? logo(id) : "" } : null;
  };

  // { logo, looks } for one season, or null when there is no kit to show.
  const kit = (id, year) => {
    // Pictures added on the Branding page go on the kit of this season and later.
    const mine = year >= (window.LEAGUE?.season || year) ? added[id] : null;
    const LOOKS = ["home", "away", "alt"];
    const extra = LOOKS.filter((l) => mine?.[l] || mine?.helmets?.[l] || mine?.pants?.[l]);
    const then = wore(id, year) || (extra.length && has(id) ? { color: COLORS[id], logo: hasLogo(id) ? logo(id) : "" } : null);
    if (!then) return null;
    const { color } = then;
    const jerseys = UNIFORMS[color];
    const looks = LOOKS.filter((l) => (jerseys ? jerseys[l] : l === "home") || extra.includes(l)).map((look) => {
      const helmet = NO_HELMET.has(color) ? "" : look === "home" || (EXTRA[color] || []).includes(look) ? look : SHARED[color]?.[look];
      const front = {
        helmet: helmet ? `art/helmets/${color}${helmet === "home" ? "" : `-${helmet}`}.png` : "",
        jersey: !jerseys?.[look] ? "" : TURNED.has(color) ? `art/kits/${color}-${look}-jersey.png` : `art/uniforms/${jerseys[look].jersey}.png`,
        pants: PANTS.has(color) && jerseys?.[look] ? `art/kits/${color}-${look}-pants.png` : "",
        cleats: CLEATS.has(color) ? `art/kits/${color}-${look}-cleats.png` : "",
      };
      const more = VARIANTS[`${color}-${look}`];
      return { look, name: NAMES[look], ...front, backs: backs(color, look, helmet, front),
        variants: more ? more.map((n) => ({ helmet: `art/helmets/${n}.png`, back: { src: `art/helmets/${n}-r.png`, flip: true } })) : null };
    });
    for (const l of looks) {
      const [helmet, top, pants] = [mine?.helmets?.[l.look], mine?.[l.look], mine?.pants?.[l.look]];
      if (helmet) Object.assign(l, { helmet, backs: { ...l.backs, helmet: { src: helmet, flip: true } }, variants: null });
      if (top) Object.assign(l, { jersey: top, backs: { ...l.backs, jersey: null } });
      if (pants) Object.assign(l, { pants, backs: { ...l.backs, pants: null } });
    }
    return { logo: added[id]?.logo || then.logo, looks };
  };

  // A team's logo (art/logos/<team id>.png), for the places that show logos instead of helmets: the playoff bracket and the
  // awards voting cards. List a team here once its logo is added; until then it shows its helmet.
  const LOGOS = ["trey", "wyatt", "diego", "robby", "xavier", "adrian", "marco", "will-t", "zane-x-charlie", "dalton", "ludda", "griff-x-lucca", "dylan", "qasim", "rob-t"];
  const hasLogo = (id) => Boolean(G) || LOGOS.includes(id) && !(waiting.has(id) && !OLD_LOGOS[id]); // a team with an old logo shows it meanwhile
  const logo = (id) => (G ? G.logo(id) : added[id]?.logo ? added[id].logo : hasLogo(id) ? `art/logos/${waiting.has(id) ? OLD_LOGOS[id] : id}.png` : has(id) ? file(id, "home") : "art/laurel.svg");
  // A team's own color, for the background behind its logo: the color of its helmet.
  const SHADES = { pigskin: "#16233f", dalt: "#26282c", xo: "#062720", bukkak: "#4f97d6", cero: "#1f48b3", pug: "#0f3320", aw: "#15130d", elite: "#0d1730", doggers: "#5b8fc4", swift: "#1d6f7a", bb: "#4a2a14", xmen: "#4b2a7a", bulls: "#3b8fe0", dnd: "#12192b", strib: "#1a1210",
    lime: "#6f9f1a", yellow: "#c9a40f", red: "#a8232b", brown: "#5c3a21", pink: "#b8508a", black: "#1a1a1a", blue: "#1e4fb0",
    pickle: "#0d1308", rotty: "#1a0707", laurel: "#2a1048", monarchs: "#4a0f1c", maroon: "#6d1a2a", silver: "#7e858a", orange: "#cf6d17" };
  const shade = (id) => (has(id) ? SHADES[COLORS[id]] || "" : "");

  // The teams visiting this week (the second side of each matchup).
  let visiting = new Set();
  const kind = (id) => chosen(id) || (visiting.has(id) ? "away" : "home");
  const now = (id, flip = false) => file(id, kind(id), flip === true); // flip: the "-r" picture, for a helmet the page turns around
  const refresh = () => document.querySelectorAll("img[data-helm]").forEach((img) => { img.src = now(img.dataset.helm); });
  // over(id): that team's 2026 has ended.
  function rebrands(over) {
    let changed = false;
    for (const [id, look] of Object.entries(REBRANDS)) {
      const old = !over(id);
      if (old === waiting.has(id)) continue;
      if (old) waiting.add(id); else waiting.delete(id);
      COLORS[id] = old ? look.old : look.next;
      changed = true;
    }
    if (changed) refresh();
  }
  function setAway(ids) {
    visiting = new Set(ids);
    refresh();
  }

  // Not where the big helmets already are, and not inside menus, fields or drawings.
  const SKIP = "option, select, textarea, script, style, svg, h1, .mu-name, .gsc-name, .nohelm";
  let names = []; // [name, id, pattern] for the teams that have a color

  function mark(node) {
    const text = node.nodeValue.trim();
    if (!text) return;
    const found = names.find(([, , pattern]) => pattern.test(text));
    const parent = node.parentElement;
    if (!found || !parent || parent.closest(SKIP) || node.previousSibling?.classList?.contains("helm")) return;
    const img = document.createElement("img");
    img.className = "helm";
    img.src = now(found[1]);
    img.dataset.helm = found[1];
    img.alt = "";
    parent.insertBefore(img, node);
  }

  function sweep(root) {
    if (root.nodeType === Node.TEXT_NODE) return mark(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(mark);
  }

  // "teams" is the league's list. A name, the owner's or the ESPN one, has to start the piece of text:
  // "Wyatt", "Wyatt’s Lineup", "Pug (9-3)".
  function renamed(teams) {
    names = teams.filter((t) => has(t.id)).flatMap((t) => [...new Set([t.name, t.owner || t.name])].map((name) =>
      [name, t.id, new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|’s\\b|\\s*[(,.:·])`)]));
  }
  function watch(teams) {
    renamed(teams);
    sweep(document.body);
    new MutationObserver((changes) => changes.forEach((c) =>
      c.type === "characterData" ? mark(c.target) : c.addedNodes.forEach(sweep)))
      .observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  
  /* ---------- picking a helmet on the Account page, like picking a kit ---------- */

  let ctx; // { esc, teams(), team(id), changed() }
  let missing = false; // the database step has not been run
  let team = ""; // the team being changed (the commissioner may pick any)
  let slot = null; // the choice being looked at: "auto", "home", "away" or "alt"
  let said = null;
  let busy = false;
  const online = () => Boolean(window.ACCOUNT?.on);
  const target = () => (window.ACCOUNT.isAdmin() && team) || window.ACCOUNT.team();

  async function load() {
    if (!ctx || !online()) return;
    let found;
    try {
      found = (await window.ACCOUNT.rpc("helmet_view")).teams || {};
      missing = false;
    } catch (error) {
      const now = /could not find the function|does not exist/i.test(error.message);
      if (now !== missing) { missing = now; ctx.redraw(); }
      return; // the helmets already here stay
    }
    if (JSON.stringify(found) === JSON.stringify(picked)) return;
    picked = found;
    try { localStorage.setItem(CACHE, JSON.stringify(picked)); } catch { /* read again next time */ }
    refresh();
    ctx.changed();
  }

  const slots = (id) => ["auto", ...options(id)];
  const preview = (id, which) => file(id, which === "auto" ? (visiting.has(id) ? "away" : "home") : which);
  const label = (id, which) => (which === "auto" ? `Auto · ${NAMES[visiting.has(id) ? "away" : "home"]} this week` : NAMES[which]);

  function card() {
    if (!ctx || !online() || !window.ACCOUNT.signedIn()) return "";
    const wrap = (inside) => `<section class="card account helmetpick"><h2>Helmet</h2>${inside}</section>`;
    if (missing) {
      return wrap(`<p class="note">Helmet choices are not set up yet.${window.ACCOUNT.isAdmin() ? " Run the helmet database step (database/helmets.sql)." : ""}</p>`);
    }
    const id = target();
    const esc = ctx.esc;
    const menu = window.ACCOUNT.isAdmin()
      ? `<label class="field">Team<select class="yearpick" id="helmet-team"><option value="" disabled${id ? "" : " selected"}>Pick a team</option>` +
        `${ctx.teams().sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${t.id}"${t.id === id ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>` : "";
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${esc(said.text)}</p>` : "";
    if (!id) return wrap(`${message}${menu}${menu ? "" : '<p class="note">Once the commissioner gives your account a team, you can pick its helmet here.</p>'}`);
    const all = slots(id);
    if (all.length < 2) {
      return wrap(`${message}${menu}<p class="note">${esc(ctx.team(id).name)} does not have home and away helmets yet. Once the team has made them, you can pick which one it wears here.</p>`);
    }
    const wearing = chosen(id) || "auto";
    const looking = all.includes(slot) ? slot : wearing;
    const at = all.indexOf(looking);
    const arrow = (dir, text) => `<button type="button" class="helmetarrow" data-helmet="${dir}" aria-label="${dir === "prev" ? "Previous" : "Next"} helmet"${busy ? " disabled" : ""}>${text}</button>`;
    const tiles = all.map((w) => `<button type="button" class="helmettile${w === looking ? " looking" : ""}${w === wearing ? " wearing" : ""}" data-helmet="look" data-which="${w}" aria-label="${esc(label(id, w))}">` +
      `<img src="${preview(id, w)}" alt=""><span>${w === "auto" ? "Auto" : NAMES[w]}</span></button>`).join("");
    const on = looking === wearing;
    return wrap(`${message}${menu}<div class="helmetstage">${arrow("prev", "‹")}` +
      `<div class="helmetbig"><img src="${preview(id, looking)}" alt="${esc(label(id, looking))} helmet"><b>${esc(label(id, looking))}</b>` +
      `<small>${at + 1} of ${all.length}</small></div>${arrow("next", "›")}</div>` +
      `<div class="helmettiles">${tiles}</div>` +
      `<div class="picturebuttons"><button type="button" class="primary" data-helmet="wear"${busy || on ? " disabled" : ""}>${on ? "Wearing this helmet" : busy ? "Saving…" : "Wear this helmet"}</button></div>` +
      `<p class="note"><b>Auto</b> wears the away helmet when ${esc(ctx.team(id).name)} is the visiting team that week and the home helmet otherwise. Pick one of the others to wear it all the time. Everyone who opens the website sees ${esc(ctx.team(id).name)}’s helmet. Any owner of the team can change it.</p>`);
  }

  async function wear() {
    const id = target();
    const which = slot || chosen(id) || "auto";
    if (busy || !id || !slots(id).includes(which)) return;
    busy = true;
    said = null;
    ctx.redraw();
    try {
      await window.ACCOUNT.rpc("helmet_save", { p_team: id, p_choice: which });
      said = { text: which === "auto" ? "Saved. The helmet follows each week's game." : `Saved. ${ctx.team(id).name} now wears the ${NAMES[which].toLowerCase()} helmet.` };
      await load();
    } catch (error) {
      said = { text: `Not saved. ${error.message}`, bad: true };
    }
    busy = false;
    ctx.redraw();
  }

  function attach(helpers) {
    ctx = helpers;
    if (!online()) return;
    document.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-helmet]");
      if (!button) return;
      const id = target();
      const all = id ? slots(id) : [];
      const here = all.indexOf(slot && all.includes(slot) ? slot : chosen(id) || "auto");
      const act = button.dataset.helmet;
      if (act === "wear") return wear();
      if (act === "look") slot = button.dataset.which;
      else if (all.length) slot = all[(here + (act === "next" ? 1 : -1) + all.length) % all.length];
      said = null;
      ctx.redraw();
    });
    document.addEventListener("change", (event) => {
      if (event.target.id !== "helmet-team") return;
      team = event.target.value;
      slot = null;
      said = null;
      ctx.redraw();
      document.getElementById("helmet-team")?.focus({ preventScroll: true });
    });
    window.addEventListener("hashchange", () => {
      slot = null;
      said = null;
      if (location.hash.startsWith("#account")) load();
    });
    setInterval(() => { if (document.visibilityState === "visible") load(); }, 5 * 60 * 1000);
  }

  // Signing out puts away anything half done.
  function leave() {
    slot = null;
    said = null;
    team = "";
  }

  window.HELMETS = { piece, own, rebrands, renamed, has, src, now, uniform, kit: G ? G.kit : kit, kitYears: G ? G.kitYears : KIT_YEARS, logo, hasLogo, shade, setAway, watch, card, attach, load, leave, options };
})();
