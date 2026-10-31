(function () {
  "use strict";

  /* ==========================================================================
     0. Auth Check & Deployment Routes (from DEPLOY.md)
     ========================================================================== */
  var C = window.EMPIRICA || {};
  if (typeof C.isLoggedIn === "function" && C.isLoggedIn() && C.COURSES_URL) {
    window.location.replace(C.COURSES_URL);
    return;
  }

  var $ = function (s) { return document.querySelector(s); };
  var $$ = function (s) { return [].slice.call(document.querySelectorAll(s)); };

  function get(k, s) {
    try { return (s ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; }
  }
  function set(k, v, s) {
    try { (s ? sessionStorage : localStorage).setItem(k, v); } catch (e) {}
  }

  // Wire auth & contact links
  $$("[data-contact]").forEach(function (a) { a.href = C.CONTACT_URL || "#"; });

  /* ==========================================================================
     1. Themes System (5 Themes from PLAN.md) + Distinct Two-Tone Contrast Swatches
     ========================================================================== */
  var THEMES = [
    ["dark", "Mocha Dark", "linear-gradient(135deg, #1c1612 50%, #c8966e 50%)"],
    ["light", "Mocha Light", "linear-gradient(135deg, #fbf6ee 50%, #7b5336 50%)"],
    ["sage", "Sage", "linear-gradient(135deg, #edf1ea 50%, #597856 50%)"],
    ["rose", "Rose Sand", "linear-gradient(135deg, #faedeb 50%, #b35d57 50%)"],
    ["midnight", "Midnight Ink", "linear-gradient(135deg, #12161f 50%, #8ba8dc 50%)"]
  ];

  /* Keeps the mobile browser chrome in step with the chosen theme */
  var THEME_COLORS = {
    dark: "#15110e",
    light: "#f4ede4",
    sage: "#eef0e6",
    rose: "#f6ebe7",
    midnight: "#12161b"
  };

  var menu = $("#themeMenu");
  var btn = $("#themeBtn");
  var themeColor = $("#themeColor");

  function setTheme(t) {
    var resolved = (t === "ink" || t === "midnight") ? "midnight" : t;
    var isDark = resolved === "dark" || resolved === "midnight";
    document.documentElement.dataset.theme = resolved;
    document.documentElement.classList.toggle("dark", isDark);
    if (document.body) document.body.dataset.theme = resolved;
    set("theme", resolved);
    set("empirica-theme", resolved);
    if (themeColor && THEME_COLORS[resolved]) {
      themeColor.setAttribute("content", THEME_COLORS[resolved]);
    }
    $$("#themeMenu button").forEach(function (b) {
      b.setAttribute("aria-checked", String(b.dataset.t === resolved));
    });
    $$(".swatches button").forEach(function (b) {
      b.setAttribute("aria-pressed", String(b.dataset.t === resolved));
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

    var initialTheme = get("theme") || get("empirica-theme") || document.documentElement.getAttribute("data-theme") || "dark";
    setTheme(initialTheme);
  }

  /* ==========================================================================
     MOBILE NAVIGATION (phones & tablets)
     ========================================================================== */
  var navToggle = $("#navToggle");
  var mobileMenu = $("#mobileMenu");
  var mobileQuery = window.matchMedia("(max-width: 900px)");

  function setMenu(open) {
    if (!mobileMenu || !navToggle) return;
    mobileMenu.classList.toggle("open", open);
    navToggle.setAttribute("aria-expanded", String(open));
    navToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  }

  function closeMenu() {
    setMenu(false);
  }

  if (navToggle && mobileMenu) {
    navToggle.onclick = function (e) {
      e.stopPropagation();
      setMenu(!mobileMenu.classList.contains("open"));
    };

    mobileMenu.addEventListener("click", function (e) {
      var link = e.target.closest ? e.target.closest("a") : null;
      if (link) closeMenu();
    });

    document.addEventListener("click", function (e) {
      if (!mobileMenu.classList.contains("open")) return;
      if (mobileMenu.contains(e.target) || navToggle.contains(e.target)) return;
      closeMenu();
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && mobileMenu.classList.contains("open")) {
        closeMenu();
        navToggle.focus();
      }
    });

    var onViewportChange = function () {
      if (!mobileQuery.matches) closeMenu();
    };
    if (typeof mobileQuery.addEventListener === "function") {
      mobileQuery.addEventListener("change", onViewportChange);
    } else if (typeof mobileQuery.addListener === "function") {
      mobileQuery.addListener(onViewportChange);
    }
  }

  /* ==========================================================================
     FLOATING AUTH MODAL (Overlays home page smoothly without leaving the tab)
     ========================================================================== */
  var authModal = $("#authModal");
  var authModalForm = $("#authModalForm");
  var authModalClose = $("#authModalClose");
  var authModalBackdrop = $("#authModalBackdrop");
  var authModalTitle = $("#authModalTitle");
  var authModalSubtitle = $("#authModalSubtitle");
  var authModalError = $("#authModalError");
  var authModalInfo = $("#authModalInfo");
  var authModalNamesRow = $("#authModalNamesRow");
  var authModalFirstName = $("#authModalFirstName");
  var authModalLastName = $("#authModalLastName");
  var authModalEmail = $("#authModalEmail");
  var authModalPassword = $("#authModalPassword");
  var authModalPasswordField = $("#authModalPasswordField");
  var authModalForgotRow = $("#authModalForgotRow");
  var authModalForgotBtn = $("#authModalForgotBtn");
  var authModalToggleEye = $("#authModalToggleEye");
  var authModalSubmitBtn = $("#authModalSubmitBtn");
  var authModalBtnText = $("#authModalBtnText");
  var authModalMagicBtn = $("#authModalMagicBtn");
  var authModalSwitchBtn = $("#authModalSwitchBtn");
  var authModalSwitchPrompt = $("#authModalSwitchPrompt");
  var authModalNewsletter = $("#authModalNewsletter");
  var authModalTurnstile = $("#authModalTurnstile");

  var authCurrentMode = "login";
  var turnstileWidgetId = null;
  var turnstileToken = "";
  var turnstileRetry = null;
  var turnstileAttempts = 0;

  function removeTurnstile() {
    if (turnstileRetry) {
      clearTimeout(turnstileRetry);
      turnstileRetry = null;
    }
    if (turnstileWidgetId && window.turnstile) {
      try { window.turnstile.remove(turnstileWidgetId); } catch (e) {}
    }
    turnstileWidgetId = null;
    turnstileToken = "";
  }

  function renderTurnstile() {
    if (!authModalTurnstile) return;
    if (authCurrentMode !== "signup") {
      removeTurnstile();
      authModalTurnstile.hidden = true;
      return;
    }
    authModalTurnstile.hidden = false;

    if (!window.turnstile) {
      turnstileAttempts += 1;
      if (turnstileAttempts > 80) {
        if (authModalError) {
          authModalError.textContent = "The CAPTCHA could not load. Please refresh the page and try again.";
          authModalError.hidden = false;
        }
        return;
      }
      if (turnstileRetry) clearTimeout(turnstileRetry);
      turnstileRetry = setTimeout(renderTurnstile, 250);
      return;
    }

    turnstileAttempts = 0;
    removeTurnstile();
    authModalTurnstile.innerHTML = "";
    turnstileWidgetId = window.turnstile.render(authModalTurnstile, {
      sitekey: C.TURNSTILE_SITE_KEY || "TURNSTILE_SITE_KEY_HERE",
      action: "signup",
      theme: "auto",
      callback: function (token) { turnstileToken = token; },
      "expired-callback": function () { turnstileToken = ""; },
      "error-callback": function () { turnstileToken = ""; }
    });
  }

  function resetTurnstile() {
    turnstileToken = "";
    if (turnstileWidgetId && window.turnstile) {
      try { window.turnstile.reset(turnstileWidgetId); } catch (e) {}
    }
  }

  function setAuthModalMode(mode) {
    authCurrentMode = mode;
    if (authModalError) authModalError.hidden = true;
    if (authModalInfo) authModalInfo.hidden = true;

    if (mode === "forgot") {
      if (authModalTitle) authModalTitle.textContent = "Reset your password";
      if (authModalSubtitle) authModalSubtitle.textContent = "Enter your email and we'll send you a password reset link.";
      if (authModalBtnText) authModalBtnText.textContent = "Send reset link";
      if (authModalSwitchPrompt) authModalSwitchPrompt.textContent = "Remember your password?";
      if (authModalSwitchBtn) authModalSwitchBtn.textContent = "Sign in";
      if (authModalNamesRow) {
        authModalNamesRow.classList.add("hidden-row");
        authModalNamesRow.classList.remove("visible-row");
      }
      if (authModalPasswordField) authModalPasswordField.style.display = "none";
      if (authModalForgotRow) authModalForgotRow.style.display = "none";
      if (authModalPassword) authModalPassword.required = false;
    } else if (mode === "signup") {
      if (authModalTitle) authModalTitle.textContent = "Create account";
      if (authModalSubtitle) authModalSubtitle.textContent = "Join Empirica to learn with the best and track your IGCSE journey.";
      if (authModalBtnText) authModalBtnText.textContent = "Create account";
      if (authModalSwitchPrompt) authModalSwitchPrompt.textContent = "Already have an account?";
      if (authModalSwitchBtn) authModalSwitchBtn.textContent = "Sign in";
      if (authModalNamesRow) {
        authModalNamesRow.classList.remove("hidden-row");
        authModalNamesRow.classList.add("visible-row");
      }
      if (authModalPasswordField) authModalPasswordField.style.display = "";
      if (authModalForgotRow) authModalForgotRow.style.display = "none";
      if (authModalPassword) authModalPassword.required = true;
    } else {
      // login mode
      if (authModalTitle) authModalTitle.textContent = "Sign in to continue";
      if (authModalSubtitle) authModalSubtitle.textContent = "Sign in to access your courses and save progress.";
      if (authModalBtnText) authModalBtnText.textContent = "Sign in";
      if (authModalSwitchPrompt) authModalSwitchPrompt.textContent = "Don't have an account?";
      if (authModalSwitchBtn) authModalSwitchBtn.textContent = "Create account";
      if (authModalNamesRow) {
        authModalNamesRow.classList.add("hidden-row");
        authModalNamesRow.classList.remove("visible-row");
      }
      if (authModalPasswordField) authModalPasswordField.style.display = "";
      if (authModalForgotRow) authModalForgotRow.style.display = "";
      if (authModalPassword) authModalPassword.required = true;
    }

    turnstileAttempts = 0;
    renderTurnstile();
  }

  function openAuthModal(mode) {
    if (!authModal) return;
    setAuthModalMode(mode || "login");
    authModal.classList.add("open");
    authModal.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
    if (authModalEmail) {
      setTimeout(function () { authModalEmail.focus(); }, 120);
    }
  }

  function closeAuthModal() {
    if (!authModal) return;
    authModal.classList.remove("open");
    authModal.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
    removeTurnstile();
  }

  if (authModalClose) authModalClose.onclick = closeAuthModal;
  if (authModalBackdrop) authModalBackdrop.onclick = closeAuthModal;

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && authModal && authModal.classList.contains("open")) {
      closeAuthModal();
    }
  });

  if (authModalForgotBtn) {
    authModalForgotBtn.onclick = function () {
      setAuthModalMode("forgot");
    };
  }

  if (authModalSwitchBtn) {
    authModalSwitchBtn.onclick = function () {
      if (authCurrentMode === "forgot") {
        setAuthModalMode("login");
      } else {
        setAuthModalMode(authCurrentMode === "login" ? "signup" : "login");
      }
    };
  }

  if (authModalToggleEye && authModalPassword) {
    authModalToggleEye.onclick = function () {
      var isPass = authModalPassword.type === "password";
      authModalPassword.type = isPass ? "text" : "password";
    };
  }

  if (authModalMagicBtn) {
    authModalMagicBtn.onclick = async function () {
      var emailVal = (authModalEmail ? authModalEmail.value : "").trim();
      if (!emailVal) {
        if (authModalError) {
          authModalError.textContent = "Please enter your email address first.";
          authModalError.hidden = false;
        }
        if (authModalInfo) authModalInfo.hidden = true;
        if (authModalEmail) authModalEmail.focus();
        return;
      }
      if (authModalError) authModalError.hidden = true;
      authModalMagicBtn.disabled = true;
      authModalMagicBtn.textContent = "Sending sign-in link…";

      try {
        var mRes = await fetch("/api/auth/magic-link", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: emailVal })
        });
        var mData = await mRes.json();
        if (!mRes.ok) throw new Error(mData.error || "Failed to send sign-in link.");

        var extraLink = mData.sandboxLink
          ? '<div style="margin-top:8px;"><a href="' + mData.sandboxLink + '" style="color:#81c784;font-weight:600;text-decoration:underline;">Click here to sign in now (Direct Link) &rarr;</a></div>'
          : '';

        if (authModalInfo) {
          authModalInfo.innerHTML =
            '<div style="font-weight:600;display:flex;align-items:center;gap:6px;">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>' +
            '<span>Sign-in link sent!</span></div>' +
            '<div style="font-size:12px;margin-top:4px;opacity:0.9;">Check your inbox for a quick sign-in link. Can\'t find it? Check your spam or junk folder.</div>' +
            extraLink;
          authModalInfo.hidden = false;
        }
      } catch (mErr) {
        if (authModalError) {
          authModalError.textContent = mErr.message || "Failed to send sign-in link.";
          authModalError.hidden = false;
        }
      } finally {
        authModalMagicBtn.disabled = false;
        authModalMagicBtn.textContent = "Email me a sign-in link instead";
      }
    };
  }

  if (authModalForm) {
    authModalForm.onsubmit = async function (e) {
      e.preventDefault();
      if (authModalError) authModalError.hidden = true;

      var email = (authModalEmail ? authModalEmail.value : "").trim();
      var password = (authModalPassword ? authModalPassword.value : "");
      var firstName = (authModalFirstName ? authModalFirstName.value : "").trim();
      var lastName = (authModalLastName ? authModalLastName.value : "").trim();
      var newsletter = authModalNewsletter ? authModalNewsletter.checked : true;

      if (!email) {
        if (authModalError) {
          authModalError.textContent = "Please enter your email.";
          authModalError.hidden = false;
        }
        return;
      }

      // Handle forgot password mode
      if (authCurrentMode === "forgot") {
        if (authModalSubmitBtn) authModalSubmitBtn.disabled = true;
        if (authModalBtnText) authModalBtnText.textContent = "Sending reset link…";
        try {
          var fRes = await fetch("/api/auth/forgot-password", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email })
          });
          var fData = await fRes.json();
          if (!fRes.ok) throw new Error(fData.error || "Failed to send reset link.");
          var fExtraLink = fData.sandboxResetUrl
            ? '<div style="margin-top:8px;"><a href="' + fData.sandboxResetUrl + '" style="color:#81c784;font-weight:600;text-decoration:underline;">Click here to reset your password now (Direct Link) &rarr;</a></div>'
            : '';
          if (authModalInfo) {
            authModalInfo.innerHTML =
              '<div style="font-weight:600;display:flex;align-items:center;gap:6px;">' +
              '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path><polyline points="22,6 12,13 2,6"></polyline></svg>' +
              '<span>Reset link sent!</span></div>' +
              '<div style="font-size:12px;margin-top:4px;opacity:0.9;">If an account exists for ' + email + ', check your inbox. Can\'t find it? Please check your spam or junk folder.</div>' +
              fExtraLink;
            authModalInfo.hidden = false;
          }
        } catch (fErr) {
          if (authModalError) {
            authModalError.textContent = fErr.message || "Failed to send reset link.";
            authModalError.hidden = false;
          }
        } finally {
          if (authModalSubmitBtn) authModalSubmitBtn.disabled = false;
          if (authModalBtnText) authModalBtnText.textContent = "Send reset link";
        }
        return;
      }

      if (password.length < 8) {
        if (authModalError) {
          authModalError.textContent = "Password must be at least 8 characters long.";
          authModalError.hidden = false;
        }
        return;
      }

      if (authCurrentMode === "signup" && !turnstileToken) {
        if (authModalError) {
          authModalError.textContent = "Please complete the CAPTCHA challenge.";
          authModalError.hidden = false;
        }
        return;
      }

      if (authModalSubmitBtn) authModalSubmitBtn.disabled = true;
      if (authModalBtnText) authModalBtnText.textContent = authCurrentMode === "signup" ? "Creating account…" : "Signing in…";

      try {
        var endpoint = authCurrentMode === "signup" ? "/api/auth/signup" : "/api/auth/login";
        var payload = authCurrentMode === "signup"
          ? { email: email, password: password, firstName: firstName, lastName: lastName, newsletterOptIn: newsletter, turnstileToken: turnstileToken }
          : { email: email, password: password };

        var res = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });

        var data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Authentication failed.");
        }

        // Sessions are cookie-based, so there may be no token in the response.
        // Cache whatever we can and always continue into the app — otherwise the
        // visitor stays on the landing page until a manual refresh.
        if (data.token) set("empirica_token", data.token);
        if (data.user) set("empirica_user", JSON.stringify(data.user));
        window.location.replace(C.COURSES_URL || "/app/dashboard");
      } catch (err) {
        if (authModalError) {
          authModalError.textContent = err.message || "An unexpected error occurred.";
          authModalError.hidden = false;
        }
        if (authCurrentMode === "signup") resetTurnstile();
      } finally {
        if (authModalSubmitBtn) authModalSubmitBtn.disabled = false;
        if (authModalBtnText) authModalBtnText.textContent = authCurrentMode === "signup" ? "Create account" : "Sign in";
      }
    };
  }

  // Intercept all data-login and data-signup clicks
  $$("[data-login]").forEach(function (a) {
    a.href = "#login";
    a.onclick = function (e) {
      e.preventDefault();
      var d = $("#auth");
      if (d && typeof d.close === "function" && d.open) d.close();
      openAuthModal("login");
    };
  });

  $$("[data-signup]").forEach(function (a) {
    a.href = "#signup";
    a.onclick = function (e) {
      e.preventDefault();
      var d = $("#auth");
      if (d && typeof d.close === "function" && d.open) d.close();
      openAuthModal("signup");
    };
  });

  /* ==========================================================================
     2. Splash Intro Animation (Once per session, skippable, replayable)
     ========================================================================== */
  var intro = $("#intro");
  var word = $("#word");
  var skipBtn = $("#skip");
  var replayBtn = $("#replayIntro");
  var introTimer = null;
  var prefersReduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function runIntro() {
    if (!intro || !word) return;

    var text = "Empirica";
    word.innerHTML = text
      .split("")
      .map(function (c, i) {
        return '<span style="animation-delay:' + (0.9 + i * 0.07).toFixed(2) + 's">' + c + "</span>";
      })
      .join("");

    intro.style.display = "grid";
    intro.classList.remove("done");

    function endIntro() {
      if (introTimer) clearTimeout(introTimer);
      intro.classList.add("done");
      set("seen", "1", true);
      setTimeout(function () {
        intro.style.display = "none";
      }, 900);
    }

    introTimer = setTimeout(endIntro, 4300);

    if (skipBtn) {
      skipBtn.onclick = function () {
        endIntro();
      };
    }

    document.addEventListener("keydown", function onIntroKey(e) {
      if (e.key === "Escape" && !intro.classList.contains("done")) {
        endIntro();
        document.removeEventListener("keydown", onIntroKey);
      }
    });
  }

  var skipByQuery = window.location && window.location.search && window.location.search.indexOf("nointro") !== -1;
  if (intro) {
    if (prefersReduced || get("seen", true) || skipByQuery) {
      intro.style.display = "none";
      intro.classList.add("done");
    } else {
      runIntro();
    }
  }

  if (replayBtn && intro) {
    replayBtn.onclick = function () {
      runIntro();
    };
  }

  /* ==========================================================================
     3. Motion-Graphic Reel (Hero Stage with 15 Scenes)
     ========================================================================== */
  var S = [
    ["logo", "Welcome to Empirica", "Intro"],
    ["dna", "Biology, made visual", "IGCSE"],
    ["molecule", "Chemistry, bond by bond", "IGCSE"],
    ["atom", "Physics, in motion", "IGCSE"],
    ["equation", "Equations that finally click", "IGCSE"],
    ["cell", "How cells divide", "IGCSE"],
    ["book", "Every chapter, covered", "National"],
    ["chart", "Watch your progress grow", "National"],
    ["clock", "Revise against the clock", "National"],
    ["checklist", "Tick off every topic", "National"],
    ["breathe", "Pause. Breathe.", "Therapy"],
    ["chat", "One-to-one, just the two of you", "Therapy"],
    ["neurons", "Understand how you think", "Therapy"],
    ["waves", "Calm, one wave at a time", "Therapy"],
    ["plant", "Grow at your own pace", "Therapy"]
  ];

  var ia = $("#sa");
  var ib = $("#sb");
  var front = ia;
  var ri = 0;
  var rt = null;
  var rd = $("#reel");

  if (rd && ia && ib) {
    rd.innerHTML = "";
    S.forEach(function (s, i) {
      var b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-label", s[1]);
      b.onclick = function () { scene(i); };
      rd.appendChild(b);
    });

    function scene(i) {
      ri = (i + S.length) % S.length;
      var old = front;
      var nx = (front === ia ? ib : ia);
      nx.src = "img/scenes/" + S[ri][0] + ".svg";
      nx.classList.add("on");
      old.classList.remove("on");
      front = nx;

      setTimeout(function () {
        if (old !== front) old.removeAttribute("src");
      }, 1000);

      var cap = $("#cap");
      if (cap) {
        cap.innerHTML = "<b>" + S[ri][2] + "</b>" + S[ri][1];
      }

      $$("#reel button").forEach(function (b, j) {
        b.classList.toggle("on", j === ri);
      });

      clearTimeout(rt);
      rt = setTimeout(function () { scene(ri + 1); }, 5200);
    }

    scene(0);
  }

  /* ==========================================================================
     4. Choose Your Path (IGCSE, National, Psychotherapy)
     ========================================================================== */
  var soon = function (n, r, sc, t) {
    return {
      tab: n,
      name: n,
      role: r,
      av: t,
      bio: "Profile coming soon.",
      courses: [
        [n + " course", "Coming soon", "img/cover-ph.svg", "Course details coming soon.", null]
      ]
    };
  };

  /* Subject → motion-scene banner (matches the hero reel art) */
  var BANNER = {
    "Biology": "img/scenes/dna.svg",
    "Chemistry": "img/scenes/molecule.svg",
    "Physics": "img/scenes/atom.svg",
    "Maths": "img/scenes/equation.svg"
  };
  function banner(subject) {
    return BANNER[subject] || "img/cover-ph.svg";
  }

  var PATHS = [
    {
      id: "igcse",
      name: "IGCSE",
      sub: "International curriculum",
      scenes: ["dna", "molecule", "atom"],
      teachers: [
        {
          tab: "Dr. Mohamed Adel",
          name: "Dr. Mohamed Adel",
          role: "Biology & Chemistry · O Level and AS/A Level",
          av: "t1",
          bio: "A training psychiatrist with 8+ years of teaching experience. Dr. Adel breaks tough topics into clear, memorable steps, with concentrated revision before every exam.",
          courses: [
            ["Chemistry AS Oct/Nov 26", "Chemistry · AS Level", banner("Chemistry"), "Complete AS Chemistry course with exam-technique practice, aimed at the Oct/Nov 26 session.", "EGP 18,000"],
            ["Chemistry OL Oct/Nov 26", "Chemistry · O Level", banner("Chemistry"), "Full O Level Chemistry syllabus with concentrated revisions, aimed at the Oct/Nov 26 session.", "EGP 18,000"],
            ["IGCSE Biology OL", "Biology · O Level", banner("Biology"), "Biology OL course with Dr. Mohamed Adel, with concentrated revisions and crash sessions.", "EGP 19,000"]
          ]
        },
        {
          tab: "Dr. Eslam Emad",
          name: "Dr. Eslam Emad",
          role: "Biology · O Level and AS Level",
          av: "t2",
          bio: "Profile coming soon — a full description is on the way.",
          courses: [
            ["Biology AS Oct/Nov 26", "Biology · AS Level", banner("Biology"), "Complete AS Biology course aimed at the Oct/Nov 26 session.", "EGP 18,000"],
            ["Biology OL Oct/Nov 26", "Biology · O Level", banner("Biology"), "Full O Level Biology syllabus, aimed at the Oct/Nov 26 session.", "EGP 18,000"],
            ["IAES-Bio AS", "Biology · AS Level", banner("Biology"), "A free introductory Biology AS course — try it before you enroll.", "Free"]
          ]
        },
        {
          tab: "Eng. Omar Adel",
          name: "Eng. Omar Adel",
          role: "Physics · O Level",
          av: "t3",
          bio: "Profile coming soon — a full description is on the way.",
          courses: [
            ["Physics OL Oct/Nov 26", "Physics · O Level", banner("Physics"), "Full O Level Physics syllabus, aimed at the Oct/Nov 26 session.", "EGP 18,000"]
          ]
        }
      ]
    },
    {
      id: "national",
      name: "National",
      sub: "Egyptian curriculum",
      scenes: ["book", "chart", "clock"],
      teachers: [
        soon("Sample teacher", "Subject · Thanaweya Amma", "book", "t1"),
        soon("Science", "Science · National", "cell", "t2"),
        soon("Languages", "Arabic & English · National", "checklist", "t3")
      ]
    },
    {
      id: "therapy",
      name: "Psychotherapy",
      sub: "Online · 1-to-1 · private"
    }
  ];

  var cur = "igcse";
  var dlg = $("#dlg");
  var pt = $("#ptabs");

  if (pt) {
    pt.innerHTML = "";
    PATHS.forEach(function (p) {
      var b = document.createElement("button");
      b.className = "ptab";
      b.type = "button";
      b.setAttribute("role", "tab");
      b.dataset.id = p.id;
      b.innerHTML = "<b>" + p.name + "</b><span>" + p.sub + "</span>";
      b.onclick = function () { selectTab(p.id); };
      pt.appendChild(b);
    });
  }

  $$("a[data-tab]").forEach(function (a) {
    a.onclick = function (e) {
      e.preventDefault();
      selectTab(a.dataset.tab);
      var pathsEl = $("#paths");
      if (pathsEl) pathsEl.scrollIntoView({ behavior: "smooth" });
    };
  });

  function selectTab(id) {
    cur = id;
    $$(".ptab").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.id === id));
    });
    $$(".island-nav a[data-tab]").forEach(function (a) {
      a.classList.toggle("on", a.dataset.tab === id);
    });

    var p = PATHS.filter(function (x) { return x.id === id; })[0];
    var pane = $("#pane");
    if (!p || !pane) return;

    pane.style.animation = "none";
    void pane.offsetWidth;
    pane.style.animation = "";

    if (id === "therapy") {
      renderTherapy(pane);
      return;
    }

    pane.innerHTML =
      '<div class="strip">' +
        p.scenes.map(function (s) {
          return '<img src="img/scenes/' + s + '.svg" alt="" loading="lazy">';
        }).join("") +
      '</div>' +
      '<div class="tabs" id="tt"></div>' +
      '<div id="tp"></div>';

    var tt = $("#tt");
    p.teachers.forEach(function (t, i) {
      var b = document.createElement("button");
      b.className = "tab";
      b.type = "button";
      b.setAttribute("role", "tab");
      b.textContent = t.tab;
      b.onclick = function () { showTeacher(p, i); };
      tt.appendChild(b);
    });

    showTeacher(p, 0);
  }

  function showTeacher(p, i) {
    var t = p.teachers[i];
    if (!t) return;

    $$("#tt .tab").forEach(function (b, j) {
      b.setAttribute("aria-selected", String(j === i));
    });

    var tp = $("#tp");
    if (!tp) return;

    tp.innerHTML =
      '<div class="teacher">' +
        '<img src="img/' + t.av + '.svg" alt="' + t.name + '" width="96" height="96">' +
        '<div>' +
          '<h3>' + t.name + '</h3>' +
          '<p class="role">' + t.role + '</p>' +
          '<p>' + t.bio + '</p>' +
        '</div>' +
      '</div>' +
      '<div class="courses" id="cc"></div>';

    var cc = $("#cc");
    t.courses.forEach(function (c) {
      var d = document.createElement("div");
      d.className = "course";
      var isAvailable = Boolean(c[4]);

      d.innerHTML =
        '<div class="course-banner">' +
          '<img src="' + c[2] + '" alt="' + c[0] + '" loading="lazy">' +
          '<span class="banner-chip">' + c[1] + '</span>' +
        '</div>' +
        '<div class="course-body">' +
          '<h4>' + c[0] + '</h4>' +
          '<p>' + c[3] + '</p>' +
        '</div>' +
        '<div class="course-footer">' +
          '<button class="btn" type="button"' + (isAvailable ? "" : " disabled") + '>' +
            (isAvailable ? "View course" : "Coming soon") +
          '</button>' +
        '</div>';

      if (isAvailable) {
        var btnEl = d.querySelector(".course-footer button");
        btnEl.onclick = function () {
          var dTag = $("#dTag");
          var dTitle = $("#dTitle");
          var dText = $("#dText");
          var dPrice = $("#dPrice");
          var dGo = $("#dGo");

          if (dTag) dTag.textContent = c[1] + " · " + t.name;
          if (dTitle) dTitle.textContent = c[0];
          if (dText) dText.textContent = c[3];
          if (dPrice) dPrice.textContent = c[4] === "Free" ? "Free" : c[4];

          if (dlg) {
            if (typeof dlg.showModal === "function") {
              dlg.showModal();
            } else {
              dlg.setAttribute("open", "");
            }
          }
        };
      }

      cc.appendChild(d);
    });
  }

  var dClose = $("#dClose");
  if (dClose && dlg) {
    dClose.onclick = function () {
      if (typeof dlg.close === "function") {
        dlg.close();
      } else {
        dlg.removeAttribute("open");
      }
    };

    dlg.addEventListener("click", function (e) {
      if (e.target === dlg) {
        if (typeof dlg.close === "function") {
          dlg.close();
        } else {
          dlg.removeAttribute("open");
        }
      }
    });
  }

  /* Enrolling asks the visitor to sign up / log in first (Phase 3 will check real sessions) */
  var auth = $("#auth");
  var dGo = $("#dGo");

  function openAuth() {
    if (typeof dlg.close === "function" && dlg.open) dlg.close();
    else dlg.removeAttribute("open");
    openAuthModal("signup");
  }

  function closeAuth() {
    if (!auth) return;
    if (typeof auth.close === "function") auth.close();
    else auth.removeAttribute("open");
  }

  if (dGo) dGo.onclick = openAuth;

  var authClose = $("#authClose");
  if (authClose) authClose.onclick = closeAuth;
  if (auth) {
    auth.addEventListener("click", function (e) {
      if (e.target === auth) closeAuth();
    });
    auth.addEventListener("cancel", function (e) { e.preventDefault(); closeAuth(); });
  }

  /* ==========================================================================
     5. Psychotherapy Section (Therapists, Mood Check-in & Booking Modal)
     ========================================================================== */
  /* Psychotherapy is provided by Dr. Adil only (for now) */
  var THS = [
    {
      n: "Dr. Adil",
      role: "Psychiatrist & Psychotherapist",
      bio: "A training psychiatrist with 8+ years of teaching experience. Dr. Adil breaks tough topics into clear, memorable steps, with concentrated revision before every exam.",
      f: ["Exam stress", "Anxiety", "Burnout"],
      l: "Arabic · English",
      next: "Sun · 6:00 PM",
      av: "t1"
    }
  ];

  var MO = {
    "Stressed": ["Exam stress is one of the most common reasons students start. A session can help you build a calmer routine.", "Exam stress", "#e8a87c"],
    "Anxious": ["Feeling on edge is more common than you think. Talking it through can ease the pressure.", "Anxiety", "#c9a3ff"],
    "Low": ["Thank you for being honest. You don’t have to carry this alone.", "Low mood", "#8fb3ff"],
    "Overwhelmed": ["When everything piles up, a steady plan helps. Let’s sort it out together.", "Burnout", "#f9a8d4"],
    "Just curious": ["No pressure. An intro session is a gentle way to see how it feels.", "Study habits", "#9be8a8"]
  };

  function renderTherapy(pane) {
    pane.innerHTML =
      '<div class="th-hero">' +
        '<div>' +
          '<p class="eyebrow">Private · 1-to-1 · Confidential</p>' +
          '<h3>A calmer space to talk it through</h3>' +
          '<p class="muted">Check in with how you are feeling right now:</p>' +
          '<div class="moods" id="moods"></div>' +
          '<p class="mood-msg" id="mMsg">Pick a mood above to see how we can support you.</p>' +
        '</div>' +
        '<img src="img/scenes/breathe.svg" alt="Mindful breathing illustration">' +
      '</div>' +
      '<h3 class="sub">Three steps to your session</h3>' +
      '<ol class="steps">' +
        '<li><img src="img/scenes/chat.svg" alt=""><b>1</b><h3>Meet Dr. Adil</h3><p>See his focus and languages below.</p></li>' +
        '<li><img src="img/scenes/checklist.svg" alt=""><b>2</b><h3>Book a 1-to-1 video session</h3><p>Select a convenient day and time slot.</p></li>' +
        '<li><img src="img/scenes/waves.svg" alt=""><b>3</b><h3>Private &amp; confidential</h3><p>Only you and your therapist are present.</p></li>' +
      '</ol>' +
      '<h3 class="sub">Meet your therapist</h3>' +
      '<div class="courses" id="thc"></div>' +
      '<h3 class="sub">Private by design</h3>' +
      '<div class="privacy">' +
        '<div class="pv"><b>Confidential video</b><p>One-to-one calls. Students never see each other.</p></div>' +
        '<div class="pv"><b>No public names</b><p>Your details and profile stay private.</p></div>' +
        '<div class="pv"><b>Your own pace</b><p>Start with a single introductory session.</p></div>' +
      '</div>';

    var md = $("#moods");
    Object.keys(MO).forEach(function (k, i) {
      var b = document.createElement("button");
      b.className = "fchip";
      b.type = "button";
      b.textContent = k;
      b.onclick = function () {
        $$("#moods .fchip").forEach(function (x) { x.classList.remove("hit"); });
        b.classList.add("hit");
        $("#mMsg").textContent = MO[k][0];
        pane.querySelector(".th-hero").style.setProperty("--mc", MO[k][2]);
        var focus = MO[k][1];
        $$("#thc .tcard").forEach(function (card) {
          var hit = card.dataset.f.indexOf(focus) !== -1;
          card.style.borderColor = hit ? "var(--accent)" : "var(--line)";
        });
      };
      md.appendChild(b);
      if (i === 0) b.click();
    });

    var thc = $("#thc");
    THS.forEach(function (t) {
      var d = document.createElement("div");
      d.className = "tcard";
      d.dataset.f = t.f.join(",");
      d.innerHTML =
        '<div class="thead">' +
          '<img class="av" src="img/' + t.av + '.svg" alt="' + t.n + '">' +
          '<div><h4>' + t.n + '</h4><p class="muted">' + t.role + '</p></div>' +
        '</div>' +
        '<p class="tbio">' + t.bio + '</p>' +
        '<p class="chips">' + t.f.map(function (x) { return '<span class="fchip">' + x + '</span>'; }).join("") + '</p>' +
        '<p class="muted">' + t.l + '</p>' +
        '<p class="small">Next available: ' + t.next + '</p>' +
        '<button class="btn" type="button">Book intro session</button>';

      d.querySelector("button").onclick = function () { openBooking(t); };
      thc.appendChild(d);
    });
  }

  var bk = $("#bk");
  var bkClose = $("#bkClose");
  var bkGo = $("#bkGo");
  var bkT = null;
  var bkD = null;
  var bkTm = null;

  function openBooking(t) {
    bkT = t;
    bkD = null;
    bkTm = null;
    $("#bkName").textContent = "Session with " + t.n;
    $("#bkMsg").textContent = "";

    var days = ["Sun 2 Nov", "Mon 3 Nov", "Tue 4 Nov", "Wed 5 Nov"];
    var times = ["4:00 PM", "5:00 PM", "6:30 PM", "8:00 PM"];

    var bd = $("#bkDays");
    bd.innerHTML = "";
    days.forEach(function (d, i) {
      var b = document.createElement("button");
      b.className = "fchip slot";
      b.type = "button";
      b.textContent = d;
      b.onclick = function () {
        $$("#bkDays .fchip").forEach(function (x) { x.classList.remove("hit"); });
        b.classList.add("hit");
        bkD = d;
      };
      bd.appendChild(b);
      if (i === 0) b.click();
    });

    var bt = $("#bkTimes");
    bt.innerHTML = "";
    times.forEach(function (tm, i) {
      var b = document.createElement("button");
      b.className = "fchip slot";
      b.type = "button";
      b.textContent = tm;
      b.onclick = function () {
        $$("#bkTimes .fchip").forEach(function (x) { x.classList.remove("hit"); });
        b.classList.add("hit");
        bkTm = tm;
      };
      bt.appendChild(b);
      if (i === 0) b.click();
    });

    if (bk) {
      if (typeof bk.showModal === "function") {
        bk.showModal();
      } else {
        bk.setAttribute("open", "");
      }
    }
  }

  if (bkGo) {
    bkGo.onclick = function () {
      if (!bkD || !bkTm) {
        $("#bkMsg").textContent = "Please pick a day and time slot.";
        return;
      }
      $("#bkMsg").textContent = "Request received for " + bkD + " at " + bkTm + ". We will email you the private video link.";
      setTimeout(function () {
        if (bk) {
          if (typeof bk.close === "function") bk.close();
          else bk.removeAttribute("open");
        }
      }, 2200);
    };
  }

  if (bkClose && bk) {
    bkClose.onclick = function () {
      if (typeof bk.close === "function") bk.close();
      else bk.removeAttribute("open");
    };
    bk.addEventListener("click", function (e) {
      if (e.target === bk) {
        if (typeof bk.close === "function") bk.close();
        else bk.removeAttribute("open");
      }
    });
  }

  /* ==========================================================================
     6. FAQ & Rights Tabs
     ========================================================================== */
  function faqTab(w) {
    var isFaq = (w === "faq");
    var fFaq = $("#faq-faq");
    var fRights = $("#faq-rights");
    if (fFaq) fFaq.hidden = !isFaq;
    if (fRights) fRights.hidden = isFaq;

    $$("#faqtabs .tab").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.f === w));
    });
  }

  $$("#faqtabs .tab").forEach(function (b) {
    b.onclick = function () { faqTab(b.dataset.f); };
  });

  $$("[data-rights]").forEach(function (a) {
    a.onclick = function (e) {
      e.preventDefault();
      faqTab("rights");
      var faqEl = $("#faq");
      if (faqEl) faqEl.scrollIntoView({ behavior: "smooth" });
    };
  });

  /* ==========================================================================
     7. Scroll Story: Flying Logo + Chapters
     ========================================================================== */
  var CH = [
    {
      e: "Welcome",
      t: "One calm place to learn and grow.",
      b: "Empirica brings IGCSE and national-curriculum teachers, and private one-to-one therapy, into one comfortable space. Pick your teacher, learn at your own pace, and always know where you stand.",
      s: "logo",
      x: 1
    },
    {
      e: "IGCSE",
      t: "Learn from teachers who explain.",
      b: "Clear, self-paced courses with concentrated revision before the exam, with each teacher in their own space.",
      s: "dna",
      tab: "igcse",
      cta: "See IGCSE"
    },
    {
      e: "National",
      t: "Your national curriculum, covered.",
      b: "Every chapter in order, with a clear path from the first lesson to the final revision.",
      s: "book",
      tab: "national",
      cta: "See National"
    },
    {
      e: "Psychotherapy",
      t: "Talk to someone who listens.",
      b: "Private one-to-one video sessions, just you and your therapist. Calm, safe and at your pace.",
      s: "breathe",
      tab: "therapy",
      cta: "See Psychotherapy"
    },
    {
      e: "Private",
      t: "Nobody sees anybody else.",
      b: "Students never see each other in live classes, and no phone numbers or names are shown. You only ever see your teacher or therapist.",
      s: "chat"
    },
    {
      e: "Progress",
      t: "Know exactly where you stand.",
      b: "See what you have covered and what is left, so exam day holds no surprises.",
      s: "chart"
    }
  ];

  var CHN = CH.length;
  var fly = $("#fly");
  var rings = $("#rings");
  var slot = $("#slot");
  var story = $("#story");
  var stext = $("#stText");
  var rail = $("#rail");
  var ta = $("#ta");
  var tb = $("#tb");
  var tfront = ta;
  var chi = -1;
  var tick = false;
  var stackedStory = window.matchMedia("(max-width: 700px), (max-width: 900px) and (max-height: 840px)");

  if (story && stext && rail) {
    story.style.height = (100 + (CHN - 1) * 85) + "vh";
    stext.innerHTML = "";
    rail.innerHTML = "";

    CH.forEach(function (c, i) {
      var a = document.createElement("article");
      a.className = "ch";
      a.innerHTML =
        '<img class="ch-media" src="img/scenes/' + c.s + '.svg" alt="" loading="lazy">' +
        '<p class="eyebrow">' + c.e + '</p>' +
        '<h2>' + c.t + '</h2>' +
        '<p>' + c.b + '</p>' +
        (c.x ? '<p class="chips"><span class="fchip">IGCSE</span><span class="fchip">National</span><span class="fchip">Self-paced</span></p><p class="small">Make it yours</p><div class="swatches"></div>' : '') +
        (c.tab ? '<p><button class="btn" type="button" data-go="' + c.tab + '">' + c.cta + ' →</button></p>' : '');

      stext.appendChild(a);

      var d = document.createElement("button");
      d.type = "button";
      d.setAttribute("aria-label", c.e);
      d.onclick = function () {
        var top = story.getBoundingClientRect().top + window.scrollY;
        var rng = story.offsetHeight - window.innerHeight;
        window.scrollTo({ top: top + rng * (i + 0.5) / CHN, behavior: "smooth" });
      };
      rail.appendChild(d);
    });

    var sw = $(".swatches");
    if (sw) {
      sw.innerHTML = "";
      THEMES.forEach(function (t) {
        var b = document.createElement("button");
        b.type = "button";
        b.dataset.t = t[0];
        b.title = t[1];
        b.style.background = t[2];
        b.setAttribute("aria-label", t[1]);
        b.onclick = function () { setTheme(t[0]); };
        sw.appendChild(b);
      });
    }

    setTheme(document.documentElement.dataset.theme || "dark");

    $$("[data-go]").forEach(function (b) {
      b.onclick = function () {
        selectTab(b.dataset.go);
        var pathsEl = $("#paths");
        if (pathsEl) pathsEl.scrollIntoView({ behavior: "smooth" });
      };
    });

    function chapter(i) {
      if (i === chi || i < 0 || i >= CHN) return;
      chi = i;

      [].forEach.call(stext.children, function (a, j) {
        a.classList.toggle("on", j === i);
      });
      [].forEach.call(rail.children, function (b, j) {
        b.classList.toggle("on", j === i);
      });

      if (ta && tb) {
        var old = tfront;
        var nx = (tfront === ta ? tb : ta);
        nx.src = "img/scenes/" + CH[i].s + ".svg";
        nx.classList.add("on");
        old.classList.remove("on");
        tfront = nx;

        setTimeout(function () {
          if (old !== tfront) old.removeAttribute("src");
        }, 900);
      }
    }

    function frame() {
      tick = false;
      // Phones render the story as normal cards, so there is nothing to pin or fly.
      if (stackedStory.matches) return;
      var vh = window.innerHeight;
      var vw = window.innerWidth;
      var p = Math.min(1, window.scrollY / (vh * 0.8));
      var e = (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

      if (slot && fly && rings) {
        var r = slot.getBoundingClientRect();
        var big = r.width;
        var end = 46;
        var size = end + (big - end) * (1 - e);
        var x = r.left + ((vw - 16 - end) - r.left) * e;
        var y = r.top + (19 - r.top) * e;

        fly.style.transform = "translate(" + x + "px," + y + "px) scale(" + (size / 200) + ")";
        rings.style.opacity = Math.max(0, 1 - e * 1.6);
        fly.style.pointerEvents = (p > 0.95 ? "auto" : "none");
      }

      var sr = story.getBoundingClientRect();
      var rng = Math.max(1, story.offsetHeight - vh);
      var sp = Math.min(0.999, Math.max(0, -sr.top / rng));
      chapter(Math.floor(sp * CHN));
    }

    function req() {
      if (!tick) {
        tick = true;
        requestAnimationFrame(frame);
      }
    }

    window.addEventListener("scroll", req, { passive: true });
    window.addEventListener("resize", req);

    if (fly) {
      fly.onclick = function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    }

    chapter(0);
    frame();
  }

  /* ==========================================================================
     8. Scroll Reveal Observer
     ========================================================================== */
  var reveals = $$(".reveal");
  if ("IntersectionObserver" in window && !prefersReduced) {
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 }
    );

    reveals.forEach(function (el) {
      observer.observe(el);
    });
  } else {
    reveals.forEach(function (el) {
      el.classList.add("in");
    });
  }

  selectTab("igcse");
})();
