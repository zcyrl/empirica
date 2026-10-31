/* Point these at your existing website's real routes. */
window.EMPIRICA = {
  LOGIN_URL: "/app/login",
  SIGNUP_URL: "/app/signup",
  COURSES_URL: "/app/courses",   /* where logged-in users go, and where "Enroll now" sends people */
  CONTACT_URL: "#",
  /* Public Cloudflare Turnstile site key. Replace with the key from the
     Turnstile dashboard (safe to expose in the browser). */
  TURNSTILE_SITE_KEY: "0x4AAAAAAFubs6VVIjlkqOn7",
  /* Return true when the visitor is logged in. The session cookie itself is
     HttpOnly (invisible to JS), so the server also sets a non-sensitive
     `empr_hint` companion cookie that we check here.
     Logged-in users are redirected to COURSES_URL instead of seeing this landing page. */
  isLoggedIn: function () {
    try {
      return document.cookie.indexOf("empr_hint=1") !== -1;
    } catch (e) {
      return false;
    }
  }
};
