/* The News page: the league newsletter, with articles, stories, photos and rumors (trade rumors too).
   Everyone can read it. The News editor (an account the commissioner made an Editor, with the Editor switch on
   in Account) and the commissioner (Admin switch on) can write, change and take down posts, and paste pictures
   into them. The database rules in database/news.sql decide who may write; this page only shows the tools. */
(function () {
  "use strict";

  // The kinds of post the editor can pick. ("article" is an older name for a story.)
  const KINDS = [["story", "Story"], ["photo", "Photo"], ["trade", "Trade Rumor"], ["rumor", "Rumor"], ["injury", "Injury"], ["league", "League Update"]];
  const kindName = (kind) => (kind === "article" ? "Story" : kind === "league" ? "League" : (KINDS.find(([k]) => k === kind) || [kind, "News"])[1]);
  // A post can sit under two kinds. The second one is saved as a short marker at the start of the words, which is
  // taken off again as the News loads, so the database needs no change.
  const ALSO = /^\{\{also:([a-z]+)\}\}\n?/;
  const kindsOf = (post) => [post.kind === "article" ? "story" : post.kind, post.also].filter(Boolean);
  const KIND_ICONS = {
    story: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/>',
    photo: '<rect x="3.500" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10.500" r="1.600"/><path d="m4 17 5-4.500 3.500 3 3-2.500 4.500 4"/>',
    trade: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>',
    rumor: '<path d="M4.500 11.500a7.500 6.500 0 1 1 3.800 5.700L4.500 19l1.300-3.600a6.300 6.300 0 0 1-1.300-3.900z"/>',
    injury: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    league: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.500 20h7M10 17h4v3h-4z"/>',
  };
  // The tabs above the stories, and which kinds each one shows.
  const FILTERS = [["all", "All News", null], ["stories", "Stories", ["story", "article"]], ["rumors", "Rumors", ["rumor"]],
    ["trades", "Trades", ["trade"]], ["photos", "Photos", ["photo"]], ["league", "League Updates", ["league", "injury"]], ["history", "History", null]];
  // The front of the News shows the newest posts from the past week. A post goes to History once it is a week old, or
  // once newer posts push it out of the front. A Top Story stays at the front until it is no longer marked Top Story.
  const FRONT = 9;
  const WEEK = 7 * 24 * 60 * 60 * 1000;
  const PAGE = 24; // History shows this many at a time
  let historyShown = PAGE;
  const thumbs = new Map(); // History pictures, fetched as they are shown (null while on the way)
  // Short items for the League Buzz box.
  const BUZZ = ["trade", "rumor", "injury", "league"];
  const ICONS = {
    trade: '<path d="M4 8h14l-3.500-3.500M20 16H6l3.500 3.500"/>',
    injury: '<rect x="4" y="5" width="16" height="15" rx="2.500"/><path d="M12 9.500v6M9 12.500h6M9 5V3.500h6V5"/>',
    rumor: '<path d="M4.500 11.500a7.500 6.500 0 1 1 3.800 5.700L4.500 19l1.300-3.600a6.300 6.300 0 0 1-1.300-3.900z"/>',
    league: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8.500 20h7M10 17h4v3h-4z"/>',
  };
  let filter = "all";
  let search = "";
  const MOST_PICTURES = 6;
  const REFRESH = 2 * 60 * 1000;

  let ctx; // { esc, redraw() }
  let posts = null; // the front page list, newest first with the top story first
  let failed = "";
  let loading = false;
  let loadedAt = 0;
  const full = new Map(); // a post's full pictures, once fetched (null while on the way)
  const DRAFT_KEY = window.GUEST ? `league-site.${window.GUEST.id}.news-draft` : "mpffl-news-draft";
  let draft = null; // the post being written: { id, kind, also, title, body, pictures: [{ full, thumb }], pinned }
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
      posts = ((await window.ACCOUNT.rpc("news_list", {})) || []).map((p) => {
        const m = ALSO.exec(p.body || "");
        return m ? { ...p, also: m[1], body: p.body.slice(m[0].length) } : p;
      });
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
  // A story's words: a blank line starts a new paragraph. The editor's buttons add a few marks: **bold**, *italic*,
  // __underline__, [words](https://link), "- " lists, "1. " lists and "> " quotes.
  const inline = (text) => esc(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/__(.+?)__/g, "<u>$1</u>").replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const paragraphs = (body) => String(body || "").trim().split(/\n\s*\n/).filter(Boolean).map((block) => {
    const lines = block.split("\n");
    if (lines.every((l) => /^- /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`;
    if (lines.every((l) => /^\d+\. /.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>`;
    if (lines.every((l) => /^> ?/.test(l))) return `<blockquote>${lines.map((l) => inline(l.replace(/^> ?/, ""))).join("<br>")}</blockquote>`;
    return `<p>${lines.map(inline).join("<br>")}</p>`;
  }).join("");
  // The words without the marks, for the short previews.
  const plain = (body) => String(body || "").replace(/\*\*|__/g, "").replace(/\[([^\]]+)\]\(https?:\/\/[^\s)]+\)/g, "$1").replace(/^(- |> ?|\d+\. )/gm, "").replace(/\*(.+?)\*/g, "$1");
  const excerpt = (body, most) => {
    const text = plain(body).replace(/\s+/g, " ").trim();
    return text.length > most ? `${text.slice(0, most).replace(/\s+\S*$/, "")}…` : text;
  };
  const tag = (kind, extra = "") => `<span class="newstag k-${esc(kind)}${extra}">${esc(kindName(kind))}</span>`;
  const tags = (post) => kindsOf(post).map((k) => tag(k)).join("");
  // "45m ago", "2h ago", "3d ago", then the date.
  function ago(at) {
    const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`;
    if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 1440)}d ago`;
    return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  const byline = (post) => `<p class="newsby">By MPFFL News <span>|</span> ${esc(ago(post.at))}</p>`;

  /* ---------- the front page ---------- */

  function masthead() {
    const today = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    return `<header class="newstop"><p class="newskick"><img src="art/laurel.svg" alt="">MPFFL</p><h1>News</h1>` +
      `<p class="newssub">Stories, photos and rumors from around the league</p><p class="newsdate">${esc(today)}</p></header>`;
  }

  function bar() {
    const tabs = FILTERS.map(([key, name]) => `<button type="button" data-news="filter" data-filter="${key}" aria-pressed="${filter === key}">${name}</button>`).join("");
    return `<div class="newsbar"><nav class="newstabs" aria-label="News sections">${tabs}</nav>` +
      `<label class="newssearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/></svg>` +
      `<input id="news-search" type="search" placeholder="Search news..." aria-label="Search news" value="${esc(search)}"></label></div>`;
  }

  // The big story at the top, with its picture behind the headline.
  function featured(post) {
    if (post.pictures) loadPictures(post.id);
    const picture = full.get(post.id)?.[0] || post.thumbs?.[0];
    return `<a class="newsfeature nohelm${picture ? "" : " plain"}" href="#news/${post.id}">` +
      (picture ? `<img src="${esc(picture)}" alt="">` : "") +
      `<div class="newsfeaturetext"><span class="newstag k-featured">Featured</span><h2>${esc(post.title)}</h2>` +
      `<p>${esc(excerpt(post.body, 200))}</p>${byline(post)}</div></a>`;
  }

  function card(post) {
    const picture = post.thumbs?.[0] || thumbs.get(post.id);
    return `<a class="newscard nohelm" href="#news/${post.id}"><div class="newscardpic${picture ? "" : " plain"}">` +
      (picture ? `<img src="${esc(picture)}" alt="" loading="lazy">` : "") + `${tags(post)}</div>` +
      `<div class="newscardtext"><h3>${esc(post.title)}</h3><p>${esc(excerpt(post.body, 130))}</p>${byline(post)}</div></a>`;
  }

  // The posts at the front of the News, and the ones in History.
  function split() {
    const fresh = (posts || []).filter((p) => p.pinned || Date.now() - p.at < WEEK).slice(0, FRONT);
    const ids = new Set(fresh.map((p) => p.id));
    return { front: fresh, past: (posts || []).filter((p) => !ids.has(p.id)).sort((a, b) => b.at - a.at) };
  }

  // Older posts come without their pictures, so History asks for the small ones it is about to show.
  async function loadThumbs(list) {
    const want = list.filter((p) => p.pictures && !p.thumbs?.length && !thumbs.has(p.id)).map((p) => p.id);
    if (!want.length) return;
    want.forEach((id) => thumbs.set(id, null));
    try {
      const found = (await window.ACCOUNT.rpc("news_thumbs", { p_ids: want })) || {};
      want.forEach((id) => thumbs.set(id, found[id] || ""));
    } catch {
      want.forEach((id) => thumbs.set(id, ""));
    }
    ctx.redraw(true);
  }

  function buzz() {
    const items = split().front.filter((p) => kindsOf(p).some((k) => BUZZ.includes(k))).sort((a, b) => b.at - a.at).slice(0, 5);
    const rows = items.map((p) => `<a class="buzzrow nohelm" href="#news/${p.id}"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kindsOf(p).find((k) => BUZZ.includes(k))]}</svg>` +
      `<div>${tags(p)}<p>${esc(p.title)}</p></div><time>${esc(ago(p.at))}</time></a>`).join("");
    return `<aside class="newsbuzz"><h2><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2.500 5 13.500h6l-1 8 8-11h-6z"/></svg>League Buzz</h2>` +
      (rows || '<p class="newsnone">Trade rumors, rumors, injuries and league updates show up here.</p>') + "</aside>";
  }

  function front() {
    const tools = canEdit() ? '<div class="newstools"><a class="button primary" href="#news/write">Write a post</a>' +
      '<span>Paste pictures straight into a post.</span></div>' : "";
    if (!posts) return masthead() + tools + `<section class="card"><p>${failed ? `The News could not load. ${esc(failed)}` : "Loading the News…"}</p></section>`;
    const kinds = FILTERS.find(([key]) => key === filter)?.[2];
    const words = search.trim().toLowerCase();
    const matches = (p) => !words || `${p.title} ${p.body}`.toLowerCase().includes(words);
    const { front: current, past } = split();
    if (filter === "history") {
      const found = past.filter(matches);
      const page = found.slice(0, historyShown);
      loadThumbs(page);
      const more = found.length > page.length ? `<button type="button" class="newsmore" data-news="more">Show more (${found.length - page.length} older)</button>` : "";
      return masthead() + tools + bar() + `<p class="newshistnote">Posts move here once they are a week old, or once newer posts take their place on the front page.</p>` +
        (page.length ? `<div class="newscards">${page.map(card).join("")}</div>${more}`
          : `<section class="card newsempty"><p>${words ? "Nothing in History matches that search." : "Nothing in History yet."}</p></section>`);
    }
    const shown = current.filter((p) => (!kinds || kindsOf(p).some((k) => kinds.includes(k)) || (filter === "photos" && p.pictures > 0)) && matches(p));
    const [top, ...rest] = shown;
    const empty = !posts.length ? (canEdit() ? "No news yet. Write the first story with the button above." : "No news yet. Stories, photos and rumors from around the league show up here.")
      : words ? "Nothing matches that search." : "Nothing here yet.";
    return masthead() + tools + bar() +
      `<div class="newsupper">${top ? featured(top) : `<div class="newsfeature plain empty"><div class="newsfeaturetext"><h2>${esc(empty)}</h2></div></div>`}${buzz()}</div>` +
      (rest.length ? `<div class="newscards">${rest.map(card).join("")}</div>` : "");
  }

  /* ---------- one post ---------- */

  function article(id) {
    const post = posts?.find((p) => p.id === id);
    if (!posts) return masthead() + '<section class="card"><p>Loading the News…</p></section>';
    if (!post) return masthead() + '<section class="card"><p>That post is not here any more. <a href="#news">Back to the News</a></p></section>';
    if (post.pictures) loadPictures(id);
    const pictures = full.get(id) || (post.thumbs?.length ? post.thumbs : thumbs.get(id) ? [thumbs.get(id)] : []);
    const tools = canEdit() ? `<div class="newstools"><a class="button" href="#news/edit/${id}">Edit</a>` +
      `<button type="button" data-news="drop" data-id="${id}" class="${sure === id ? "danger" : ""}">${sure === id ? "Tap again to take it down" : "Take down"}</button></div>` : "";
    return `<article class="newspost nohelm"><a class="newsback" href="#news">‹ All the News</a>${tools}` +
      `<header>${tags(post)}${post.pinned ? '<span class="newstag k-featured">Top Story</span>' : ""}<h1>${esc(post.title)}</h1>` +
      `<time>${esc(when(post.at))}</time></header>` +
      (pictures.length ? `<div class="newspics${pictures.length > 1 ? " many" : ""}">${pictures.map((src) => `<img src="${esc(src)}" alt="">`).join("")}</div>` : "") +
      `<div class="newsbody">${paragraphs(post.body)}</div></article>`;
  }

  /* ---------- writing ---------- */

  function startDraft(id) {
    const post = id ? posts?.find((p) => p.id === id) : null;
    if (id && !post) return;
    const pictures = post ? (full.get(id) || []).map((src, i) => ({ full: src, thumb: post.thumbs[i] || src })) : [];
    draft = { id: id || null, kind: post ? kindsOf(post)[0] : "story", also: post?.also || "", title: post?.title || "", body: post?.body || "", pictures, pinned: Boolean(post?.pinned) };
    said = "";
    // A draft saved on this device with Save Draft comes back when a new post is started.
    if (!id) {
      try {
        const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
        if (kept && (kept.title || kept.body)) { Object.assign(draft, { kind: kept.kind || "story", also: kept.also || "", title: kept.title || "", body: kept.body || "", pinned: Boolean(kept.pinned) }); said = "Restored your saved draft."; }
      } catch { /* no saved draft */ }
    }
  }

  function form(id) {
    if (!canEdit()) return masthead() + '<section class="card"><p>Only the News editor can write posts. <a href="#news">Back to the News</a></p></section>';
    if (id) {
      const post = posts?.find((p) => p.id === id);
      if (!post) return masthead() + '<section class="card"><p>Loading the post…</p></section>';
      if (post.pictures && !full.get(id)) { loadPictures(id); return masthead() + '<section class="card"><p>Loading the post’s pictures…</p></section>'; }
    }
    if (!draft || draft.id !== (id || null)) startDraft(id);
    const picked = [draft.kind, draft.also].filter(Boolean);
    const types = KINDS.map(([k, name]) => `<button type="button" data-news="kind" data-k="${k}" aria-pressed="${picked.includes(k)}">` +
      `<svg viewBox="0 0 24 24" aria-hidden="true">${KIND_ICONS[k] || ""}</svg>${name}</button>`).join("");
    const pictures = draft.pictures.map((p, i) => `<figure><img src="${esc(p.thumb)}" alt="">` +
      `<button type="button" data-news="unpicture" data-i="${i}" aria-label="Remove picture ${i + 1}">×</button></figure>`).join("");
    const room = draft.pictures.length < MOST_PICTURES;
    const message = said ? `<p class="notice${/^(Posted|Draft saved|Restored)/.test(said) ? "" : " bad"}" role="status">${esc(said)}</p>` : "";
    const tool = (name, label, icon) => `<button type="button" data-news="fmt" data-fmt="${name}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg></button>`;
    const toolbar = '<div class="nwtools" role="toolbar" aria-label="Formatting">' +
      tool("bold", "Bold", '<path d="M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z"/>') +
      tool("italic", "Italic", '<path d="M10 5h8M6 19h8M14 5 10 19"/>') +
      tool("underline", "Underline", '<path d="M7 5v7a5 5 0 0 0 10 0V5M5 20h14"/>') +
      '<i></i>' +
      tool("ul", "Bulleted list", '<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.500" cy="7" r="1" /><circle cx="4.500" cy="12" r="1"/><circle cx="4.500" cy="17" r="1"/>') +
      tool("ol", "Numbered list", '<path d="M10 7h10M10 12h10M10 17h10M4 5.500l1.500-1V9M4 14.500c0-1 2.500-1 2.500.500S4 16.500 4 18h3"/>') +
      '<i></i>' +
      tool("quote", "Quote", '<path d="M5 17v-4a5 5 0 0 1 5-5M13 17v-4a5 5 0 0 1 5-5M5 13h5v4H5zM13 13h5v4h-5z"/>') +
      tool("link", "Link", '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1"/>') +
      tool("image", "Add a picture", '<rect x="3.500" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10.500" r="1.600"/><path d="m4 17 5-4.500 3.500 3 3-2.500 4.500 4"/>') + "</div>";
    const back = id ? `#news/${id}` : "#news";
    return `<div class="newswrite"><a class="newsback" href="${back}">‹ Back</a>` +
      `<header class="nwhead"><img src="art/laurel.svg" alt=""><h1>${id ? "Edit Newsletter Post" : "Create Newsletter Post"}</h1><img class="flip" src="art/laurel.svg" alt="">` +
      `<p>Share the latest news, updates, and stories from the league</p></header>` +
      `<form id="news-form" class="newsform nohelm nwgrid"><section class="nwcard nwmain">${message}` +
      `<h3>Post Type <small>Pick one or two. A post with two shows under both.</small></h3><div class="nwtypes" role="group" aria-label="Post type">${types}</div>` +
      `<label class="nwfield"><span>Headline</span><input id="news-title" data-news-field="title" maxlength="200" value="${esc(draft.title)}" placeholder="Big trade shakes up the Crimson"></label>` +
      `<div class="nwfield"><span>Story</span><div class="nweditor">${toolbar}` +
      `<textarea id="news-body" data-news-field="body" rows="12" maxlength="19900" placeholder="Write your story...">${esc(draft.body)}</textarea></div></div>` +
      `<div class="newsdrop${room ? "" : " full"}" id="news-drop">${room
        ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.500" y="4" width="17" height="16" rx="2"/><circle cx="9" cy="9.500" r="1.600"/><path d="m4 17 5-4.500 3.500 3 3-2.500 4.500 4"/></svg><b>Add an Image</b>' +
          '<span>Drag and drop, paste, or <label class="linkish">choose a file<input type="file" id="news-files" accept="image/*" multiple hidden></label></span>'
        : `That is the most pictures one post can have (${MOST_PICTURES}).`}</div>` +
      (pictures ? `<div class="newsthumbs">${pictures}</div>` : "") + `</section>` +
      `<aside class="nwcard nwside"><h3>Publish</h3>` +
      `<label class="nwpin"><input type="checkbox" id="news-pinned" data-news-field="pinned"${draft.pinned ? " checked" : ""}><span><b>Top Story</b><small>Feature this post at the top of the News</small></span></label>` +
      `<button type="submit" class="nwpost"${busy ? " disabled" : ""}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 3 10.500l7 3 3 7zM10 13.500 21 3"/></svg>${busy ? "Saving…" : id ? "Save Changes" : "Post Newsletter"}</button>` +
      (id ? `<a class="nwdraft" href="${back}">Cancel</a>`
        : `<button type="button" class="nwdraft" data-news="draft"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z"/></svg>Save Draft</button>`) +
      `</aside></form></div>`;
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
        pen.fillStyle = "#10231a"; // see-through parts of a cut-out picture become the News page's dark green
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
        draft.pictures.push({ full: await shrink(file, 1600, 0.85, 880000), thumb: await shrink(file, 960, 0.76, 115000) });
      } catch (error) {
        said = error.message;
      }
    }
    ctx.redraw(true);
  }

  // The editor's buttons put the marks around the selected words (or at the cursor) in the story box.
  function format(what) {
    const box = document.getElementById("news-body");
    if (!box || !draft) return;
    if (what === "image") { document.getElementById("news-files")?.click(); return; }
    const { selectionStart: a, selectionEnd: z, value } = box;
    const chosen = value.slice(a, z);
    let out = value, from = a, to = z;
    const wrap = (left, right, fallback) => { const mid = chosen || fallback; out = value.slice(0, a) + left + mid + right + value.slice(z); from = a + left.length; to = from + mid.length; };
    if (what === "bold") wrap("**", "**", "bold words");
    else if (what === "italic") wrap("*", "*", "italic words");
    else if (what === "underline") wrap("__", "__", "underlined words");
    else if (what === "link") {
      const url = window.prompt("Link address (starts with https://)", "https://");
      if (!/^https?:\/\/\S+$/.test(url || "")) return;
      wrap("[", `](${url})`, "link words");
    } else {
      // lists and quotes mark the start of every line chosen
      const start = value.lastIndexOf("\n", a - 1) + 1;
      const end = z === value.length || value[z] === "\n" ? z : (value.indexOf("\n", z) === -1 ? value.length : value.indexOf("\n", z));
      const lines = value.slice(start, end).split("\n").map((line, i) => (what === "ul" ? "- " : what === "ol" ? `${i + 1}. ` : "> ") + line);
      out = value.slice(0, start) + lines.join("\n") + value.slice(end);
      from = start; to = start + lines.join("\n").length;
    }
    box.value = out;
    draft.body = out;
    box.focus();
    box.setSelectionRange(from, to);
  }

  async function save() {
    if (!draft || busy) return;
    if (!draft.title.trim()) { said = "Give the post a headline."; ctx.redraw(true); return; }
    busy = true;
    said = "";
    ctx.redraw(true);
    try {
      const id = await window.ACCOUNT.rpc("news_save", {
        p_id: draft.id, p_kind: draft.kind, p_title: draft.title.trim(), p_body: (draft.also ? `{{also:${draft.also}}}\n` : "") + draft.body,
        p_images: draft.pictures.map((p) => p.full), p_thumbs: draft.pictures.map((p) => p.thumb), p_pinned: draft.pinned,
      });
      full.set(Number(id), draft.pictures.map((p) => p.full));
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* nothing saved */ }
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
      else if (button.dataset.news === "filter") { filter = button.dataset.filter; historyShown = PAGE; ctx.redraw(true); }
      else if (button.dataset.news === "more") { historyShown += PAGE; ctx.redraw(true); }
      else if (button.dataset.news === "kind" && draft) {
        // One or two kinds: tap a kind to add it (a third replaces the second), tap a chosen one to take it off.
        const k = button.dataset.k;
        if (k === draft.kind) { if (draft.also) { draft.kind = draft.also; draft.also = ""; } }
        else if (k === draft.also) draft.also = "";
        else draft.also = k;
        ctx.redraw(true);
      }
      else if (button.dataset.news === "fmt" && draft) format(button.dataset.fmt);
      else if (button.dataset.news === "draft" && draft) {
        try {
          localStorage.setItem(DRAFT_KEY, JSON.stringify({ kind: draft.kind, also: draft.also, title: draft.title, body: draft.body, pinned: draft.pinned }));
          said = "Draft saved on this device. Pictures are not kept in a draft.";
        } catch { said = "The draft could not be saved here."; }
        ctx.redraw(true);
      }
      else if (button.dataset.news === "unpicture" && draft) {
        draft.pictures.splice(Number(button.dataset.i), 1);
        ctx.redraw(true);
      }
    });
    document.addEventListener("input", (event) => {
      if (event.target.id === "news-search") {
        search = event.target.value;
        ctx.redraw(true);
        const box = document.getElementById("news-search");
        box?.setSelectionRange(box.value.length, box.value.length);
        return;
      }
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
