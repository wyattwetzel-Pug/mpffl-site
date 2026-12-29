/* The whole website on this computer only, with pretend sign-ins: the web copy (dist/, built fresh), with the sign-in service
   swapped for a small database in memory that runs the real database code. Everything is forgotten when it stops. Emails are not sent: they show at /practice-mail. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { PGlite } from "@electric-sql/pglite";

const PORT = Number(process.env.PORT || 8160);
const here = path.dirname(new URL(import.meta.url).pathname);
const top = path.join(decodeURIComponent(here), "..", "..");
const root = path.join(top, "dist");
const sql = (name) => fs.readFileSync(path.join(top, "database", name), "utf8");

export async function database() {
  const db = new PGlite();
  // Stand-ins for the parts of Supabase the scripts use.
  await db.exec(`create role anon; create role authenticated; create schema auth; create schema net; create schema vault;
    grant usage on schema public, auth to anon, authenticated;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, created_at timestamptz default now());
    create table auth.identities (user_id uuid, provider text, unique (user_id, provider));
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.me', true), '')::uuid $$;
    create table net.sent (id serial, url text, body jsonb, headers jsonb);
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000)
      returns bigint language sql as $$ insert into net.sent (url, body, headers) values (url, body, headers) returning id $$;
    create table vault.decrypted_secrets (name text, decrypted_secret text); insert into vault.decrypted_secrets values ('brevo_key', 'practice');`);
  await db.exec(sql("setup.sql")); // MPFFL's own
  await db.exec(sql("gotw.sql").split("-- The test.")[0]); // the weeks and kickoffs, which added leagues use too
  await db.exec(sql("branding.sql"));
  const setup = await db.exec(sql("leagues.sql"));
  const email = await db.exec(sql("leagues_email.sql").replace("create extension if not exists pg_net;", "")
    .replace("https://pugfantasy.com/leagues/", `http://mpffl.localhost:${PORT}/leagues/`));
  return { db, results: [...setup.at(-1).rows, ...email.at(-1).rows].map((r) => r.result) };
}

// Calls a function the way Supabase does: as the visitor's role, knowing only who they are.
export async function call(db, me, name, args) {
  if (!/^[a-z_]+$/.test(name)) throw new Error("No such function");
  const keys = Object.keys(args).filter((k) => /^[a-z_]+$/.test(k));
  return db.transaction(async (tx) => {
    await tx.query("select set_config('app.me', $1, true)", [me || ""]);
    await tx.exec(`set local role ${me ? "authenticated" : "anon"}`);
    const found = await tx.query(`select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as out`, keys.map((k) => args[k]));
    return found.rows[0]?.out ?? null;
  });
}

const PEOPLE = ["alex.admin@practice.test", "jordan.joiner@practice.test", "sam.second@practice.test"];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".json": "application/json" };
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function serve() {
  execFileSync("python3", ["-I", path.join(top, "tools", "publish.py")], { stdio: "inherit" });
  const { db, results } = await database();
  const bad = results.filter((r) => !r.startsWith("OK"));
  if (bad.length) throw new Error(bad.join("; "));
  const tokens = new Map();
  const enter = async (email, provider = "google") => {
    const { rows } = await db.query("insert into auth.users (email) values ($1) on conflict (email) do update set email = excluded.email returning id, email", [email]);
    await db.query("insert into auth.identities values ($1, $2) on conflict do nothing", [rows[0].id, provider]);
    const access_token = randomUUID();
    tokens.set(access_token, rows[0]);
    if (email === PEOPLE[0]) await db.query("update public.profiles set is_admin = true, team_id = 'wyatt' where id = $1", [rows[0].id]); // the pretend commissioner
    return { access_token, refresh_token: access_token, expires_in: 86400, user: rows[0] };
  };
  http.createServer(async (q, r) => {
    const url = new URL(q.url, `http://localhost:${PORT}`);
    const send = (code, body, type = "application/json") => { r.writeHead(code, { "content-type": type, "cache-control": "no-store" }); r.end(type === "application/json" ? JSON.stringify(body) : body); };
    try {
      let raw = "";
      for await (const part of q) raw += part;
      const body = raw ? JSON.parse(raw) : {};
      const me = tokens.get((q.headers.authorization || "").replace("Bearer ", ""));
      const p = url.pathname;
      if (p === "/online-config.js") return send(200, `window.MPFFL_ACCOUNTS = { url: location.origin, key: "practice" };`, "text/javascript");
      if (p === "/leagues/config.js") return send(200, `export default { url: location.origin, key: "practice" };`, "text/javascript");
      if (p === "/auth/v1/settings") return send(200, { external: { google: true, email: true } });
      if (p === "/auth/v1/authorize") {
        const back = url.searchParams.get("redirect_to") || "/";
        const buttons = await Promise.all(PEOPLE.map(async (e) => { const t = await enter(e); return `<p><a href="${esc(back)}#access_token=${t.access_token}&refresh_token=${t.refresh_token}&expires_in=86400">${esc(e)}</a></p>`; }));
        return send(200, `<meta charset="utf-8"><title>Practice sign-in</title><body style="font:20px Georgia;max-width:500px;margin:80px auto"><h1>Practice sign-in</h1><p>On the real site this is Google. Pick a pretend person:</p>${buttons.join("")}`, "text/html");
      }
      if (p === "/auth/v1/signup") {
        if ((await db.query("select 1 from auth.users where email = $1", [body.email])).rows.length) return send(422, { msg: "User already registered" });
        return send(200, await enter(body.email, "email"));
      }
      if (p === "/auth/v1/token") {
        if (url.searchParams.get("grant_type") === "refresh_token") { const u = tokens.get(body.refresh_token); return u ? send(200, await enter(u.email)) : send(400, { msg: "Invalid Refresh Token" }); }
        return send(400, { msg: "Invalid login credentials" });
      }
      if (p === "/auth/v1/user") return me ? send(200, me) : send(401, { msg: "bad token" });
      if (p === "/auth/v1/logout") { tokens.delete((q.headers.authorization || "").replace("Bearer ", "")); return send(204, null); }
      if (p === "/auth/v1/recover") return send(200, {});
      if (p.startsWith("/rest/v1/rpc/")) {
        try { return send(200, await call(db, me?.id, p.slice(13), body)); } catch (error) { return send(400, { message: error.message }); }
      }
      if (p === "/rest/v1/profiles") return send(200, await db.transaction(async (tx) => {
        await tx.query("select set_config('app.me', $1, true)", [me?.id || ""]);
        await tx.exec(`set local role ${me ? "authenticated" : "anon"}`);
        const id = (url.searchParams.get("id") || "").replace("eq.", "");
        return (await tx.query("select * from public.profiles where $1 = '' or id::text = $1 order by created_at", [id])).rows;
      }));
      if (p.startsWith("/rest/v1/")) return send(200, []);
      if (p === "/practice-mail") {
        const { rows } = await db.query("select body from net.sent order by id desc");
        return send(200, `<meta charset="utf-8"><title>Practice mail</title><body style="font:18px Georgia;max-width:640px;margin:50px auto"><h1>Emails that would have been sent</h1>${rows.map(({ body: b }) => `<hr><p>To: ${esc(b.to[0].email)}<br>Subject: <b>${esc(b.subject)}</b></p>${b.htmlContent}`).join("") || "<p>None yet.</p>"}`, "text/html");
      }
      const file = path.join(root, p.endsWith("/") ? `${p}index.html` : decodeURIComponent(p));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, "Not found", "text/plain");
      r.writeHead(200, { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "no-store" });
      fs.createReadStream(file).pipe(r);
    } catch (error) { console.error(error); send(500, { message: "Practice server problem" }); }
  }).listen(PORT, "127.0.0.1", () => console.log(`Practice copy: http://mpffl.localhost:${PORT}/  (emails: http://mpffl.localhost:${PORT}/practice-mail)`));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(decodeURIComponent(new URL(import.meta.url).pathname))) serve();
