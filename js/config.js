/* Point these at your existing website's real routes. */
window.EMPIRICA = {
  LOGIN_URL: "/app/login",
  SIGNUP_URL: "/app/signup",
  COURSES_URL: "/app/courses",   /* where logged-in users go, and where "Enroll now" sends people */
  CONTACT_URL: "#",
  /* Return true when the visitor is logged in (read your real session cookie / flag here).
     Logged-in users are redirected to COURSES_URL instead of seeing this landing page. */
  isLoggedIn: function () {
    try {
      return document.cookie.indexOf("empr_session=") !== -1;
    } catch (e) {
      return false;
    }
  }
};
