/* The News page: the league newsletter, with articles, stories, photos and rumors (trade rumors too).
   Everyone can read it. The News editor (an account the commissioner made an Editor, with the Editor switch on
   in Account) and the commissioner (Admin switch on) can write, change and take down posts, and paste pictures
   into them. The database rules in database/news.sql decide who may write; this page only shows the tools. */
(function () {
  "use strict";

  const KINDS = [["article", "Article"], ["story", "Story"], ["photo", "Photo"], ["trade", "Trade Rumor"], ["rumor", "Rumor"]];
  const kindName = (kind) => (KINDS.find(([k]) => k === kind) || [kind, "News"])[1];
  const RUMORS = ["trade", "rumor"];
  const MOST_PICTURES = 6;
  const REFRESH = 2 * 60 * 1000;

  let ctx; // { esc, redraw() }
  let posts = null; // the front page list, newest first with the top story first
  let failed = "";
  let loading = false;
  let loadedAt = 0;
  const full = new Map(); // a post's full pictures, once fetched (null while on the way)
  let draft = null; // the post being written: { id, kind, title, body, pictures: [{ full, thumb }], pinned }
  let busy = false;
  let said = ""; // a message under the writing form
  let sure = 0; // the post the editor pressed "Take down" on once

  const online = () => Boolean(window.ACCOUNT?.on);
  const canEdit = () => Boolean(window.ACCOUNT?.isEditor?.());
  const esc = (text) => ctx.esc(String(text ?? ""));
  const route = () => location.hash.slice(1).split("/"); // ["news"], ["news", "12"], ["news", "write"], ["news", "edit", "12"]

  /* ---------- reading ---------- */

  async function load() {
    if (!online() || loading) return;
    loading = true;
    try {
      posts = (await window.ACCOUNT.rpc("news_list", {})) || [];
      failed = "";
    } catch (error) {
      failed = error.message;
    }
    loading = false;
    loadedAt = Date.now();
    ctx.redraw();
  }

  async function loadPictures(id) {
    if (full.has(id)) return;
    full.set(id, null);
    try {
      full.set(id, (await window.ACCOUNT.rpc("news_pictures", { p_id: id })) || []);
    } catch {
      full.delete(id);
    }
    ctx.redraw();
  }

  const when = (at) => new Date(at).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
  // A story's words: a blank line starts a new paragraph.
  const paragraphs = (body) => String(body || "").trim().split(/\n\s*\n/).filter(Boolean)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const excerpt = (body, most) => {
    const text = String(body || "").replace(/\s+/g, " ").trim();
    return text.length > most ? `${text.slice(0, most).replace(/\s+\S*$/, "")}…` : text;
  };
  const tag = (kind) => `<span class="newstag ${RUMORS.includes(kind) ? "hot" : ""}">${esc(kindName(kind))}</span>`;

  /* ---------- the front page ---------- */

  function masthead() {
    const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    return `<header class="newstop"><p class="newskick"><img src="art/laurel.svg" alt="">MPFFL</p><h1>News</h1>` +
      `<p class="newssub">Stories, photos and rumors from around the league</p><p class="newsdate">${esc(today)}</p></header>`;
  }

  function lead(post) {
    const picture = post.thumbs?.[0];
    return `<a class="newslead nohelm" href="#news/${post.id}">` +
      (picture ? `<img src="${esc(picture)}" alt="">` : "") +
      `<div class="newsleadtext">${tag(post.kind)}${post.pinned ? '<span class="newstag lead">Top Story</span>' : ""}` +
      `<h2>${esc(post.title)}</h2><p>${esc(excerpt(post.body, 320))}</p><time>${esc(when(post.at))}</time></div></a>`;
  }

  function story(post) {
    const picture = post.thumbs?.[0];
    return `<a class="newscard nohelm" href="#news/${post.id}">` +
      (picture ? `<img src="${esc(picture)}" alt="" loading="lazy">` : "") +
      `<div>${tag(post.kind)}<h3>${esc(post.title)}</h3><p>${esc(excerpt(post.body, 150))}</p><time>${esc(when(post.at))}</time></div></a>`;
  }

  function rumor(post) {
    return `<a class="newsrumor nohelm" href="#news/${post.id}">${tag(post.kind)}<h3>${esc(post.title)}</h3>` +
      `<p>${esc(excerpt(post.body, 140))}</p><time>${esc(when(post.at))}</time></a>`;
  }

  function front() {
    const tools = canEdit() ? '<div class="newstools"><a class="button primary" href="#news/write">Write a post</a>' +
      '<span>Paste pictures straight into a post.</span></div>' : "";
    if (!posts) return masthead() + tools + `<section class="card"><p>${failed ? `The News could not load. ${esc(failed)}` : "Loading the News…"}</p></section>`;
    const news = posts.filter((p) => !RUMORS.includes(p.kind));
    const rumors = posts.filter((p) => RUMORS.includes(p.kind));
    if (!posts.length) {
      return masthead() + tools + `<section class="card newsempty"><h2>No news yet</h2><p>${canEdit()
        ? "Write the first story with the button above." : "Stories, photos and rumors from around the league show up here."}</p></section>`;
    }
    const [top, ...rest] = news;
    return masthead() + tools + '<div class="newsgrid"><div class="newsmain">' +
      (top ? lead(top) : "") + (rest.length ? `<h2 class="newshead">Latest</h2><div class="newscards">${rest.map(story).join("")}</div>` : "") +
      (!top ? '<section class="card"><p>No stories yet.</p></section>' : "") + "</div>" +
      `<aside class="newsside"><h2 class="newshead">Rumor Mill</h2>${rumors.length ? rumors.map(rumor).join("") : '<p class="note">No rumors yet.</p>'}</aside></div>`;
  }

  /* ---------- one post ---------- */

  function article(id) {
    const post = posts?.find((p) => p.id === id);
    if (!posts) return masthead() + '<section class="card"><p>Loading the News…</p></section>';
    if (!post) return masthead() + '<section class="card"><p>That post is not here any more. <a href="#news">Back to the News</a></p></section>';
    if (post.pictures) loadPictures(id);
    const pictures = full.get(id) || post.thumbs || [];
    const tools = canEdit() ? `<div class="newstools"><a class="button" href="#news/edit/${id}">Edit</a>` +
      `<button type="button" data-news="drop" data-id="${id}" class="${sure === id ? "danger" : ""}">${sure === id ? "Tap again to take it down" : "Take down"}</button></div>` : "";
    return `<article class="newspost nohelm"><a class="newsback" href="#news">‹ All the News</a>${tools}` +
      `<header>${tag(post.kind)}${post.pinned ? '<span class="newstag lead">Top Story</span>' : ""}<h1>${esc(post.title)}</h1>` +
      `<time>${esc(when(post.at))}</time></header>` +
      (pictures.length ? `<div class="newspics${pictures.length > 1 ? " many" : ""}">${pictures.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</div>` : "") +
      `<div class="newsbody">${paragraphs(post.body)}</div></article>`;
  }

  /* ---------- writing ---------- */

  function startDraft(id) {
    const post = id ? posts?.find((p) => p.id === id) : null;
    if (id && !post) return;
    const pictures = post ? (full.get(id) || []).map((src, i) => ({ full: src, thumb: post.thumbs[i] || src })) : [];
    draft = { id: id || null, kind: post?.kind || "article", title: post?.title || "", body: post?.body || "", pictures, pinned: Boolean(post?.pinned) };
    said = "";
  }

  function form(id) {
    if (!canEdit()) return masthead() + '<section class="card"><p>Only the News editor can write posts. <a href="#news">Back to the News</a></p></section>';
    if (id) {
      const post = posts?.find((p) => p.id === id);
      if (!post) return masthead() + '<section class="card"><p>Loading the post…</p></section>';
      if (post.pictures && !full.get(id)) { loadPictures(id); return masthead() + '<section class="card"><p>Loading the post’s pictures…</p></section>'; }
    }
    if (!draft || draft.id !== (id || null)) startDraft(id);
    const kinds = KINDS.map(([k, name]) => `<option value="${k}"${draft.kind === k ? " selected" : ""}>${name}</option>`).join("");
    const pictures = draft.pictures.map((p, i) => `<figure><img src="${esc(p.thumb)}" alt="">` +
      `<button type="button" data-news="unpicture" data-i="${i}" aria-label="Remove picture ${i + 1}">×</button></figure>`).join("");
    const room = draft.pictures.length < MOST_PICTURES;
    const message = said ? `<p class="notice${said.startsWith("Posted") ? "" : " bad"}" role="status">${esc(said)}</p>` : "";
    return `<a class="newsback" href="${id ? `#news/${id}` : "#news"}">‹ Back</a>` +
      `<form id="news-form" class="card newsform nohelm"><h2>${id ? "Edit the post" : "Write a post"}</h2>${message}` +
      `<label class="field">What kind<select id="news-kind" data-news-field="kind">${kinds}</select></label>` +
      `<label class="field">Headline<input id="news-title" data-news-field="title" maxlength="200" value="${esc(draft.title)}" placeholder="Big trade shakes up the Crimson"></label>` +
      `<label class="field">Story<textarea id="news-body" data-news-field="body" rows="12" maxlength="20000" placeholder="Leave a blank line between paragraphs.">${esc(draft.body)}</textarea></label>` +
      `<div class="newsdrop${room ? "" : " full"}" id="news-drop">${room
        ? 'Paste a picture here (<kbd>⌘</kbd> <kbd>V</kbd>), drag one in, or <label class="linkish">choose pictures<input type="file" id="news-files" accept="image/*" multiple hidden></label>'
        : `That is the most pictures one post can have (${MOST_PICTURES}).`}</div>` +
      (pictures ? `<div class="newsthumbs">${pictures}</div>` : "") +
      `<label class="newspin"><input type="checkbox" id="news-pinned" data-news-field="pinned"${draft.pinned ? " checked" : ""}> Top story: keep it at the top of the News</label>` +
      `<div class="newsactions"><button type="submit" class="primary"${busy ? " disabled" : ""}>${busy ? "Saving…" : id ? "Save changes" : "Post it"}</button>` +
      `<a href="${id ? `#news/${id}` : "#news"}">Cancel</a></div></form>`;
  }

  // Makes a picture small enough to save: a JPEG no wider or taller than "most" and no bigger than "limit".
  async function shrink(file, most, quality, limit) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((done, fail) => {
        const i = new Image();
        i.onload = () => done(i);
        i.onerror = () => fail(new Error("That picture could not be read."));
        i.src = url;
      });
      let size = most;
      let q = quality;
      for (let tries = 0; tries < 8; tries++) {
        const scale = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const pen = canvas.getContext("2d");
        pen.fillStyle = "#fff"; // see-through parts of a PNG become white, not black
        pen.fillRect(0, 0, canvas.width, canvas.height);
        pen.drawImage(img, 0, 0, canvas.width, canvas.height);
        const out = canvas.toDataURL("image/jpeg", q);
        if (out.length <= limit) return out;
        size *= 0.8;
        q = Math.max(0.5, q - 0.06);
      }
      throw new Error("That picture is too big.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function addPictures(files) {
    if (!draft || !canEdit()) return;
    const images = [...files].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    said = "";
    for (const file of images) {
      if (draft.pictures.length >= MOST_PICTURES) { said = `A post can have ${MOST_PICTURES} pictures at most.`; break; }
      try {
        draft.pictures.push({ full: await shrink(file, 1600, 0.85, 880000), thumb: await shrink(file, 640, 0.78, 110000) });
      } catch (error) {
        said = error.message;
      }
    }
    ctx.redraw(true);
  }

  async function save() {
    if (!draft || busy) return;
    if (!draft.title.trim()) { said = "Give the post a headline."; ctx.redraw(true); return; }
    busy = true;
    said = "";
    ctx.redraw(true);
    try {
      const id = await window.ACCOUNT.rpc("news_save", {
        p_id: draft.id, p_kind: draft.kind, p_title: draft.title.trim(), p_body: draft.body,
        p_images: draft.pictures.map((p) => p.full), p_thumbs: draft.pictures.map((p) => p.thumb), p_pinned: draft.pinned,
      });
      full.set(Number(id), draft.pictures.map((p) => p.full));
      draft = null;
      busy = false;
      await load();
      location.hash = `#news/${Number(id)}`;
    } catch (error) {
      busy = false;
      said = `Not saved. ${error.message}`;
      ctx.redraw(true);
    }
  }

  async function drop(id) {
    if (sure !== id) { sure = id; ctx.redraw(true); return; }
    sure = 0;
    try {
      await window.ACCOUNT.rpc("news_delete", { p_id: id });
      full.delete(id);
      location.hash = "#news";
      await load();
    } catch (error) {
      window.alert(`Not taken down. ${error.message}`);
    }
  }

  /* ---------- the page ---------- */

  function render() {
    if (!online()) return `${masthead()}<section class="card"><p>The News is on the online site.</p></section>`;
    if (Date.now() - loadedAt > REFRESH) load();
    const [, part, more] = route();
    let body;
    if (part === "write") body = form(0);
    else if (part === "edit" && Number(more)) body = form(Number(more));
    else if (Number(part)) body = article(Number(part));
    else body = front();
    return `<div class="news">${body}</div>`;
  }

  function attach(context) {
    ctx = context;
    const writing = () => /^#news\/(write|edit\/)/.test(location.hash) && draft && canEdit();
    document.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-news]");
      if (!button) return;
      if (button.dataset.news === "drop") drop(Number(button.dataset.id));
      else if (button.dataset.news === "unpicture" && draft) {
        draft.pictures.splice(Number(button.dataset.i), 1);
        ctx.redraw(true);
      }
    });
    document.addEventListener("input", (event) => {
      const field = event.target.dataset?.newsField;
      if (!field || !draft) return;
      draft[field] = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    });
    document.addEventListener("change", (event) => {
      const field = event.target.dataset?.newsField;
      if (field && draft) draft[field] = event.target.type === "checkbox" ? event.target.checked : event.target.value;
      if (event.target.id === "news-files") addPictures(event.target.files);
    });
    document.addEventListener("submit", (event) => {
      if (event.target.id !== "news-form") return;
      event.preventDefault();
      save();
    });
    // Pasting a picture anywhere on the writing page adds it. Pasting words still goes into the box as usual.
    document.addEventListener("paste", (event) => {
      if (!writing()) return;
      const files = [...(event.clipboardData?.items || [])].filter((i) => i.kind === "file" && i.type.startsWith("image/"))
        .map((i) => i.getAsFile()).filter(Boolean);
      if (!files.length) return;
      event.preventDefault();
      addPictures(files);
    });
    document.addEventListener("dragover", (event) => {
      if (writing() && event.target.closest?.("#news-drop")) { event.preventDefault(); event.target.closest("#news-drop").classList.add("over"); }
    });
    document.addEventListener("dragleave", (event) => event.target.closest?.("#news-drop")?.classList.remove("over"));
    document.addEventListener("drop", (event) => {
      if (!writing() || !event.target.closest?.("#news-drop")) return;
      event.preventDefault();
      addPictures(event.dataTransfer.files);
    });
    window.addEventListener("hashchange", () => {
      sure = 0;
      if (!/^#news\/(write|edit\/)/.test(location.hash)) { draft = null; said = ""; }
      if (location.hash.startsWith("#news") && Date.now() - loadedAt > 30 * 1000) load();
    });
    setInterval(() => {
      if (document.visibilityState === "visible" && location.hash.startsWith("#news") && !draft) load();
    }, REFRESH);
  }

  window.NEWS = { attach, render };
})();
