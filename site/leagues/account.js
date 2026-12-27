/* Signing in, and asking the database. Everything the database does is a function in database/leagues.sql, which checks
   who is asking; nothing here decides what someone may do. */
import config from "./config.js";

const KEY = "league-site.session";
export const ready = Boolean(config.url && config.key);
let session = null; // { access_token, refresh_token, expires_at, email, name }
let renewing = null;
export let landed = ""; // what went wrong on the way back from signing in

export class AccountError extends Error {}
const base = () => location.origin + location.pathname;

function keep(next) {
  session = next;
  try { next ? localStorage.setItem(KEY, JSON.stringify(next)) : localStorage.removeItem(KEY); } catch { /* lasts until the page closes */ }
}
const fromTokens = (t, old = {}) => ({ ...old, access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() / 1000 + Number(t.expires_in || 3600),
  ...(t.user ? { email: t.user.email || "", name: t.user.user_metadata?.full_name || old.name || "" } : {}) });

async function send(path, { method = "GET", body, token } = {}) {
  let response;
  try {
    response = await fetch(config.url + path, { method, headers: { apikey: config.key, "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new AccountError("Could not reach the site's database. Check your internet and try again."); }
  const data = await response.json().catch(() => null);
  if (response.ok) return data;
  const error = new AccountError(data?.msg || data?.message || data?.error_description || "Something went wrong. Try again in a minute.");
  error.status = response.status;
  throw error;
}

async function token() {
  if (!session) throw new AccountError("Sign in first.");
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  renewing ||= send("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: session.refresh_token } })
    .then((t) => keep(fromTokens(t, session)), (error) => {
      if (!error.status || error.status >= 500) throw error; // the internet's fault: stay signed in
      keep(null);
      throw new AccountError("You were signed out. Sign in again.");
    }).finally(() => { renewing = null; });
  await renewing;
  return session.access_token;
}

// Reads the saved sign-in, or the one Google just sent back in the address.
export async function start() {
  try { session = JSON.parse(localStorage.getItem(KEY)); } catch { session = null; }
  if (!ready || !/[#&](access_token|error_description)=/.test(location.hash)) return;
  const found = new URLSearchParams(location.hash.slice(1));
  let after = "";
  try { after = sessionStorage.getItem("league-site.after") || ""; sessionStorage.removeItem("league-site.after"); } catch { /* start page */ }
  history.replaceState(null, "", `${base()}#${after}`); // the tokens must not stay in the address
  if (!found.get("access_token")) { landed = found.get("error_description") || "Signing in did not work."; return; }
  keep(fromTokens(Object.fromEntries(found)));
  try {
    const user = await send("/auth/v1/user", { token: session.access_token });
    keep({ ...session, email: user.email || "", name: user.user_metadata?.full_name || "" });
  } catch { keep(null); landed = "Signing in did not work. Try again."; }
}

export const signedIn = () => Boolean(session);
export const me = () => ({ email: session?.email || "", name: session?.name || "" });
export function google(after) {
  try { sessionStorage.setItem("league-site.after", after); } catch { /* lands on the start page */ }
  location.href = `${config.url}/auth/v1/authorize?provider=google&redirect_to=${encodeURIComponent(base())}`;
}
// Someone who typed MPFFL's password goes on to MPFFL without signing in again. The sign-in moves there: two pages renewing
// the same one would sign each other out.
export function goToMpffl() {
  try {
    if (!localStorage.getItem("mpffl.session")) {
      const { access_token, refresh_token, expires_at } = session;
      localStorage.setItem("mpffl.session", JSON.stringify({ access_token, refresh_token, expires_at: Math.floor(expires_at), user: null }));
      keep(null);
    }
    localStorage.setItem("mpffl.door", "open");
  } catch { /* storage is blocked: they sign in there */ }
  location.href = "../#account";
}
export async function signOut() {
  const old = session?.access_token;
  keep(null);
  if (old) await send("/auth/v1/logout", { method: "POST", token: old }).catch(() => {});
}
export async function call(name, args = {}) {
  try { return await send(`/rest/v1/rpc/${name}`, { method: "POST", body: args, token: await token() }); } catch (error) {
    if (error.status === 401) { keep(null); throw new AccountError("You were signed out. Sign in again."); }
    throw error;
  }
}
window.addEventListener("storage", (event) => { if (event.key === KEY) { try { session = JSON.parse(event.newValue); } catch { session = null; } } });
