# Deploy Empirica to the existing website

This zip is a static landing page. It replaces the **logged-out home page**; logged-in users are redirected to the existing app.

## 1. Point it at your real routes
Edit `js/config.js`:
```js
LOGIN_URL: "/login", SIGNUP_URL: "/register", COURSES_URL: "/courses",
isLoggedIn: function () { /* return true if the visitor has a session */ return false; }
```

## 2. Preview locally
```bash
unzip empirica-site.zip && cd empirica
python -m http.server 8000   # open http://localhost:8000
```

## 3. Deploy (pick what matches your hosting)
**Cloudflare Pages**
```bash
npx wrangler pages deploy . --project-name empirica
```
**Your own server (nginx)**: serve the folder for `/` only, and keep everything else going to the existing app:
```bash
rsync -av --delete ./ user@server:/var/www/empirica-landing/
```
```nginx
location = / { root /var/www/empirica-landing; try_files /index.html =404; }
location ~ ^/(css|js|img)/ { root /var/www/empirica-landing; }
```
(Make sure the existing app doesn't already use `/css`, `/js`, `/img`; if it does, rename the folders and update the paths.)

## 4. Prompt for your coding agent (OpenCode / Antigravity)
```text
I have an existing website (empirica-igcse.com) that I want to put a new landing page in front of.
The new landing page is the static site in this folder (index.html, css/, js/, img/).

Do this:
1. Inspect how the existing site is built and served (framework, routes, auth/session mechanism).
2. Serve this static site ONLY at "/" for visitors who are NOT logged in. Do not change /login,
   /register, /courses, checkout, or any API route.
3. Implement isLoggedIn() in js/config.js using the real session cookie/flag, and set LOGIN_URL,
   SIGNUP_URL, COURSES_URL and CONTACT_URL to the real routes. Logged-in users must land on /courses.
4. Make sure the asset paths (/css, /js, /img) don't clash with existing routes; rename if needed.
5. Make each course's "Enroll now" button go to the real course/enroll route.
6. Keep prices OUT of the course browse cards (they only appear after "View course").
7. Test: logged-out "/" shows the landing page and animated intro; logged-in "/" redirects;
   theme switcher works; mobile layout works; no existing route is broken.
8. Give me a rollback step (how to restore the old home page in one command).
Do not touch the database or payments.
```
