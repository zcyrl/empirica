# DeepTutor — frontend, multi-user, and security

`[source]` unless labelled otherwise. Pinned commit `f7aed07` (v1.7.1).

## Frontend

The Web app is Next.js 16 / React 19 in `web/`. It is a separate package from
the Python core and talks to the FastAPI backend over HTTP and WebSocket.

### Route groups

`web/app/` uses Next.js route groups:

| Group | Example routes | Purpose |
| --- | --- | --- |
| `(workspace)` | `/chat`, `/chat/[sessionId]`, `/learning`, `/learning/books`, `/learning/mastery`, `/learning/reading`, `/partners`, `/calendar`, `/kanban`, `/co-writer` | The learning workspace. |
| `(utility)` | `/agents`, `/knowledge-bases`, `/memory`, `/notebooks`, `/personalization`, `/profile`, `/space`, `/settings/progress` | Account-level resources and tools. |
| `(settings)` | `/settings`, `/settings/[section]` | One control plane for providers, models, tools, memory, knowledge, runtime. |
| `(auth)` | `/login`, `/register` | Authentication. |
| `(admin)` | `/admin/users` | User administration. |
| root | `/handoff`, `/session-handoff` | Device/session handoff. |

The API has a thin Next.js layer: `web/app/api/` only exposes knowledge-base
upload routes; everything else is proxied to the Python backend via
`web/proxy.ts` and the `DEEPTUTOR_API_BASE_URL` resolution described in
`.env.example`.

### Component and feature map

`web/components/` is organized by product area: `chat`, `learning`, `knowledge`,
`memory`, `notebook`, `partners`, `quiz`, `reading`, `research`, `settings`,
`sidebar`, `tasks`, `video-lesson`, `visualize`, `workspaces`, `auth`, `common`,
`ui`.

`web/features/` holds cross-component logic: `chat` (runtime provider/state
adapter), `capabilities`, `knowledge`, `memory`, `multi-user`, `settings`,
`tasks`, `calendar`, `runtime-status`, `ui-layout`, `co-writer`, `notes`.

`web/contracts/` holds generated and hand-written types shared with the backend.

### Frontend lessons for Empo

- **One chat runtime provider.** `web/features/chat/ChatRuntimeProvider.tsx`
  and `ChatStateAdapter.tsx` keep streaming state in one place, not in every
  message component.
- **Capability catalog is data.** The UI asks the backend which capabilities
  exist and whether they are available; it does not hard-code the list.
- **Settings is one navigator.** Providers, models, tools, memory, knowledge,
  and runtime status are separate pages under one searchable shell.
- **Citations and sources are first-class UI.** Research, reading, and chat all
  render source cards, not just a footnote.
- **Progress is visible.** Stage events become a trace panel, not a spinner.

## Multi-user layer

DeepTutor runs **single-user by default**. Authentication is off until enabled
in `data/user/settings/auth.json`. When enabled, one `data/` tree hosts an
admin workspace, isolated per-user workspaces, and partner workspaces:

```
data/
├── user/                    # Admin workspace + global settings
├── users/<uid>/             # Per-user scope
├── partners/<id>/workspace/ # Partner (synthetic-user) scope
├── cli-apps/                # Installed CLI apps (read-only in sandbox)
└── system/                  # auth, grants, audit, user-secrets/<owner>
```

### Roles and presets

`deeptutor/multi_user/models.py`:

- Roles: `admin`, `teacher`, `student`, `user`. Only `admin` elevates; an
  unknown role degrades to the default (least privilege).
- Account presets: `standard`, `learner`, `custom`. A preset is not a role; it
  configures a normal user (for example, a learner locks learning capabilities
  and material policy).
- `CurrentUser` carries `id`, `username`, `role`, and `scope`.
- `UserScope` is the isolation boundary; `cache_key` includes the resolved root.

### Identity and auth

`deeptutor/multi_user/identity.py`:

- Users live in `system/auth/users.json`; the secret is in
  `system/auth/auth_secret`.
- The first registered user becomes admin.
- A bootstrap admin can come from `auth.json` (`username` + `password_hash`).
- Writes to the users file are serialized with a thread lock; the comment
  explicitly warns that multi-worker deployments still race and should use an
  external store (for example PocketBase).
- Roles and learner profiles are normalized on read.
- Legacy `data/user/auth_users.json` is migrated.

