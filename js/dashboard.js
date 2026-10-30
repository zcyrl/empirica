(function () {
  "use strict";

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return [].slice.call(document.querySelectorAll(s)); };

  /* ---------- Theme system (same 5 themes as the landing page) ---------- */
  var THEMES = [
    ["dark", "Mocha Dark", "linear-gradient(135deg, #15110e 50%, #d4a27a 50%)"],
    ["light", "Mocha Light", "linear-gradient(135deg, #f4ede4 50%, #8b5e3c 50%)"],
    ["sage", "Sage", "linear-gradient(135deg, #eef0e6 50%, #5f7a52 50%)"],
    ["rose", "Rose Sand", "linear-gradient(135deg, #f6ebe7 50%, #b0605a 50%)"],
    ["ink", "Midnight Ink", "linear-gradient(135deg, #12161b 50%, #8fb3d9 50%)"]
  ];

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  var menu = $("#themeMenu");
  var btn = $("#themeBtn");

  function setTheme(t) {
    document.documentElement.dataset.theme = t;
    if (document.body) document.body.dataset.theme = t;
    set("theme", t);
    $$("#themeMenu button").forEach(function (b) {
      b.setAttribute("aria-checked", String(b.dataset.t === t));
    });
  }

  if (menu && btn) {
    menu.innerHTML = "";
    THEMES.forEach(function (t) {
      var b = document.createElement("button");
      b.type = "button";
      b.dataset.t = t[0];
      b.setAttribute("role", "menuitemradio");
      b.innerHTML = '<i style="background:' + t[2] + '"></i><span>' + t[1] + "</span>";
      b.onclick = function (e) {
        e.stopPropagation();
        setTheme(t[0]);
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      };
      menu.appendChild(b);
    });

    btn.onclick = function (e) {
      e.stopPropagation();
      var isOpen = menu.classList.toggle("open");
      btn.setAttribute("aria-expanded", String(isOpen));
    };

    document.addEventListener("click", function (e) {
      if (menu.classList.contains("open") && !menu.contains(e.target) && e.target !== btn) {
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.classList.contains("open")) {
        menu.classList.remove("open");
        btn.setAttribute("aria-expanded", "false");
      }
    });

    setTheme(get("theme") || "dark");
  }

  /* ---------- Sidebar tab switching ---------- */
  function show(view) {
    $$(".snav").forEach(function (b) {
      var on = b.dataset.view === view;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
    });
    $$(".view").forEach(function (v) {
      v.classList.toggle("on", v.id === "view-" + view);
    });
    window.scrollTo({ top: 0 });
  }

  $$(".snav").forEach(function (b) {
    b.onclick = function () { show(b.dataset.view); };
  });

  /* "Continue →" buttons jump to My Courses */
  $$("[data-goto]").forEach(function (b) {
    b.onclick = function () { show(b.dataset.goto); };
  });

  /* ---------- Log out (front-end only for now) ---------- */
  var out = $("#logoutBtn");
  if (out) {
    out.onclick = function () {
      window.location.href = "index.html";
    };
  }

  show("dashboard");
})();
