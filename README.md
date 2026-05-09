# CRM + Invoice SaaS

Multi-tenant B2B SaaS for Indian freelancers, agencies, and SMBs.

## Quick start

```bash
cp .env.example .env
npm install
npm run docker:up
npm run db:migrate
npm run api:dev   # http://localhost:4000
npm run web:dev   # http://localhost:5173
```

## Layout

- `apps/api` - Express API
- `apps/web` - React SPA (Vite)
- `packages/db` - Prisma schema and migrations
- `packages/shared-types` - shared DTOs and Zod schemas

## Production deploy

This repo can run as one Node service that serves:

- the SPA on `/`
- the API on `/api/*`
- Socket.IO on the same host

Recommended free-friendly setup:

1. Render Web Service for the app runtime.
2. Neon Postgres for the database.
3. `RABBITMQ_ENABLED=false` unless you also add a broker.

Build command:

```bash
npm install
npm run build
```

Start command:

```bash
npm run start:prod
```

Minimum env vars:

```bash
NODE_ENV=production
API_PORT=10000
APP_URL=https://<your-app>.onrender.com
API_URL=https://<your-app>.onrender.com/api
CORS_ORIGIN=https://<your-app>.onrender.com
DATABASE_URL=<your-postgres-connection-string>
JWT_ACCESS_SECRET=<strong-random-secret>
RABBITMQ_ENABLED=false
```

Optional env vars:

- `SMTP_*` for real email delivery
- `CLOUDINARY_*` for logo uploads
- `STRIPE_*` for payment links and webhooks
- `TWILIO_*` for SMS
- `PLATFORM_ADMIN_BOOTSTRAP_EMAIL` and `PLATFORM_ADMIN_BOOTSTRAP_PASSWORD` for first admin bootstrap

## Docs

- `jira-stories.md` - epics and stories by phase
- `plan.md` - implementation plan template