`deeptutor/api/routers/auth.py`:

- Cookie name `dt_token`; `SameSite=None` when secure, `Lax` in local dev.
- Login, logout, status, registration, profile, avatar, learner profile,
  device credentials, session handoff.
- First-user promotion and role changes.
- `SameSite=None` requires HTTPS; local dev falls back.

### Grants and access control

`deeptutor/multi_user/` contains:

- `grants.py` — per-user grants.
- `model_access.py`, `knowledge_access.py`, `skill_access.py`,
  `tool_access.py`, `partner_access.py` — scoped access.
- `book_access.py`, `book_permission.py` — shared-book permissions.
- `learning_access.py`, `learner_profile.py` — learner policy.
- `device_credentials.py` — revocable device credentials with expiry/limits.
- `guardians.py` — guardian relationships.
- `audit.py` — admin action and usage audit.
- `paths.py` — per-user path service.
- `session_handoff.py` — short-lived host-bound handoff for a public origin.

The pattern: **authorization is a scoped adapter around the resource, not a
check inside the model prompt.** The router declares `public`,
`authenticated`, `learning`, or `admin`; the adapter resolves the user's
allowed models, KBs, skills, tools, partners, and books.

### Caveats the source states

- PocketBase is a single-user integration; keep it blank for multi-user unless
  an external user store is wired.
- Multi-worker user-file writes still race; use an external store at scale.
- `private_login_hosts` depends on the ingress preserving the `Host` header and
  rejecting a private host on the public ingress.
- The backend accepts frontend-host assertions only from loopback by default;
  set `AUTH_TRUSTED_FRONTEND_PROXY_IPS` for another container/host.

## Sandbox and execution

`deeptutor/services/sandbox/`:

- Pluggable isolation backends and a per-user quota.
- `ExecRequest`, `ExecResult`, `IsolationLevel`, `Mount`, `ResourceLimits`.
- `sandbox_allow_subprocess` defaults to true so document-generation skills
  work; a stronger backend (runner sidecar / bubblewrap) takes precedence when
  available.
- CLI apps are mounted read-only into the sandbox.

Empo should **not** expose code execution in the pilot. If it ever does, the
sandbox is the model to study, not a feature to switch on.

## Request guard

`deeptutor/api/security_guard.py`:

- Opt-in `fastapi-guard` middleware, disabled by default.
- Rate limit, IP allow/deny, ban list, path/query/header pattern scanning.
- Does not read request bodies (prompts/documents are free text).
- Does not touch WebSocket handshakes.
- Process-local counters; no Redis; no CORS/security headers (DeepTutor owns
  those).
- `ssrf` detection is disabled because browser Referer headers with localhost
  caused false positives.

For Empo, use Cloudflare's WAF/rate limits at the edge and a small per-user
quota in D1. The in-process guard is a second line, not the first.

## Secrets

- `system/user-secrets/<owner>/private/` holds OAuth tokens (for example,
  OpenAI Codex) outside the exec sandbox tree.
- `utils/secret_files.py` enforces private directories/files.
- Provider keys are stored in settings; the README says API keys never pass
  through the model.
- `.env` in the project root is intentionally ignored; runtime settings live in
  `data/user/settings/*.json`.

## What Empo should reuse conceptually

- A role model with least-privilege degradation.
- Per-resource access adapters (model, KB, skill, tool, partner).
- A per-user path/tenant service resolved once at the boundary.
- Audit records for admin actions and usage.
- A sandbox boundary for any code execution (not in the pilot).
- A private secret store, never model-visible.

## What Empo should not copy

- File-based users and grants. Empirica already has D1 users, sessions, and
  roles; use them.
- The `teacher`/`student` roles as-is. Empirica's roles are different; map
  explicitly.
- PocketBase.
- The session handoff flow. It exists for split private/public origins; Empo
  starts on one origin.
- The in-process security guard as the primary rate limiter.

## Open questions

- `[unknown]` Should a teacher see full student transcripts? Default is no;
  confirm with the pilot teacher and a legal review.
- `[unknown]` Does Empirica's existing session cookie work for the AI service,
  or does it need a short-lived signed token? Prefer the token to avoid sharing
  the cookie with a second origin.
- `[inference]` Reusing D1 roles and adding an `ai_entitlements` table is
  simpler and safer than mirroring DeepTutor's multi-user layer.
