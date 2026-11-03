// Runs before the stylesheet so a saved Material choice never flashes Glass.
(function () {
  try {
    var raw = localStorage.getItem("empo.preview.v1");
    if (!raw) return;
    var saved = JSON.parse(raw);
    var theme = saved && saved.settings && saved.settings.theme;
    if (theme === "material" || theme === "glass") {
      document.documentElement.dataset.theme = theme;
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", theme === "material" ? "#faf9f5" : "#f6efe8");
    }
  } catch (_error) {
    // Private mode or a corrupt draft: the in-app default is fine.
  }
})();
