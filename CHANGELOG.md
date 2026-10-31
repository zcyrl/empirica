# Changelog

## 1.3.0 — 2026-10-31

### Live classroom

- Added teacher-approved waiting rooms. Students request access, see teacher presence, and cannot connect until a teacher accepts.
- Added teacher Accept/Decline controls in the Attendees drawer.
- Added direct-token bypass protection; a student cannot obtain a LiveKit token without an approved request.
- Added the single-speaker side room for microphone approval, keeping students hidden from one another while allowing the teacher to hear the approved student.
- Added hand raising, remote mute, microphone permission grant/revoke, screen sharing, camera/microphone controls, and end-class handling.
- Added device permission error messages and retry actions.
- Added the iPad RTMP/Ingress screen-share fallback with stream-key setup instructions.

### Administration

- Added a Courses & Teachers tab in the Admin Center.
- Added per-course and bulk course reassignment to teacher rooms.
- Added teacher usage counts and plan details in the existing admin drawer.

### Platform

- Added `live_join_requests` to the D1 schema.
- Moved the Resend API token out of the repository and into a Cloudflare secret.
- Updated `Permissions-Policy` so camera, microphone, display capture, autoplay, and fullscreen work in production.
- Split the LiveKit frontend code out of the main bundle with route-level lazy loading.
- Rewrote the project README with setup, architecture, and security guidance.

## 1.2.0

- Unified authentication window with sign-in, sign-up, magic links, and password reset.
- Resend announcements and subscriber preferences.
- Redesigned profile settings, avatar/banner uploads, data export, and account deletion.
- Course teacher avatar synchronization.
- Feedback portal with categories, target routing, upvotes, and status tracking.
- Theme toggle updates.
