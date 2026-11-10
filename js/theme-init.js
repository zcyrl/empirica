/* Apply the saved theme before first paint.
   Kept in an external file so the static CSP can stay at script-src 'self'
   without an inline-script exception. */
(function () {
  try {
    var t = localStorage.getItem("theme") || localStorage.getItem("empirica-theme");
    if (t === "ink") t = "midnight";
    if (t && ["dark", "light", "sage", "rose", "midnight"].indexOf(t) !== -1) {
      document.documentElement.dataset.theme = t;
    }
  } catch (e) {}
})();
