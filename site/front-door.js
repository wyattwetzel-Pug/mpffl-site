/* Who sees what at the plain address. Someone new gets the Join / Add a League page (leagues/). Anyone who has signed in
   to MPFFL on this device, pressed "Open MPFFL", or followed a link to one of its pages gets MPFFL. Never on this Mac's own copy. */
(function () {
  "use strict";
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  const KEY = "mpffl.door";
  try {
    const asked = location.search === "?mpffl";
    if (asked || localStorage.getItem("mpffl.session")) localStorage.setItem(KEY, "open");
    if (asked) history.replaceState(null, "", location.pathname + location.hash);
    if (location.hash || location.search || localStorage.getItem(KEY) === "open") return;
  } catch { return; } // storage is blocked: MPFFL, as always
  location.replace("leagues/");
})();
