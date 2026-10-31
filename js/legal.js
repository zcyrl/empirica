(function () {
  "use strict";

  var THEMES = [
    ["dark", "Mocha Dark", "linear-gradient(135deg, #1c1612 50%, #c8966e 50%)", "#15110e"],
    ["light", "Mocha Light", "linear-gradient(135deg, #fbf6ee 50%, #7b5336 50%)", "#f4ede4"],
    ["sage", "Sage", "linear-gradient(135deg, #edf1ea 50%, #597856 50%)", "#eef0e6"],
    ["rose", "Rose Sand", "linear-gradient(135deg, #faedeb 50%, #b35d57 50%)", "#f6ebe7"],
    ["midnight", "Midnight Ink", "linear-gradient(135deg, #12161f 50%, #8ba8dc 50%)", "#12161b"]
  ];

  function get(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function set(k, v) {
    try { localStorage.setItem(k, v); } catch (e) {}
  }

  var meta = document.querySelector('meta[name="theme-color"]');
  var btn = document.getElementById("themeBtn");
  var menu = document.getElementById("themeMenu");

  function applyTheme(id) {
    var resolved = id === "ink" ? "midnight" : id;
    var found = THEMES.filter(function (t) { return t[0] === resolved; })[0] || THEMES[0];
    document.documentElement.dataset.theme = found[0];
    set("theme", found[0]);
    set("empirica-theme", found[0]);
    if (meta) meta.setAttribute("content", found[3]);
    if (menu) {
      [].forEach.call(menu.querySelectorAll("button"), function (b) {
        b.setAttribute("aria-checked", String(b.dataset.t === found[0]));
      });
    }
  }

  if (menu) {
    THEMES.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.dataset.t = t[0];
      b.setAttribute("role", "menuitemradio");
      b.innerHTML = '<i style="background:' + t[2] + '"></i><span>' + t[1] + "</span>";
      b.addEventListener("click", function () {
        applyTheme(t[0]);
        menu.classList.remove("open");
        if (btn) btn.setAttribute("aria-expanded", "false");
      });
      menu.appendChild(b);
    });
  }

  if (btn && menu) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = menu.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(open));
    });

    document.addEventListener("click", function (e) {
      if (!menu.classList.contains("open")) return;
      if (menu.contains(e.target) || btn.contains(e.target)) return;
      menu.classList.remove("open");
      btn.setAttribute("aria-expanded", "false");
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.classList.contains("open")) {
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
        btn.focus();
      }
    });
  }

  applyTheme(get("theme") || get("empirica-theme") || "dark");
})();
