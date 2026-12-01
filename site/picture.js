/* Team photos that owners put up themselves (database/pictures.sql). An owner's photo becomes their team's photo
   everywhere on the website and the circle beside "Account". It is cut square and made small on the owner's
   device before it is sent. Nothing here runs on the local "Start MPFFL" site. */
(function () {
  "use strict";

  const CACHE = "mpffl.pictures"; // the photos last read, so that they show straight away
  const BOX = 240; // the size, on the page's drawing surface, of the square being cropped
  const SIZE = 192; // the size of the photo that is saved
  const LIMIT = 100000; // the longest photo the database takes
  const REFRESH = 5 * 60 * 1000;

  let ctx; // { esc, teams(), team(id), pictured(), redraw() }
  let saved = {}; // { team: { at, picture } }
  let missing = false; // the database step has not been run
  let draft = null; // the photo being cropped: { team, image, zoom, x, y }
  let chosen = ""; // the team the commissioner is changing
  let said = null; // the result of the last action: { text, bad }
  let busy = false;
  let checked = 0;
  let input; // the file chooser, kept outside the page so that redrawing the page does not lose it

  try { saved = JSON.parse(localStorage.getItem(CACHE)) || {}; } catch { saved = {}; }
  const online = () => Boolean(window.ACCOUNT?.on);
  // The photo a team's owners have put up, or "" for the website's own.
  const get = (team) => (online() && /^data:image\/jpeg;base64,/.test(saved[team]?.picture || "") ? saved[team].picture : "");

  async function load() {
    if (!ctx || !online()) return;
    checked = Date.now();
    let found;
    try {
      const known = Object.fromEntries(Object.entries(saved).map(([team, p]) => [team, String(p.at)]));
      found = (await window.ACCOUNT.rpc("picture_view", { p_known: known })).teams;
      missing = false;
    } catch (error) {
      const now = /could not find the function|does not exist/i.test(error.message);
      if (now !== missing) { missing = now; ctx.redraw(); }
      return; // the photos already here stay
    }
    const next = Object.fromEntries(Object.entries(found)
      .map(([team, p]) => [team, { at: p.at, picture: p.picture || saved[team]?.picture }]));
    if (JSON.stringify(next) === JSON.stringify(saved)) return;
    saved = next;
    try { localStorage.setItem(CACHE, JSON.stringify(saved)); } catch { /* they are read again next time */ }
    ctx.pictured();
  }

  /* ---------- cropping ---------- */

  const scale = () => Math.max(BOX / draft.image.naturalWidth, BOX / draft.image.naturalHeight) * draft.zoom;
  // The photo always covers the whole square.
  function hold() {
    const s = scale();
    draft.x = Math.min(0, Math.max(BOX - draft.image.naturalWidth * s, draft.x));
    draft.y = Math.min(0, Math.max(BOX - draft.image.naturalHeight * s, draft.y));
  }

  function paint(canvas = document.getElementById("picture-crop")) {
    if (!canvas || !draft) return;
    const pen = canvas.getContext("2d");
    const by = canvas.width / BOX;
    const s = scale();
    pen.fillStyle = "#fff"; // behind a see-through picture
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = "high";
    pen.drawImage(draft.image, draft.x * by, draft.y * by, draft.image.naturalWidth * s * by, draft.image.naturalHeight * s * by);
  }

  // Zooming keeps whatever is in the middle of the square in the middle.
  function zoomTo(zoom) {
    const before = scale();
    const middle = [(BOX / 2 - draft.x) / before, (BOX / 2 - draft.y) / before];
    draft.zoom = zoom;
    const after = scale();
    [draft.x, draft.y] = [BOX / 2 - middle[0] * after, BOX / 2 - middle[1] * after];
    hold();
    paint();
  }

  function move(dx, dy) {
    draft.x += dx;
    draft.y += dy;
    hold();
    paint();
  }

  function open(file, team) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    const failed = () => {
      said = { text: "That picture could not be opened. Try a JPG or PNG photo.", bad: true };
      ctx.redraw();
    };
    image.onload = () => {
      URL.revokeObjectURL(url);
      if (!image.naturalWidth || !image.naturalHeight) { failed(); return; }
      draft = { team, image, zoom: 1, x: 0, y: 0 };
      const s = scale();
      // Centred, and a little toward the top of a tall photo, where faces usually are.
      draft.x = (BOX - image.naturalWidth * s) / 2;
      draft.y = (BOX - image.naturalHeight * s) * 0.3;
      hold();
      said = null;
      ctx.redraw();
      document.getElementById("picture-crop")?.focus({ preventScroll: true });
    };
    image.onerror = () => { URL.revokeObjectURL(url); failed(); };
    image.src = url;
  }

  /* ---------- saving ---------- */

  function cut() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    paint(canvas);
    for (const quality of [0.86, 0.7, 0.5]) {
      const picture = canvas.toDataURL("image/jpeg", quality);
      if (picture.length <= LIMIT) return picture;
    }
    return "";
  }

  async function send(team, picture, done) {
    if (busy) return;
    busy = true;
    said = null;
    ctx.redraw();
    try {
      await window.ACCOUNT.rpc("picture_save", { p_team: team, p_picture: picture });
      draft = null;
      said = { text: done };
      await load();
    } catch (error) {
      said = { text: `Not saved. ${error.message}`, bad: true };
    }
    busy = false;
    ctx.redraw();
  }

  /* ---------- the card on the Account page ---------- */

  // The team whose photo can be changed here: your own, or with the Admin switch on, any team.
  const target = () => (window.ACCOUNT.isAdmin() && chosen) || window.ACCOUNT.team();

  function card() {
    if (!ctx || !online() || !window.ACCOUNT.signedIn()) return "";
    const wrap = (inside) => `<section class="card account teamphoto"><h2>Team photo</h2>${inside}</section>`;
    if (missing) {
      return wrap(`<p class="note">Team photos are not set up yet.${window.ACCOUNT.isAdmin() ? " Run the team photo database step (database/pictures.sql)." : ""}</p>`);
    }
    const id = draft?.team || target();
    const menu = window.ACCOUNT.isAdmin() && !draft
      ? `<label class="field">Team<select class="yearpick" id="picture-team"><option value="" disabled${id ? "" : " selected"}>Pick a team</option>` +
        `${ctx.teams().sort((a, b) => a.name.localeCompare(b.name)).map((t) => `<option value="${t.id}"${t.id === id ? " selected" : ""}>${ctx.esc(t.name)}</option>`).join("")}</select></label>` : "";
    const message = said ? `<p class="notice${said.bad ? " bad" : ""}" role="status">${ctx.esc(said.text)}</p>` : "";
    if (!id) return wrap(`${message}${menu}${menu ? "" : '<p class="note">Once the commissioner gives your account a team, you can add its photo here.</p>'}`);
    const team = ctx.team(id);
    const button = (act, label, primary) => `<button type="button" class="${primary ? "primary" : ""}" data-picture="${act}"${busy ? " disabled" : ""}>${label}</button>`;
    if (draft) {
      setTimeout(paint, 0); // once the drawing surface is on the page
      return wrap(`${message}<p>New photo for <b>${ctx.esc(team.name)}</b>. Drag it to move it, and use the slider to zoom.</p>` +
        `<canvas id="picture-crop" width="${BOX * 2}" height="${BOX * 2}" tabindex="0" aria-label="The new photo. Drag it, or use the arrow keys, to move it."></canvas>` +
        `<label class="zoom">Zoom<input type="range" id="picture-zoom" min="1" max="4" step="0.01" value="${draft.zoom}"></label>` +
        `<div class="picturebuttons">${button("save", busy ? "Saving…" : "Use this photo", true)}${button("cancel", "Cancel")}</div>`);
    }
    const now = team.photo ? `<img src="${ctx.esc(team.photo)}" alt="${ctx.esc(team.name)}">` : `<span aria-hidden="true">${ctx.esc(team.name[0])}</span>`;
    return wrap(`${message}${menu}<div class="picturenow">${now}</div>` +
      `<div class="picturebuttons">${button("choose", "Choose a photo", true)}${get(id) ? button("remove", "Go back to the old photo") : ""}</div>` +
      `<p class="note">This is ${ctx.esc(team.name)}’s photo all over the website, and the team’s circle in the left bar. Anyone who opens the website can see it. Any owner of the team can change it.</p>`);
  }

  function press(act) {
    if (act === "choose") {
      input.dataset.team = target();
      input.click();
    } else if (act === "cancel") {
      draft = null;
      said = null;
      ctx.redraw();
    } else if (act === "save") {
      const picture = cut();
      if (!picture) { said = { text: "That photo could not be made small enough.", bad: true }; ctx.redraw(); return; }
      send(draft.team, picture, "Saved. Your new team photo is up.");
    } else if (act === "remove") send(target(), "", "The old photo is back.");
  }

  function attach(helpers) {
    ctx = helpers;
    if (!online()) return;
    input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true, id: "picture-file" });
    document.body.append(input);
    input.addEventListener("change", () => {
      const [file] = input.files;
      if (file) open(file, input.dataset.team);
      input.value = ""; // so that the same photo can be chosen again
    });
    document.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-picture]");
      if (button) press(button.dataset.picture);
    });
    document.addEventListener("change", (event) => {
      if (event.target.id !== "picture-team") return;
      chosen = event.target.value;
      said = null;
      ctx.redraw();
      document.getElementById("picture-team")?.focus({ preventScroll: true });
    });
    document.addEventListener("input", (event) => {
      if (draft && event.target.id === "picture-zoom") zoomTo(Number(event.target.value));
    });
    let from = null; // where a drag was last seen
    document.addEventListener("pointerdown", (event) => {
      if (!draft || event.target.id !== "picture-crop") return;
      from = [event.clientX, event.clientY];
      event.preventDefault();
    });
    document.addEventListener("pointermove", (event) => {
      const canvas = document.getElementById("picture-crop");
      if (!draft || !from || !canvas) return;
      const by = BOX / canvas.getBoundingClientRect().width;
      move((event.clientX - from[0]) * by, (event.clientY - from[1]) * by);
      from = [event.clientX, event.clientY];
    });
    for (const type of ["pointerup", "pointercancel"]) document.addEventListener(type, () => { from = null; });
    document.addEventListener("keydown", (event) => {
      if (!draft || event.target.id !== "picture-crop") return;
      const step = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] }[event.key];
      if (!step) return;
      event.preventDefault();
      move(...step);
    });
    // A half-chosen photo or message belongs to the visit it was made on.
    window.addEventListener("hashchange", () => {
      draft = null;
      said = null;
      if (location.hash.startsWith("#account")) load();
    });
    setInterval(() => { if (document.visibilityState === "visible") load(); }, REFRESH);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - checked > 60 * 1000) load();
    });
  }

  // Signing out puts away anything half done.
  function leave() {
    draft = null;
    said = null;
    chosen = "";
  }

  window.PICTURE = { attach, load, get, card, leave };
})();
