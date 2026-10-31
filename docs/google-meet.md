# Google Meet for therapy sessions

Therapy sessions get a private Google Meet link after payment is confirmed. The link is stored encrypted at rest in D1 and released to the client 10 minutes before the session.

## How it works

1. A client submits a therapy request from **Psychotherapy**, including why they want a session, their goals, and preferred times.
2. The therapist confirms a date, duration, price, and payment instructions in **Therapy portal → Requests**.
3. The client marks the payment as sent.
4. The therapist confirms the payment in **Requests**. If no Meet link was pasted, the API exchanges `GOOGLE_REFRESH_TOKEN` for an access token and calls the Google Calendar API:

   ```text
   POST https://www.googleapis.com/calendar/v3/calendars/{calendarId}/events?conferenceDataVersion=1
   conferenceData.createRequest.conferenceSolutionKey.type = "hangoutsMeet"
   ```

5. The returned `hangoutLink` (or the `video` conference entry point) is encrypted with `TOKEN_ENC_KEY` and stored in `therapy_requests.meet_uri_enc`.
6. The Google Calendar event id is stored in `therapy_requests.google_event_id`.
7. The client sees the link only from 10 minutes before the session starts until it ends. The therapist can copy it at any time from **Upcoming Sessions**.

The event is marked private, has no attendees, and never includes the client's name or email. The therapist and client join the same Meet link from Empirica.

## Google Cloud setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create (or select) a project.
2. Enable **Google Calendar API** under *APIs & Services → Library*.
3. Configure the **OAuth consent screen**:
   - User type: **External** (or **Internal** for a Google Workspace organization).
   - Add the scope `https://www.googleapis.com/auth/calendar.events`.
   - While the app is in **Testing**, refresh tokens expire after 7 days. Publish the app or use an Internal app for long-lived tokens.
4. Create credentials: *APIs & Services → Credentials → Create credentials → OAuth client ID*.
   - Application type: **Web application**.
   - Authorized redirect URI: `https://developers.google.com/oauthplayground`.
5. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground/):
   - Click the gear icon, enable **Use your own OAuth credentials**, and enter the client ID and secret.
   - In Step 1, select **Calendar API v3** and the scope `https://www.googleapis.com/auth/calendar.events`.
   - Authorize, then exchange the authorization code for tokens in Step 2.
   - Copy the **refresh token**.

## Cloudflare configuration

Set the secrets on the Pages project:

```bash
npx wrangler pages secret put GOOGLE_CLIENT_ID --project-name empirica
npx wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name empirica
npx wrangler pages secret put GOOGLE_REFRESH_TOKEN --project-name empirica
```

Optional values can be added to `wrangler.jsonc` under `vars` or set as secrets:

| Name | Default | Purpose |
| --- | --- | --- |
| `GOOGLE_CALENDAR_ID` | `primary` | Calendar that hosts the Meet events. Use the calendar's id (often its email address) for a shared clinic calendar. |
| `GOOGLE_MEET_TIMEZONE` | `Africa/Cairo` | IANA timezone used for the calendar event start/end. |
| `TOKEN_ENC_KEY` | — | 64 hex characters (32 bytes). Required to store Meet links. |

For local development, put the same values in `.dev.vars`.

## Database migration

Fresh databases already have the tables and columns. For an existing database, apply the migrations before deploying:

```bash
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-10-31-therapy-google-meet.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-10-31-therapy-google-meet.sql
npx wrangler d1 execute empirica --local  --file=server/migrations/2026-11-01-therapy-requests.sql
npx wrangler d1 execute empirica --remote --file=server/migrations/2026-11-01-therapy-requests.sql
```

## Behaviour and fallbacks

- **Automatic creation** happens when the therapist confirms payment and the Google secrets are configured.
- **Manual link**: a therapist can paste a `https://meet.google.com/…` link while confirming payment; it is validated and stored encrypted.
- **No Google configuration**: the therapist must paste a Meet link to confirm payment; otherwise the API returns a clear error.
- **Payment first**: no Meet link is generated until the therapist confirms payment.
- **Encryption missing**: confirming payment with a link fails with a clear error instead of silently dropping the link.
- **Google API failure**: payment confirmation fails with a 502 and the request stays in payment review, so the therapist can retry or paste a link.
- **Privacy**: the calendar event is private, has no attendees, and never includes the client's name or email.

## Manual test checklist

1. Submit a therapy request as a client.
2. Confirm the request as the therapist with a date, duration, price, and payment instructions.
3. Mark the payment as sent as the client.
4. Confirm the payment as the therapist with the Meet link field blank and Google configured.
5. Confirm the Meet link appears in **Upcoming Sessions** and the calendar event exists in Google Calendar.
6. Confirm the client sees the link only from 10 minutes before the session.
7. Repeat with Google Meet disconnected and paste a manual link.
8. Submit an invalid Meet URL and confirm the API rejects it.
