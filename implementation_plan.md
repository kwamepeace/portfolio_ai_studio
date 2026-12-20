# Portfolio + Life OS: PRD & Implementation Plan

## Table of Contents
1. [Product Requirements Document (PRD)](#1-product-requirements-document)
2. [Database Schema Plan](#2-database-schema-plan)
3. [Security Architecture Plan](#3-security-architecture-plan)
4. [Implementation & Phasing Plan](#4-implementation--phasing-plan)

---

## 1. Product Requirements Document

### 1.1 Project Overview

**Goal**: Migrate the existing Astro-based portfolio to **Next.js 16** (App Router, Turbopack), fix mobile responsiveness, and secretly embed a hidden, E2EE-protected **"Life OS" admin dashboard** for personal finance tracking, project management, journaling, and secure document storage — all built on free-tier services.

**User**: Elvis Ofori Nkrumah (sole admin user)

### 1.2 Recommended Free-Tier Tech Stack

| Layer | Technology | Free Tier |
|:------|:-----------|:----------|
| **Framework** | Next.js 16 (App Router + Turbopack) | Open source |
| **Hosting** | Vercel | 100 GB bandwidth, serverless functions |
| **Database** | Supabase (PostgreSQL) | 500 MB, 50K MAU auth, 1 GB storage |
| **Auth** | Supabase Auth (email/password) | 50K MAU |
| **File Storage** | Supabase Storage (encrypted at rest) | 1 GB |
| **Push Notifications** | OneSignal Web Push | 10K subscribers |
| **PWA** | next-pwa / Serwist | Open source |
| **E2EE** | Web Crypto API (AES-256-GCM + PBKDF2) | Browser-native |
| **Charts** | Recharts or Chart.js | Open source |
| **Icons** | Lucide React + Font Awesome | Open source |
| **Fonts** | Google Fonts (Inter, Outfit) | Free |

### 1.3 User Stories

#### Portfolio (Public)
| ID | Story | Priority |
|:---|:------|:---------|
| P-1 | As a visitor, I can view Elvis's portfolio on any device without horizontal scrolling | **P0** |
| P-2 | As a visitor, I see a sticky glassmorphic navbar that hides on scroll-down and shows on scroll-up | **P0** |
| P-3 | As a visitor, I can navigate between sections (Hero, About, Services, Skills, Projects, Timeline, Contact) | **P0** |
| P-4 | As a visitor, I cannot discover or access any admin routes | **P0** |

#### Life OS (Private Admin)
| ID | Story | Priority |
|:---|:------|:---------|
| L-1 | As the admin, I can log in via a hidden, non-discoverable route with email/password + master encryption password | **P0** |
| L-2 | As the admin, I can add daily transactions (date, type, source, amount, account) via a quick-add form | **P0** |
| L-3 | As the admin, I can view monthly cash flow charts (income vs expenses) auto-aggregated from the daily ledger | **P0** |
| L-4 | As the admin, I can track 3-tier investments (Local Stocks, Foreign Stocks, Crypto) with targets and progress % | **P0** |
| L-5 | As the admin, I can manage debts with part payments, auto-remaining calculations, and due dates | **P0** |
| L-6 | As the admin, I can see a Net Worth summary (Assets − Debts) | **P0** |
| L-7 | As the admin, I can store encrypted files (CV, IDs) and passwords in a Secure Vault | **P1** |
| L-8 | As the admin, I can manage daily tasks with completion tracking | **P1** |
| L-9 | As the admin, I can write encrypted journal entries | **P1** |
| L-10 | As the admin, I can manage contact info and log geolocation | **P2** |
| L-11 | As the admin, I can install the app as a PWA and receive push notifications | **P1** |
| L-12 | As the admin, I can view project roadmaps and manage future plans | **P2** |

### 1.4 Functional Requirements

#### FR-1: Portfolio Migration (Astro → Next.js 16)
- Convert all 6 Astro pages to Next.js App Router components (single-page with hash navigation)
- Preserve all existing CSS variables, glassmorphism, ambient orbs, scroll animations
- Global `layout.tsx` loads fonts, meta, favicon setup
- Contact form continues to POST to Formspree

#### FR-2: Mobile Responsiveness Fixes
- Eliminate ALL horizontal scrolling at every breakpoint (320px → 1440px+)
- `overflow-x: hidden` on `html` AND `body`
- All `min-width` grid columns use `min(320px, 100%)` instead of fixed `320px`/`340px`
- Hero badge repositioned to avoid overflow on small screens
- Ambient orbs clamped to viewport

#### FR-3: Glassmorphic Navbar with Hide/Show
- Sticky navbar with `backdrop-filter: blur(16px)` and semi-transparent background
- JavaScript: track `scrollY` delta → hide navbar on scroll-down, show on scroll-up
- CSS transition: `transform: translateY(-100%)` for smooth hide
- Mobile: full-width navbar with hamburger menu

#### FR-4: Finance Engine
- **Daily Ledger**: Date, Type (In/Out), Source/Purpose, Amount, Account (MoMo/Bank/Cash)
- **Monthly Aggregation**: Server-side SQL queries aggregate ledger by month for charts
- **3-Tier Investments**: separate tables for Local Stocks, Foreign Stocks, Crypto — each with current_price, shares, target, calculated progress
- **Debt Tracker**: Debts with part_payments array, auto-calculated remaining, due_date, paid status
- **Net Worth**: Computed view = (Total Investments + Cash/MoMo/Bank balances) − Total Outstanding Debts

#### FR-5: Secure Vault (E2EE)
- Files encrypted client-side before upload using AES-256-GCM
- Encryption key derived from master password via PBKDF2 (600K iterations)
- Encrypted blobs stored in Supabase Storage
- Metadata (filename, type, size, IV, salt) stored encrypted in the database
- Passwords stored as encrypted JSON blobs

#### FR-6: PWA & Push Notifications
- Service worker registration via `next-pwa` / Serwist
- Web app manifest with icons, theme color, display: standalone
- OneSignal integration for push notifications
- Notification triggers for: debt due dates, daily planner reminders

### 1.5 Non-Functional Requirements

| Requirement | Target |
|:------------|:-------|
| **Performance** | Lighthouse score ≥ 90 on all metrics |
| **Security** | Zero admin route leakage in public bundle |
| **Encryption** | AES-256-GCM with PBKDF2 key derivation |
| **Availability** | Vercel SLA (~99.99%) |
| **Data Budget** | Stay under 500 MB Supabase free tier |
| **Mobile** | No horizontal scroll on any device 320px+ |

---

## 2. Database Schema Plan

> [!IMPORTANT]
> This schema is designed to mirror your exact Finance.xlsx structure — daily ledger rows, local/foreign/crypto investments with targets, and debts with part payments.

### 2.1 Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ transactions : logs
    users ||--o{ investments : tracks
    users ||--o{ debts : owes
    users ||--o{ debt_payments : pays
    users ||--o{ vault_items : stores
    users ||--o{ tasks : creates
    users ||--o{ journal_entries : writes
    users ||--o{ contacts : manages
    users ||--o{ projects : plans

    debts ||--o{ debt_payments : receives

    transactions {
        uuid id PK
        uuid user_id FK
        date transaction_date
        text type "IN or OUT"
        text source_or_purpose
        decimal amount
        text account_type "momo | bank | cash"
        text encrypted_data "E2EE blob"
        timestamp created_at
    }

    investments {
        uuid id PK
        uuid user_id FK
        text asset_class "local_stock | foreign_stock | crypto"
        text symbol "MTN, GOOG, BTC"
        text exchange "optional, e.g. NYSE"
        text asset_name
        decimal current_price
        decimal shares_held
        decimal current_value "computed"
        decimal target_shares
        decimal progress_pct "computed"
        text notes
        text encrypted_data "E2EE blob"
        timestamp updated_at
    }

    debts {
        uuid id PK
        uuid user_id FK
        text source "Rent, Fees, MTN"
        decimal original_amount
        decimal amount_remaining "computed"
        decimal progress_pct "computed"
        date due_date
        boolean is_paid "auto from remaining=0"
        text direction "owe | lent"
        text counterparty "who owes/is owed"
        text encrypted_data
        timestamp created_at
    }

    debt_payments {
        uuid id PK
        uuid debt_id FK
        uuid user_id FK
        decimal amount
        date payment_date
        text note
        text encrypted_data
        timestamp created_at
    }

    vault_items {
        uuid id PK
        uuid user_id FK
        text item_type "file | password"
        text encrypted_name
        text encrypted_metadata "JSON: filename, size, type, iv, salt"
        text storage_path "for files"
        text encrypted_value "for passwords"
        timestamp created_at
    }

    tasks {
        uuid id PK
        uuid user_id FK
        date task_date
        text encrypted_title
        text encrypted_description
        text status "todo | in_progress | done"
        integer sort_order
        timestamp created_at
    }

    journal_entries {
        uuid id PK
        uuid user_id FK
        date entry_date
        text encrypted_content "E2EE blob"
        text encrypted_mood "optional"
        timestamp created_at
    }

    contacts {
        uuid id PK
        uuid user_id FK
        text encrypted_data "JSON: phone, email, location, etc."
        timestamp updated_at
    }

    projects {
        uuid id PK
        uuid user_id FK
        text encrypted_title
        text encrypted_description
        text status "active | planned | completed"
        text encrypted_roadmap "JSON"
        timestamp created_at
    }

    account_balances {
        uuid id PK
        uuid user_id FK
        text account_type "momo | bank | cash"
        decimal balance
        timestamp updated_at
    }
```

### 2.2 Key Design Decisions

1. **Dual-Layer Data**: Each record stores both plaintext operational fields (for server-side queries/aggregation) AND an `encrypted_data` blob for sensitive details. Non-sensitive operational data (amounts, dates) may exist unencrypted for aggregation queries, while names/sources/purposes are encrypted.

2. **Debt Part Payments**: Modeled as a separate `debt_payments` table (not an array column), enabling proper relational queries and automatic `amount_remaining` computation via SQL:
   ```sql
   -- View: debt with computed remaining
   SELECT d.*, 
     d.original_amount - COALESCE(SUM(dp.amount), 0) AS amount_remaining,
     (COALESCE(SUM(dp.amount), 0) / d.original_amount * 100) AS progress_pct
   FROM debts d
   LEFT JOIN debt_payments dp ON dp.debt_id = d.id
   GROUP BY d.id;
   ```

3. **Monthly Aggregation** (from daily ledger):
   ```sql
   SELECT
     DATE_TRUNC('month', transaction_date) AS month,
     SUM(CASE WHEN type = 'IN' THEN amount ELSE 0 END) AS total_in,
     SUM(CASE WHEN type = 'OUT' THEN amount ELSE 0 END) AS total_out,
     SUM(CASE WHEN type = 'IN' THEN amount ELSE -amount END) AS net
   FROM transactions
   WHERE user_id = $1
   GROUP BY DATE_TRUNC('month', transaction_date)
   ORDER BY month DESC;
   ```

4. **Net Worth Calculation**:
   ```
   Net Worth = Σ(investment.current_value) 
             + Σ(account_balances.balance)
             − Σ(debts.amount_remaining WHERE direction = 'owe')
             + Σ(debts.amount_remaining WHERE direction = 'lent')
   ```

### 2.3 Mapping from Finance.xlsx

| Excel Sheet | Database Table(s) | Notes |
|:------------|:-------------------|:------|
| `MONTHLY BUDGET` (cols A-H) | `transactions` | Each row = 1 transaction |
| `MONTHLY BUDGET` (col I) | `account_balances` | Computed running balance |
| `MONTHLY BUDGET` (cols K-L) | `debts` (direction='lent') | Lending entries |
| `MONTHLY BUDGET` (cols O-V) | `debts` + `debt_payments` | Debt tracking with part payments |
| `LOCAL STOCKS` | `investments` (asset_class='local_stock') | With targets/progress |
| `Watchlist` (Foreign) | `investments` (asset_class='foreign_stock') | With targets/progress |
| `CRYPTO` | `investments` (asset_class='crypto') | With targets/progress |
| `SUMMARY` | Computed view (no table) | Real-time calculation from above |

---

## 3. Security Architecture Plan

### 3.1 Threat Model

As a penetration tester, here are the attack vectors I've considered and how they are mitigated:

#### Attack Vector 1: Route Discovery
**Threat**: An attacker uses browser DevTools, sitemap.xml, robots.txt, or JavaScript bundle analysis to discover the admin route.

**Mitigations**:
- ❌ NO `/admin`, `/dashboard`, `/life-os` in the public route namespace
- ✅ Admin pages exist under a **randomized, non-guessable route segment**: `/gate/{UUID_SLUG}` (e.g., `/gate/k9x3m7...`)
- ✅ `robots.txt` explicitly disallows crawling of `/gate/`
- ✅ No `<a>` tags, sitemap entries, or client-side references to admin routes in the public portfolio
- ✅ Route segment stored as an **environment variable** (`NEXT_PUBLIC_GATE_SLUG`) — not hardcoded
- ✅ Admin pages use **dynamic `[slug]`** route segments to prevent static generation and bundle exposure
- ✅ Next.js `next.config.js` configured to exclude admin chunks from the public manifest

> [!CAUTION]
> The `NEXT_PUBLIC_GATE_SLUG` will be visible in the client bundle if used client-side. For maximum stealth, the slug check should happen server-side in a Server Component, redirecting to 404 for invalid slugs.

#### Attack Vector 2: Authentication Bypass
**Threat**: Attacker brute-forces the login or steals session tokens.

**Mitigations**:
- ✅ Supabase Auth with bcrypt-hashed passwords (server-side)
- ✅ **Rate limiting**: Custom middleware limits login attempts to 5/minute per IP
- ✅ **Session management**: Supabase JWT tokens with 1-hour expiry, refresh tokens with 7-day expiry
- ✅ **Server-side auth check**: Every admin API route and page validates the JWT server-side
- ✅ **CSRF protection**: SameSite cookies + Supabase PKCE flow
- ✅ **Single-user lockdown**: RLS policy `auth.uid() = '<your-specific-uuid>'` on ALL admin tables

#### Attack Vector 3: Database Breach
**Threat**: A Supabase data breach exposes raw financial data.

**Mitigations**:
- ✅ **End-to-End Encryption (E2EE)**: Sensitive fields encrypted client-side before being sent to Supabase
- ✅ Encryption: **AES-256-GCM** (authenticated encryption — tamper-proof)
- ✅ Key derivation: **PBKDF2** with 600,000 iterations, random salt per encryption operation
- ✅ Master password **never leaves the browser** — not stored in DB, not sent to server
- ✅ Even if Supabase is fully compromised, encrypted blobs are computationally infeasible to decrypt without the master password

#### Attack Vector 4: XSS / Injection
**Threat**: Attacker injects malicious scripts to steal session tokens or encryption keys.

**Mitigations**:
- ✅ React's built-in XSS protection (automatic output encoding)
- ✅ Content Security Policy (CSP) headers via `next.config.js`
- ✅ No `dangerouslySetInnerHTML` usage
- ✅ All user inputs sanitized before database insertion
- ✅ Supabase parameterized queries prevent SQL injection

#### Attack Vector 5: API Route Exposure
**Threat**: Attacker discovers and calls admin API routes directly.

**Mitigations**:
- ✅ All admin API routes under `/api/gate/[slug]/...` — slug must match env var
- ✅ Every API handler starts with `verifyAdminAuth(request)` middleware
- ✅ RLS (Row Level Security) on Supabase as a second layer — even if auth is bypassed, RLS blocks unauthorized reads
- ✅ API routes return generic 404 (not 401/403) for invalid requests to avoid information leakage

### 3.2 E2EE Encryption Flow

```mermaid
sequenceDiagram
    participant U as Browser
    participant SC as Server Component
    participant API as API Route
    participant DB as Supabase DB

    Note over U: User enters Master Password on login
    U->>U: PBKDF2(masterPassword, salt, 600K) → AES Key
    U->>U: Store AES Key in memory (sessionStorage, never persisted)
    
    Note over U: Writing Data (e.g., adding transaction)
    U->>U: AES-256-GCM encrypt(plaintext, key, iv)
    U->>API: POST {encrypted_data, iv, salt, operational_fields}
    API->>API: Verify JWT + Rate Limit
    API->>DB: INSERT encrypted record
    
    Note over U: Reading Data
    U->>API: GET /transactions
    API->>DB: SELECT (RLS enforced)
    DB->>API: {encrypted_data, iv, salt}
    API->>U: Return encrypted records
    U->>U: AES-256-GCM decrypt(ciphertext, key, iv)
    U->>U: Render plaintext in UI
```

### 3.3 Key Management

```
Master Password (user memory only)
       ↓
PBKDF2 (600K iterations, SHA-256, random 16-byte salt)
       ↓
256-bit AES Key (held in JS memory / sessionStorage)
       ↓
AES-256-GCM encrypt/decrypt (random 12-byte IV per operation)
       ↓
Ciphertext + IV + Salt → stored in Supabase
```

> [!WARNING]
> If the master password is lost, **ALL encrypted data is permanently unrecoverable**. There is no "forgot password" flow for E2EE. The user should maintain a secure offline backup of the master password.

### 3.4 Supabase Row Level Security (RLS)

```sql
-- Enable RLS on all admin tables
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

-- Policy: Only the specific admin user can read/write
CREATE POLICY "admin_only" ON transactions
  FOR ALL
  USING (auth.uid() = 'YOUR_ADMIN_UUID')
  WITH CHECK (auth.uid() = 'YOUR_ADMIN_UUID');

-- Repeat for: investments, debts, debt_payments, vault_items,
--             tasks, journal_entries, contacts, projects, account_balances
```

---

## 4. Implementation & Phasing Plan

### Phase 0: Project Bootstrap — Astro → Next.js Migration
**Duration**: ~2 hours

> [!IMPORTANT]
> The codebase is currently Astro with `.astro` components. We need a clean Next.js 16 App Router setup while preserving all content and styling.

#### Steps:
1. **Backup**: Copy current `src/`, `public/`, and `index.html` to `_backup_astro/`
2. **Initialize Next.js 16**: `npx -y create-next-app@latest ./nextjs-temp --typescript --no-tailwind --app --src-dir --no-eslint --no-import-alias`
3. **Merge**: Move Next.js scaffolding into the root project, preserving existing `public/` assets
4. **Migrate Components**: Convert `.astro` components → React `.tsx` components:
   - `Layout.astro` → `src/app/layout.tsx`
   - `Navbar.astro` → `src/components/Navbar.tsx`
   - `Hero.astro` → `src/components/Hero.tsx`
   - `Timeline.astro` → `src/components/Timeline.tsx`
   - `Footer.astro` → `src/components/Footer.tsx`
   - All page content (about, services, skills, projects, contact) → sections in `src/app/page.tsx`
5. **Migrate Styles**: Move `global.css` → `src/app/globals.css` (adjust imports)
6. **Migrate JS**: Convert `<script>` tags → React `useEffect` hooks and event handlers
7. **Test**: `npm run dev` and verify all sections render correctly

---

### Phase 1: Portfolio UI/UX Enhancements
**Duration**: ~3 hours

#### 1A. Mobile Responsiveness Fixes
- Add `overflow-x: hidden` to `html, body` in CSS
- Fix grid columns: `minmax(min(320px, 100%), 1fr)` instead of `minmax(320px, 1fr)`
- Clamp ambient orb sizes with `max-width: 100vw`
- Fix hero badge positioning on small screens
- Test on 320px, 375px, 414px, 768px, 1024px, 1440px

#### 1B. Glassmorphic Navbar with Hide/Show
- Implement scroll-direction detection in `useEffect`:
  ```tsx
  const [lastScrollY, setLastScrollY] = useState(0);
  const [hidden, setHidden] = useState(false);
  
  useEffect(() => {
    const handleScroll = () => {
      const currentY = window.scrollY;
      setHidden(currentY > lastScrollY && currentY > 100);
      setLastScrollY(currentY);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [lastScrollY]);
  ```
- Apply CSS class toggle: `transform: translateY(-100%)` when hidden

---

### Phase 2: Supabase Backend & Auth Setup
**Duration**: ~2 hours

1. **Install dependencies**: `@supabase/supabase-js`, `@supabase/ssr`
2. **Configure environment variables**:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://xxx.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=xxx
   SUPABASE_SERVICE_ROLE_KEY=xxx  # server-only
   NEXT_PUBLIC_GATE_SLUG=k9x3m7q2p8... # random 12-char slug
   ```
3. **Create Supabase client helpers**:
   - `src/utils/supabase/client.ts` (browser)
   - `src/utils/supabase/server.ts` (server components)
4. **Create database tables** (via Supabase SQL editor): All tables from Section 2
5. **Enable RLS** on all admin tables
6. **Create admin user** in Supabase Auth
7. **Create middleware** for admin route protection

---

### Phase 3: Admin Dashboard — Core Shell
**Duration**: ~3 hours

1. **Create hidden route structure**:
   ```
   src/app/gate/[slug]/
   ├── layout.tsx        # Auth wrapper + sidebar
   ├── page.tsx           # Dashboard overview (Net Worth, quick stats)
   ├── login/page.tsx     # Login form + master password
   ├── finance/
   │   ├── page.tsx       # Finance dashboard (charts)
   │   ├── ledger/page.tsx    # Daily transaction ledger
   │   ├── investments/page.tsx
   │   └── debts/page.tsx
   ├── vault/page.tsx
   ├── planner/page.tsx
   ├── journal/page.tsx
   ├── contacts/page.tsx
   └── projects/page.tsx
   ```

2. **Admin Layout**: Dark glassmorphic sidebar with nav icons, collapsible on mobile
3. **Slug Validation**: Server Component checks `params.slug === process.env.NEXT_PUBLIC_GATE_SLUG`; returns `notFound()` on mismatch
4. **Auth Guard**: Redirect unauthenticated users to login page

---

### Phase 4: Finance Tracker (Core Engine)
**Duration**: ~5 hours

#### 4A. Daily Transaction Ledger
- Quick-add form: Date picker, Type toggle (In/Out), Source/Purpose text, Amount, Account select
- Table view with sorting, filtering by month/account
- Running total calculations
- Bulk import: Script to migrate existing `Finance.xlsx` data

#### 4B. Monthly Charts
- Recharts bar chart: Income vs Expenses by month
- Donut chart: Spending by category
- Cash flow line chart: Running balance over time

#### 4C. Investment Portfolio
- 3-tab view: Local Stocks | Foreign Stocks | Crypto
- Table with: Symbol, Name, Price, Shares, Value, Target, Progress bar
- Total portfolio value with allocation donut chart

#### 4D. Debt & Lending Tracker
- Debt list with progress bars
- "Add Part Payment" modal
- Auto-computed remaining balance
- Due date countdown indicators

#### 4E. Net Worth Summary
- Hero card: Large net worth number
- Breakdown: Assets (investments + cash) vs Liabilities (debts)
- Trend line chart (monthly net worth snapshots)

---

### Phase 5: Secure Vault & Advanced Features
**Duration**: ~4 hours

1. **E2EE Utility Library**: `src/utils/encryption.ts`
   - `deriveKey(masterPassword, salt)` → CryptoKey
   - `encrypt(plaintext, key)` → {ciphertext, iv, salt}
   - `decrypt(ciphertext, key, iv)` → plaintext
   - `encryptFile(file, key)` → encrypted Blob

2. **Secure Vault UI**:
   - File upload with client-side encryption → Supabase Storage
   - Password manager with encrypted entries
   - Decrypt-on-demand with master password verification

3. **Daily Planner**: Kanban-style task board (Todo → In Progress → Done)
4. **Journal**: Rich text editor with per-entry encryption
5. **Personal CRM**: Contact info form + Geolocation API integration

---

### Phase 6: PWA & Push Notifications
**Duration**: ~2 hours

1. **PWA Setup**:
   - Install `@serwist/next` for service worker
   - Create `manifest.json` with app name, icons, colors
   - Register service worker in `layout.tsx`

2. **Push Notifications**:
   - OneSignal SDK integration
   - Notification triggers: debt due dates, daily planner reminders
   - Well-formatted notification templates

---

### Phase 7: Data Migration & Polish
**Duration**: ~2 hours

1. **Data Migration Script**: Parse `Finance.xlsx` → insert into Supabase tables
2. **Initial seed**: Migrate all existing transactions, investments, debts
3. **Final testing**: Cross-browser, cross-device
4. **Lighthouse audit**: Performance, Accessibility, SEO
5. **Deploy to Vercel**

---

### Phase 8: iOS-Inspired Light Mode Redesign
**Duration**: ~3 hours

**Goal**: Transform the current dark-mode-only portfolio into a premium iOS-inspired light mode, using actual off-white backgrounds and pure white cards with subtle shadows.

1. **Update CSS Variables (`globals.css`)**:
   - `--bg-dark` → `#f5f5f7` (iOS off-white background)
   - `--bg-card` → `#ffffff` (Pure white cards)
   - `--text-main` → `#1d1d1f` (Apple dark text)
   - `--text-muted` → `#86868b` (Apple secondary text)
   - `--border` → `rgba(0, 0, 0, 0.05)`
   - `--primary` → `#0071e3` (Apple blue, or keep existing teal)
2. **Card & Glassmorphism Adjustments**:
   - Update `.glass-card` to use subtle `box-shadow: 0 4px 20px rgba(0, 0, 0, 0.05)` instead of dark mode borders.
   - Adjust `.ambient-orb` opacity and colors to blend nicely with a white background (or remove them if a cleaner iOS look is preferred).
3. **Component Layout & Polish**:
   - Review each page (Hero, About, Projects, Services) to ensure text legibility against the new light background.
   - Update button styles (`.btn-primary`, `.btn-outline`) for the light theme.
   - Ensure the sticky navbar looks great with light glassmorphism.
4. **(Optional) Dark Mode Support**:
   - Wrap the original dark variables in a `.dark` class or `@media (prefers-color-scheme: dark)` to support both themes.

---

## User Review Required

> [!IMPORTANT]
> ### Decisions needing your input:
>
> 1. **Gate Slug**: I'll generate a random route slug for the admin portal (e.g., `/gate/k9x3m7q2p8`). Do you want to choose your own, or shall I generate one?
>
> 2. **Encryption Scope**: The plan uses a "hybrid" approach — operational numbers (amounts, dates) stay unencrypted for SQL aggregation, while text fields (sources, purposes, names) are encrypted. A "full E2EE" approach would encrypt everything but would prevent server-side aggregation (all charts computed client-side). **Which do you prefer?**
>    - **Option A**: Hybrid (faster queries, amounts visible in DB if breached)
>    - **Option B**: Full E2EE (all data encrypted, client-side computation only)
>
> 3. **Charts Library**: Recharts (React-native, declarative) vs Chart.js (more mature, canvas-based). I recommend **Recharts** for React integration. Agree?
>
> 4. **Skills Installation**: "anthropics/frontend-design" and "claude/code-review" are GitHub-level CI/CD integrations (Claude GitHub App), not local project dependencies. They are configured at the GitHub repository level via `/install-github-app`. Shall I set up the GitHub App configuration files (CLAUDE.md, workflow YAML) in your repo?
>
> 5. **Excel Data Migration**: Should I build an automated one-time migration script to import your `Finance.xlsx` data into Supabase, or do you prefer to start fresh?
>
> 6. **iOS Light Mode Colors**: For the iOS Light Mode redesign, do you want to switch the primary accent color to Apple Blue (`#0071e3`), or keep your existing cyan/purple gradient theme? Also, should we keep the ambient glowing orbs in the background, or remove them for a strictly clean, flat iOS look?

## Verification Plan

### Automated Tests
- `npm run build` — verify clean production build
- Lighthouse CI audit on portfolio pages
- Test admin routes return 404 for invalid slugs
- Test RLS policies block unauthorized access

### Manual Verification
- Mobile responsiveness testing on physical device (PWA install)
- Excel data migration accuracy check
- E2EE roundtrip: encrypt → store → retrieve → decrypt → verify match
- Push notification delivery test
