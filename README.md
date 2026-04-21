# CRM + Invoice SaaS

Multi-tenant B2B SaaS for Indian freelancers / agencies / SMBs.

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

- `apps/api` — Express API (modular monolith)
- `apps/web` — React SPA (Vite)
- `packages/db` — prisma migrations
- `packages/shared-types` — DTOs + Zod schemas shared FE/BE

## Docs

- `jira-stories.md` — epics and stories by phase
- `plan.md` — per-story implementation plan template
