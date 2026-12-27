// Dark is the normal look. Runs in the page's head so the choice is there before anything is drawn.
(function () {
  const KEY = "league-site.theme";
  const root = document.documentElement;
  const saved = () => { try { return localStorage.getItem(KEY) === "light" ? "light" : "dark"; } catch { return "dark"; } };
  root.dataset.theme = saved();
  window.THEME = {
    now: () => root.dataset.theme,
    flip() {
      root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
      try { localStorage.setItem(KEY, root.dataset.theme); } catch { /* lasts until the page closes */ }
    },
  };
})();
