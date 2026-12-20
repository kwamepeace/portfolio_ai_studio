# CLAUDE.md — Project Context for Claude GitHub App

## Project Overview
**Elvis Ofori Nkrumah — Portfolio + Life OS**

A Next.js 15 (App Router) portfolio site with a hidden, auth-gated dashboard ("Life OS") for personal finance tracking, project management, journaling, and document storage. The web UI is behind a secret slug; the native Android app is open to any account. Each user sees only their own data (RLS: `auth.uid() = user_id`).

## Tech Stack
- **Framework**: Next.js 15 with App Router + Turbopack
- **Language**: TypeScript (strict mode)
- **Database**: Supabase (PostgreSQL with RLS)
- **Auth**: Supabase Auth
- **Local cache encryption**: Web Crypto API (AES-256-GCM) over the IndexedDB mirror only
- **Charts**: Recharts
- **Icons**: Lucide React + Font Awesome 6
- **PWA**: @serwist/next
- **Push Notifications**: OneSignal

## Architecture
### Public Portfolio
- `/` — Hero, About, Services, Skills, Timeline (single-page scroll)
- `/projects` — Projects grid
- `/contact` — Contact form (Formspree)

### Admin Dashboard (Life OS)
- `/gate/[slug]/` — Hidden admin portal (slug stored in `GATE_SLUG` env var, server-only)
- Data is stored **in plaintext on Supabase**, protected by auth + RLS — not end-to-end encrypted.
  The `encrypted_data` columns hold plain JSON; the name is historical and misleading, so treat it
  as "the JSON payload column" and do not infer any guarantee from it.
- `src/lib/data/crypto.ts` encrypts the **local IndexedDB mirror** at rest, with a random data key in
  Capacitor Preferences (native) or localStorage (web). That protects a lost device, not the server.
- Aggregations/charts are computed client-side from the local mirror

## Security Rules
1. **Never** use `NEXT_PUBLIC_` prefix for the `GATE_SLUG` env var
2. Admin routes must always server-side validate `params.slug === process.env.GATE_SLUG`
3. All admin API routes return `404` for invalid/missing auth (not 401/403)
4. RLS policy on all Supabase tables: `auth.uid() = user_id` — this is the actual boundary
   protecting the data, so any new table must have it. Each user sees only their own rows
5. The service-role key reads through RLS. Keep it server-only; anything holding it can read
   everything, including vault contents
6. Real credentials do not belong in the vault while storage is plaintext — use a password manager

## Code Style
- Use TypeScript strict mode; no `any` types
- Server Components by default; `"use client"` only when needed
- Use `@/` path alias for `src/` imports
- CSS: global CSS classes (no Tailwind), CSS variables from `:root`
- Component files: PascalCase, page files: lowercase `page.tsx`

## Review Focus Areas
When reviewing PRs, please check:
1. No accidental exposure of `GATE_SLUG` or admin routes in client bundles
2. No new claim that server-side data is encrypted — it is not; say auth + RLS instead
3. RLS policies are enforced on all new Supabase tables
4. No horizontal scroll regressions on mobile (320px+)
5. Server Components vs Client Components boundary is correct
