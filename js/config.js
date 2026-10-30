/* Point these at your existing website's real routes. */
window.EMPIRICA = {
  LOGIN_URL: "/login",
  SIGNUP_URL: "/register",
  COURSES_URL: "/courses",      /* where logged-in users go, and where "Enroll now" sends people */
  CONTACT_URL: "#",
  /* Return true when the visitor is logged in (read your real session cookie / flag here).
     Logged-in users are redirected to COURSES_URL instead of seeing this landing page. */
  isLoggedIn: function () { return false; }
};
