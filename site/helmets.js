/* Each team's helmet. A team listed in COLORS gets its helmet beside its name wherever the site writes it,
   and big on the Matchup tab. To give a team a color, use a picture in art/helmets/
   (tools/helmets.py paints new colors) and set it here. No two teams share one. */
(() => {
  "use strict";

  const COLORS = {
    wyatt: "xoski",
    robby: "bukkak",
    // The rest were handed out at random until their owners pick.
    "will-t": "lime",
    xavier: "navy",
    marco: "teal",
    trey: "sky",
    diego: "yellow",
    dalton: "red",
    ludda: "purple",
    adrian: "brown",
    dylan: "pink",
    qasim: "black",
    "rob-t": "blue",
    "zane-x-charlie": "maroon",
    leif: "silver",
    "griff-x-lucca": "orange",
  };

  // A team that has made an away helmet (art/helmets/<color>-away.png). Everyone else wears the same helmet at home and away.
  const AWAY = new Set(["xoski", "bukkak"]);

  const has = (id) => Object.hasOwn(COLORS, id);
  // Pass away = true for the helmet worn when the team is the visiting side of a matchup. Home is the default everywhere else.
  const src = (id, away = false) => {
    const color = has(id) ? COLORS[id] : "blank";
    return `art/helmets/${color}${away && AWAY.has(color) ? "-away" : ""}.png`;
  };

  // The teams visiting this week (the second side of each matchup). Their name-side helmets show the away one.
  let visiting = new Set();
  const now = (id) => src(id, visiting.has(id));
  function setAway(ids) {
    visiting = new Set(ids);
    document.querySelectorAll("img[data-helm]").forEach((img) => { img.src = now(img.dataset.helm); });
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

  // "teams" is the league's list. The name has to start the piece of text: "Wyatt", "Wyatt’s Lineup", "Wyatt (9-3)".
  function watch(teams) {
    names = teams.filter((t) => has(t.id)).map((t) =>
      [t.name, t.id, new RegExp(`^${t.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|’s\\b|\\s*[(,.:·])`)]);
    sweep(document.body);
    new MutationObserver((changes) => changes.forEach((c) =>
      c.type === "characterData" ? mark(c.target) : c.addedNodes.forEach(sweep)))
      .observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  window.HELMETS = { has, src, now, setAway, watch };
})();
