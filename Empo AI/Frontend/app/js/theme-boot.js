// Runs before the stylesheet so a saved appearance never flashes the default.
(function () {
  try {
    var raw = localStorage.getItem("empo.preview.v1");
    if (!raw) return;
    var saved = JSON.parse(raw);
    var settings = (saved && saved.settings) || {};
    var theme = settings.theme;
    var mode = settings.mode;
    if (theme === "dark") {
      theme = "glass";
      mode = "dark";
    }
    if (theme !== "material" && theme !== "glass") theme = "glass";
    if (mode !== "light" && mode !== "dark") mode = "light";
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.mode = mode;
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        "content",
        mode === "dark" ? "#12100e" : theme === "material" ? "#faf9f5" : "#f6efe8",
      );
    }
  } catch (_error) {
    // Private mode or a corrupt draft: the in-app default is fine.
  }
})();
