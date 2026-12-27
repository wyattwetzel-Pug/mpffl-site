// Dark Mode is the site's normal look. A switch on the Account page lets each person pick light on their own device.
// This file is loaded in the page <head>, so the choice is applied before anything is drawn.
(function () {
  const KEY = document.currentScript?.dataset.key || "mpffl-theme"; // added leagues (league.html) keep their own choice
  const root = document.documentElement;

  function saved() {
    try { return localStorage.getItem(KEY) !== "light"; } catch (e) { return true; }
  }

  function apply(dark) {
    if (dark) root.setAttribute("data-theme", "dark");
    else root.removeAttribute("data-theme");
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0b1710" : "#f1ece4");
  }

  apply(saved());

  function card() {
    const dark = saved();
    return `<section class="card account themecard"><label class="themeswitch">
      <span class="themetext"><b>Dark Mode</b><small>Turn off for light mode. Saved on this device only.</small></span>
      <input type="checkbox" role="switch" data-theme-toggle ${dark ? "checked" : ""} aria-label="Dark Mode">
      <span class="track" aria-hidden="true"><span class="knob"></span></span>
    </label></section>`;
  }

  document.addEventListener("change", (event) => {
    if (!event.target.matches("[data-theme-toggle]")) return;
    const dark = event.target.checked;
    try { localStorage.setItem(KEY, dark ? "dark" : "light"); } catch (e) { /* private mode: lasts until the page closes */ }
    apply(dark);
  });

  window.addEventListener("storage", (event) => {
    if (event.key === KEY) apply(saved());
  });

  window.THEME = { card, apply, isDark: saved };
})();
