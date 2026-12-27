/* The admin's color for an added league on MPFFL's pages. Those pages are green all through their styles, so this reads
   the styles, turns every green in them into the chosen color (as light and as strong as it was), and uses that copy. */
const HUES = { navy: 218, maroon: 350, purple: 262, teal: 182, orange: 22, black: null };
const KEEP = /\.(win|loss|up|down|anup|andown|pos-|injury|avpill)/; // greens that mean something
let shown = "green";

function recolor([r, g, b, ...alpha], hue) {
  const [x, y, z] = [r, g, b].map((n) => n / 255);
  const [max, min] = [Math.max(x, y, z), Math.min(x, y, z)];
  const span = max - min;
  if (span < 0.02 || max === x) return null; // grey, gold and red stay
  const at = 60 * (max === y ? 2 + (z - x) / span : 4 + (x - y) / span);
  if (at < 85 || at > 178) return null;
  const light = (max + min) / 2;
  const strong = hue === null ? 3 : (100 * span) / (1 - Math.abs(2 * light - 1));
  return `hsl(${hue ?? 0} ${strong.toFixed(1)}% ${(light * 100).toFixed(1)}%${alpha.length ? ` / ${alpha[0]}` : ""})`;
}
const turned = (css, hue) => css.replace(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/g, (all, r, g, b, a) => recolor(a === undefined ? [+r, +g, +b] : [+r, +g, +b, a], hue) || all)
  .replace(/#([0-9a-f]{6})\b/gi, (all, hex) => recolor([0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)), hue) || all);
const rule = (r, hue) => {
  if (r.cssRules?.length && r.conditionText !== undefined) return `@${r instanceof CSSMediaRule ? "media" : r instanceof CSSSupportsRule ? "supports" : "container"} ${r instanceof CSSContainerRule ? r.containerName : ""} ${r instanceof CSSContainerRule ? r.containerQuery : r.conditionText} {${[...r.cssRules].map((x) => rule(x, hue)).join("\n")}}`;
  return r.selectorText && KEEP.test(r.selectorText) ? r.cssText : turned(r.cssText, hue);
};

export function tint(color) {
  const look = Object.hasOwn(HUES, color) ? color : "green";
  if (look === shown) return;
  shown = look;
  for (const link of document.querySelectorAll('link[rel="stylesheet"]')) {
    if (new URL(link.href).origin !== location.origin || link.href.includes("/leagues/")) continue;
    if (link.nextElementSibling?.dataset.tint) link.nextElementSibling.remove();
    link.sheet.disabled = false;
    if (look === "green") continue;
    const style = document.createElement("style");
    style.dataset.tint = look;
    style.textContent = [...link.sheet.cssRules].map((r) => rule(r, HUES[look])).join("\n");
    link.after(style);
    link.sheet.disabled = true;
  }
}
