/* The player box on the Add Past Awards form: players pop up while a name is typed, each with their face. The list
   (all-players.js, retired players too) is only fetched once somebody uses the box. */
const plain = (v) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.'’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MOST = 8;
let players = null; // [name, position, NFL team, number, plain name]
const load = () => (players ||= import("./all-players.js").then((m) => m.default.map((p) => [...p, plain(p[0])])).catch((e) => { players = null; throw e; }));

export function find(list, typed) {
  const words = plain(typed).split(" ").filter(Boolean);
  if (!words.length) return [];
  const hits = list.filter((p) => { const parts = p[4].split(" "); return words.every((w) => parts.some((x) => x.startsWith(w))); });
  const whole = words.join(" ");
  return [...hits.filter((p) => p[4].startsWith(whole)), ...hits.filter((p) => !p[4].startsWith(whole))].slice(0, MOST);
}
// The number of the player typed in full, "" if there isn't exactly one by that name.
export async function numberFor(name) {
  const same = (await load().catch(() => [])).filter((p) => p[4] === plain(name));
  return same.length === 1 ? same[0][3] : "";
}
const face = ([name, , , number]) => `<span class="pface" aria-hidden="true">${esc(name.split(" ").slice(0, 2).map((w) => w[0]).join(""))}` +
  `<img src="https://sleepercdn.com/content/nfl/players/thumb/${esc(number)}.jpg" alt="" referrerpolicy="no-referrer" onerror="this.remove()"></span>`;

// box: the text field, whose data-pid is the chosen player's number. The list goes in the .popup beside it.
export function attach(box) {
  if (box.dataset.ready) return;
  box.dataset.ready = "yes";
  const list = document.getElementById(box.getAttribute("aria-controls"));
  let shown = [], at = -1;
  const close = () => { list.hidden = true; list.innerHTML = ""; shown = []; at = -1; box.setAttribute("aria-expanded", "false"); box.removeAttribute("aria-activedescendant"); };
  const mark = (i) => {
    at = i;
    [...list.children].forEach((li, n) => li.setAttribute("aria-selected", String(n === i)));
    if (i >= 0) { box.setAttribute("aria-activedescendant", `pick-${i}`); list.children[i].scrollIntoView({ block: "nearest" }); } else box.removeAttribute("aria-activedescendant");
  };
  const choose = (p) => { box.value = p[0]; box.dataset.pid = p[3]; close(); };
  async function look() {
    const typed = box.value;
    if (!typed.trim()) return close();
    let all;
    try { all = await load(); } catch { return close(); } // the name can still be typed out
    if (box.value !== typed || document.activeElement !== box) return;
    shown = find(all, typed);
    list.innerHTML = shown.map((p, i) => `<li role="option" id="pick-${i}" aria-selected="false">${face(p)}<b>${esc(p[0])}</b><small>${esc([p[1], p[2]].filter(Boolean).join(" · "))}</small></li>`).join("") ||
      '<li class="none">No player by that name. You can still type it out.</li>';
    list.hidden = false;
    box.setAttribute("aria-expanded", "true");
    mark(-1);
  }
  box.addEventListener("input", () => { box.dataset.pid = ""; look(); });
  box.addEventListener("focus", () => { load().catch(() => {}); if (!box.dataset.pid) look(); });
  box.addEventListener("blur", close);
  box.addEventListener("keydown", (event) => {
    if (list.hidden || !shown.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); mark((at + (event.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + shown.length) % shown.length); }
    else if (event.key === "Enter") { event.preventDefault(); choose(shown[Math.max(at, 0)]); }
    else if (event.key === "Escape") close();
  });
  list.addEventListener("mousedown", (event) => { // before the box loses its focus
    event.preventDefault();
    const li = event.target.closest("[role=option]");
    if (li) choose(shown[[...list.children].indexOf(li)]);
  });
}
