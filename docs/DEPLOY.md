# Deploying Empirica

This file used to describe the old static landing-page zip. The current app is
a Cloudflare Pages project: the landing page is served at `/`, the React SPA at
`/app`, and the API from Pages Functions under `/api`.

Use the README for the current setup:

- Database migrations: [README §Database](README.md#database)
- Build and deploy: [README §Build and deploy](README.md#build-and-deploy)
- Secrets and environment variables: [README §Environment variables](README.md#environment-variables)

## Before deploying

```bash
npm test
npm run typecheck:api
npm run build
```

Then deploy:

```bash
npx wrangler pages deploy dist --project-name empirica
```

Smoke test `/`, `/app/login`, `/app/signup`, and `/api/auth/me` (it should
return 401 when signed out).

## Rollback

Cloudflare dashboard → Pages → `empirica` → Deployments → choose the previous
production deployment → **Rollback**. Database migrations are additive, so an
older deployment still starts; roll back the code first, then the data if
needed.
