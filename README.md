# 1CH ATLAS

**1CH ATLAS** is 1CloudHub's governed enterprise knowledge and sales-enablement platform. It gives Sales, Presales, Delivery, and Admin teams a single source of truth for approved decks, case studies, technical documents, templates, and people profiles — pairing role-based content governance and verification workflows with hybrid AI-assisted search, streaming Q&A, in-document annotations, and verbatim PowerPoint deck assembly from approved source slides.

## Documentation Suite

This `README.md` covers the project overview, repository layout, RBAC summary, and local setup instructions. Deep-dive architecture and engineering references live under `docs/`:

| Document | Contents |
| --- | --- |
| **[docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md)** | End-to-end system architecture, high-level Mermaid diagram, security & auth design, deployment runtime, and verified gaps |
| **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** | Component architecture diagram, frontend-to-backend/API screen mapping, Express middleware pipeline, and testing architecture |
| **[docs/DATABASE_DESIGN.md](docs/DATABASE_DESIGN.md)** | Complete PostgreSQL + Drizzle ORM schema (23 tables), Mermaid ERD, keys/constraints, `org_settings` JSONB buckets, and migration guide |
| **[docs/DATA_FLOWS.md](docs/DATA_FLOWS.md)** | Mermaid sequence & flow diagrams for Auth/SSO, Upload & Governance, Hybrid Search/RAG SSE, Connectors/Webhooks, Deck Assembly, and Viewing |
| **[docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)** | External integrations (PostgreSQL, Gemini AI, Firebase/Google Drive/Gmail, Microsoft Entra ID & Graph, OnlyOffice, Slack, Confluence, Jira, Notion, Dropbox) |
| **[docs/CODE_REFERENCE.md](docs/CODE_REFERENCE.md)** | Exhaustive module-by-module export and Express API endpoint catalog |

---

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Folder-by-Folder Breakdown](#folder-by-folder-breakdown)
- [Data Model](#data-model)
- [Roles & Permissions (RBAC)](#roles--permissions-rbac)
- [Setup & Run Instructions](#setup--run-instructions)
  - [Prerequisites](#prerequisites)
  - [Step-by-Step Local Setup](#step-by-step-local-setup)
  - [Environment Variables Reference](#environment-variables-reference)
  - [Additional npm Scripts](#additional-npm-scripts)
  - [Third-Party Services](#third-party-services)
- [Known Limitations & Technical Debt](#known-limitations--technical-debt)

---

## Key Features

Every feature below is implemented in the current codebase:

- **Public Marketing Landing Page (`src/components/`)** — Pre-login showcase aligned to 1CloudHub's 7 connected tools (Outlook, SharePoint, OneDrive, Teams, Slack, Jira, Confluence) with hero, capabilities, coverage, graph intelligence preview, trusted partners, use cases, direct Navbar module links into workspace screens, and **Sign in** / **IT Support** actions.
- **Governed Knowledge Library & Search** — Hybrid lexical + semantic embedding search (`rankSearchResults` + Gemini embeddings), streaming AI search overview (SSE), filters by source/category/department/service line/status, duplicate detection, and RBAC visibility filtering.
- **AI Assistant & Document Q&A (SSE Streaming)** — Persistent multi-session chat backed by PostgreSQL (`chat_sessions`, `chat_messages`), grounded RAG answers with inline clickable source citations, whole-document streaming summaries, reusable prompt library with sharing (`prompt_sharing_v1`), and custom AI Apps (`custom_apps`).
- **Assemble Deck (Verbatim PPTX Compiler)** — Multi-deck slide planner and OOXML compiler (`src/lib/pptxCompiler.ts`, `src/utils/deckAssembly.ts`) that inspects uploaded `.pptx` decks, scores candidate slides, checks governance eligibility and staleness, detects topic gaps, supports saved drafts and bookmarks, performs **side-by-side slide diffing** when source decks update (`SlideDiffModal`), and compiles downloadable `.pptx` files persisted in PostgreSQL (`assembled_decks`).
- **In-Document Preview & Annotations** — Client-side viewers for PPTX, PDF, DOCX, XLSX/CSV, and Markdown/text (`RealDocViewer`), plus **page/slide-anchored annotation threads with `@mentions`, reply threads, and resolve/reopen status** (`DocumentAnnotationsPanel`).
- **Content Governance & Verification Lifecycle** — Full document lifecycle (`draft` → `in_review` → `approved` → `archived`), version history with restore and comparison (`VersionCompareView`), localization requests, quarterly review staleness tracking (`StalenessBadge`), bulk governance actions, verification queue, and automated staleness reminders.
- **Collections, Deal Kits & Org Directory** — Pinned/nested collections (`collections`, `collection_items`), shareable stage/audience Deal Kits (`deal_kits`), and a validated 1CloudHub organization chart (`org_directory`, `DirectoryHub`) separate from RBAC login accounts.
- **Global Command Palette (`⌘K` / `Ctrl+K`)** — Keyboard-driven launcher (`CommandPalette`) for quick navigation, actions, documents, collections, and people search across the workspace.
- **Insights / Analytics & Admin Hub** — Search/usage/governance KPI analytics (`AnalyticsDashboard`, CSV export), user lifecycle management (invite, bulk invite, role assignment, pending approval queue, deactivate/delete), category taxonomy, rollout milestones, and audit logging.
- **Enterprise Connectors & Real-Time Sync Framework** — Configuration, custom ingestion scopes (including site-level or `*` wildcard matching), real-time webhook endpoints (`/api/webhooks/microsoft-graph`, `/api/webhooks/slack`, `/api/webhooks/jira`, `/api/webhooks/confluence`), incremental delta pagination & recovery, sync logs, and legacy migration triage for Microsoft 365 (SharePoint, OneDrive, Teams, Outlook), Slack, Confluence, Jira, Notion, Dropbox, and Figma.
- **Live Browser-Direct Google Drive & Gmail Connectors (OAuth + CRUD)** — One-click Firebase Google sign-in panels (`GoogleDriveLivePanel`, `GmailLivePanel`) with in-memory browser tokens, direct REST calls to Google Drive v3 and Gmail v1, live CRUD actions with confirmation dialogs, and server-side indexing into ATLAS Search (`/api/app/google-drive/*`, `/api/app/gmail/*`).
- **Authentication & Onboarding** — Persona JWT login with same-origin enforcement (4h access / 7d refresh cookies), optional non-production Demo Admin login, Microsoft Entra ID OAuth 2.0 + PKCE SSO (`/api/auth/microsoft/*` and `/auth/callback`), Firebase Auth client/admin support, and first-login onboarding screens for pending/deactivated accounts.

---

## Tech Stack

Read directly from `package.json`, `vite.config.ts`, `tsconfig.json`, and source imports:

| Layer | Technology |
| --- | --- |
| **Frontend** | React `19.0.1`, Vite `8.3.0`, TypeScript `7.0.2`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`) |
| **UI & Motion** | `lucide-react`, `motion`, `recharts`, `three`, `lottie-web` |
| **Document Parsing & Viewing** | `pdfjs-dist`, `docx-preview`, `mammoth`, `xlsx`, `jszip`, `@meshesha/pptxjs`, `pptxjs`, `jquery` |
| **Backend / API** | Node.js, Express `4.21.2` (`server.ts`, run via `tsx server.ts`), `multer` (multipart uploads), `dotenv` |
| **Database & ORM** | PostgreSQL (`pg`), Drizzle ORM `0.45.4`, `drizzle-kit` `0.31.11` |
| **Auth** | Custom JWT persona/refresh sessions (`jsonwebtoken`), Microsoft Entra ID OAuth 2.0 (PKCE), Firebase Auth & `firebase-admin` |
| **AI / LLM** | `@google/genai` `2.4.0` (classification, semantic embeddings, grounded RAG Q&A, streaming SSE responses) |
| **Build & Tooling** | `vite build`, `tsc --noEmit`, `tsx` (dev/start runtime & `node:test` runner) |

---

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React 19 + Vite SPA)"]
        Landing["Public Landing Page\nsrc/components/*"]
        Shell["Authenticated Workspace\nsrc/hub/WorkspaceShell.tsx"]
        Screens["14 Hub Screens\nsrc/hub/screens/*"]
        Viewers["Client Viewers\nPDF / PPTX / DOCX / XLSX"]
        ApiClient["hubApi + authFetch\nsrc/hub/api.ts"]
        Landing --> Shell
        Shell --> Screens
        Screens --> Viewers
        Screens --> ApiClient
    end

    subgraph Server["Node.js + Express (server.ts, Port 3000)"]
        Middleware["Auth Middleware\nsrc/middleware/auth.ts\n(JWT / Firebase)"]
        Routes["REST + SSE API Routes\n/api/auth/*, /api/app/*, /auth/callback"]
        Compiler["OOXML Deck Compiler\nsrc/lib/pptxCompiler.ts"]
        Engine["Knowledge & RBAC Engines\nsrc/utils/*"]
        ViteDev["vite.middlewares (dev)\nor dist/ static (prod)"]
        Routes --> Middleware
        Routes --> Compiler
        Routes --> Engine
    end

    subgraph Data["Persistence & Storage"]
        PG[("PostgreSQL (Drizzle ORM)\n21 core tables + document_files\n& assembled_decks (base64)")]
        FS["Local Disk (uploads/, render-cache/)\nfallback / cache"]
    end

    subgraph External["External Services"]
        Gemini["Google Gemini API\n(@google/genai)"]
        MS["Microsoft Entra ID\nOAuth 2.0 + Graph /me"]
        FB["Firebase Auth\n(Client + Admin SDK)"]
        Connectors["Optional Connectors\nSlack, GWorkspace, Confluence,\nJira, Notion, Dropbox, OnlyOffice"]
    end

    ApiClient <-->|"JSON / Multipart / SSE"| Routes
    Routes <--> PG
    Routes <--> FS
    Routes <--> Gemini
    Routes <--> MS
    Middleware <--> FB
    Routes -.->|"When env vars set"| Connectors
```

### How the pieces connect

1. **Single full-stack entry point (`server.ts`)**: Express serves all `/api/*` (with JSON `404` fallback for unknown `/api/*` routes) and `/auth/callback` routes, applies security/CSP headers (including external font and media sources), initializes PostgreSQL schema seeding and session signing secrets on startup, caches unauthenticated workspace preview snapshots (`30s` TTL), and mounts `vite.middlewares` in development or static `dist/` assets in production.
2. **Authentication flow**: `src/lib/firebase.ts` manages the in-memory access token and cookie-backed refresh flow (`authFetch`). `src/middleware/auth.ts` validates Bearer tokens against either custom persona/Microsoft JWTs (`src/lib/personaAuth.ts`) or Firebase Admin ID tokens (`src/lib/firebase-admin.ts`), safely rejecting malformed/unsigned JWTs (`401`) and loading the user's canonical role and status from PostgreSQL `users`.
3. **AI & RAG pipeline**: `src/lib/gemini.ts` handles metadata classification, semantic embeddings, whole-document streaming summaries, and grounded Q&A. Document retrieval, RBAC access filtering, cosine + lexical ranking, and excerpt selection run locally via `src/utils/knowledgeEngine.ts`.
4. **File storage & deck assembly**: Uploaded documents are parsed in-memory (`src/utils/extractDocumentText.ts`), stored in PostgreSQL `document_files` (base64) with local disk files under `uploads/`. Assembled `.pptx` decks are compiled verbatim using `jszip` inside `src/lib/pptxCompiler.ts` and persisted in `assembled_decks`.
5. **Slimmed list payloads**: List and overview endpoints (`/api/app/bootstrap`, `/api/app/documents`, `/api/app/search`, `/api/app/governance`) omit full document/version `content` strings (returning empty strings in list responses) and load full content on demand via `GET /api/app/documents/:id` to significantly reduce transfer sizes.

---

## Folder-by-Folder Breakdown

Matches the exact repository tree at the time of documentation (excluding `node_modules/`, `.git/`, `dist/`, and internal `.aistudio/` artifacts):

```text
/
├── README.md                          # Project overview, architecture, data model, RBAC, setup (this file)
├── docs/
│   ├── SYSTEM_DESIGN.md               # Complete system architecture, security, deployment & gap audit
│   ├── ARCHITECTURE.md                # Component architecture diagram, screen-to-API mapping & middleware pipeline
│   ├── DATABASE_DESIGN.md             # PostgreSQL 23-table schema, Mermaid ERD & Drizzle migration guide
│   ├── DATA_FLOWS.md                  # End-to-end Mermaid workflow & sequence diagrams
│   ├── INTEGRATIONS.md                # External integrations, webhooks & configuration guide
│   └── CODE_REFERENCE.md              # Full module, component, export, and API endpoint reference
├── server.ts                          # Express full-stack server (11,372 lines): API routes, SSE, webhooks, auth, Vite dev mount
├── index.html                         # Vite HTML entry point (title & meta synced to 1CH ATLAS)
├── favicon.ico                        # Root favicon asset
├── package.json                       # Dependencies and npm scripts (dev, start, build, preview, clean, lint, test)
├── tsconfig.json                      # TypeScript compiler configuration
├── vite.config.ts                     # Vite build/dev configuration
├── metadata.json                      # AI Studio metadata ("1CH ATLAS", synced with index.html)
├── .env.example                       # Documented environment variable template (no real secrets)
├── firebase-applet-config.json        # Client-side Firebase project configuration
├── bun.lock                           # Lockfile present at repo root (not manually documented)
│
├── src/
│   ├── main.tsx                       # React DOM root mount
│   ├── App.tsx                        # Top-level view switcher (public landing vs authenticated workspace) & URL screen parsing
│   ├── index.css                      # Global Tailwind v4 styles, tokens, elevation utilities, responsive rules (668 lines)
│   │
│   ├── assets/images/
│   │   └── home_hero_foliage_1797343800517.jpg  # Static landing/workspace visual asset
│   │
│   ├── components/                    # Public marketing landing page components (15 files)
│   │   ├── Capabilities.tsx           # Platform capabilities section
│   │   ├── Chip.tsx                   # Styled badge/chip primitive for landing sections
│   │   ├── ContactModal.tsx           # IT Support & Help modal dialog (Escape/backdrop dismiss, dialog ARIA, ticket logging)
│   │   ├── CookieBanner.tsx           # Cookie consent banner & preferences modal (unused / not mounted on landing page)
│   │   ├── Coverage.tsx               # Regional/solution coverage showcase
│   │   ├── DemoModal.tsx              # Book-a-demo modal dialog
│   │   ├── Footer.tsx                 # Landing footer with links, Sign in / IT Support triggers, and portal note
│   │   ├── GraphIntelligence.tsx      # Interactive graph/knowledge visual section with ATLAS mark hover reveal
│   │   ├── Hero.tsx                   # Above-the-fold hero section
│   │   ├── Loader.tsx                 # Initial landing splash loader (`1ch_atlas_loader_seen` session state)
│   │   ├── Navbar.tsx                 # Public top navigation bar
│   │   ├── Reveal.tsx                 # Scroll-triggered reveal wrapper
│   │   ├── TrustedPartners.tsx        # Partner/client logo strip
│   │   ├── UseCases.tsx               # Role/use-case cards that deep-link into workspace screens
│   │   └── WhoWeServe.tsx             # Target audience / team overview section
│   │
│   ├── hub/                           # Authenticated 1CH ATLAS workspace
│   │   ├── WorkspaceShell.tsx         # Main app shell (2,403 lines): sidebar, mobile drawer, lazy-loaded screens, modals, Cmd+K
│   │   ├── api.ts                     # Typed hubApi client (2,228 lines), SSE stream consumer, AccountBlockedError
│   │   ├── types.ts                   # Shared TypeScript interfaces for screens, docs, users, drafts, annotations, etc.
│   │   ├── sourceMeta.tsx             # Brand/connector/file-type icons, SOURCE_META registry, live URL guard, date/byte formatters
│   │   │
│   │   ├── lib/
│   │   │   ├── demoStorage.ts         # Browser storage helper for demo document metadata & slide previews
│   │   │   └── useScrollDepth.ts      # Scroll-elevation and reveal-on-scroll React hooks
│   │   │
│   │   ├── screens/                   # 14 authenticated workspace screens
│   │   │   ├── HomeDashboard.tsx      # Landing home feed: greeting, quick search, Deal Kits, verified/recent docs
│   │   │   ├── EnterpriseSearch.tsx   # Hybrid search results, filters, streaming AI overview
│   │   │   ├── AiAssistant.tsx        # Multi-session streaming AI chat, prompts, custom apps
│   │   │   ├── KnowledgeLibrary.tsx   # Browse/filter/bulk-manage library documents
│   │   │   ├── DocumentUpload.tsx     # Drag-and-drop multi-file upload queue with validation & auto-classification
│   │   │   ├── DocumentView.tsx       # Document detail, RealDocViewer, AI summary/chat, versions, annotations, governance
│   │   │   ├── DeckCompiler.tsx       # Assemble Deck workspace: slide search, drafts, bookmarks, diff modal, PPTX export
│   │   │   ├── CollectionsHub.tsx     # Create/manage pinned and nested Collections
│   │   │   ├── DirectoryHub.tsx       # People directory and org chart explorer
│   │   │   ├── VerificationHub.tsx    # Content verification queue, bulk verify, reminder triggers (Admin)
│   │   │   ├── GovernanceHub.tsx      # Approvals, review calendar, versions, localization queues (Admin/Presales*)
│   │   │   ├── AnalyticsDashboard.tsx # Search, usage, and governance KPI charts + CSV export
│   │   │   ├── ConnectorsHub.tsx      # Connector catalog, config, sync logs, migration triage (Admin)
│   │   │   └── AdminHub.tsx           # User management, taxonomy categories, org settings, rollout milestones (Admin)
│   │   │
│   │   └── components/                # 22 reusable in-app components
│   │       ├── AssembleDeckModal.tsx          # Quick modal to trigger deck assembly from selected docs/slides
│   │       ├── BulkActionsBar.tsx             # Floating bar for bulk status/verify/tag actions
│   │       ├── CommandPalette.tsx             # Global Cmd+K / Ctrl+K command palette
│   │       ├── DealKitsPanel.tsx              # Curated Deal Kits cards & create/delete controls
│   │       ├── DocumentAnnotationsPanel.tsx   # Page/slide-anchored comments, @mentions, replies, resolve/reopen
│   │       ├── DocumentChatPanel.tsx          # In-document streaming Q&A sidebar panel
│   │       ├── ErrorBoundary.tsx              # React error boundary for workspace/view recovery
│   │       ├── GleanBrand.tsx                 # ATLAS logos (`ATLAS_LOGO_SRC` & cutouts with hover fade), Escape-dismissible starfield modal, badges, bottom-center toast
│   │       ├── GmailLivePanel.tsx             # Live browser-direct Gmail OAuth CRUD & ATLAS Search sync panel
│   │       ├── GoogleDriveLivePanel.tsx       # Live browser-direct Google Drive OAuth CRUD & ATLAS Search sync panel
│   │       ├── Icons3D.tsx                    # Custom dimensional SVG navigation icons
│   │       ├── MarkdownRenderer.tsx           # Safe React markdown + inline citation renderer
│   │       ├── OnboardingScreens.tsx          # PendingApprovalView, AccountDeactivatedView, FirstLoginWelcomeModal
│   │       ├── PermissionsModal.tsx           # Role & capability matrix modal
│   │       ├── PersonaLoginView.tsx           # Sign-in screen (Microsoft SSO, persona cards, optional demo admin)
│   │       ├── PptxSlideThumbnail.tsx         # Client-side PPTX slide canvas/DOM thumbnail renderer with cache
│   │       ├── RealDocViewer.tsx              # Multi-format previewer (PDF, PPTX, DOCX, XLSX, MD/text; Escape-to-close & ARIA toolbar)
│   │       ├── SlideDiffModal.tsx             # Side-by-side slide diff modal for drifted Assemble Deck drafts
│   │       ├── SlideThumbnailReviewModal.tsx  # Full-size slide thumbnail review & reorder modal
│   │       ├── StalenessBadge.tsx             # Overdue / due-soon / verified review status badge
│   │       ├── UserManagementPanel.tsx        # Admin table/card UI for invites, bulk invites, role edits, approvals
│   │       └── VersionCompareView.tsx         # Side-by-side document version diff viewer
│   │
│   ├── db/                            # PostgreSQL + Drizzle ORM layer
│   │   ├── schema.ts                  # 23 PostgreSQL table definitions + 2 Drizzle relations (444 lines)
│   │   ├── index.ts                   # pg Pool + drizzle instance (uses SQL_HOST, SQL_USER, SQL_PASSWORD, SQL_DB_NAME)
│   │   ├── drizzle.config.ts          # drizzle-kit config (uses SQL_HOST, SQL_DB_NAME, SQL_ADMIN_USER, SQL_ADMIN_PASSWORD)
│   │   ├── repository.ts              # User sign-in resolution, status normalization, getOrCreateUser, writeAuditLog
│   │   ├── seed.ts                    # Idempotent DB seeder, connector checks, org directory seed runner
│   │   ├── oneCloudHubSeed.ts         # 1CloudHub taxonomy & initial folder/document seed data
│   │   └── richSeedData.ts            # Rich sample enterprise documents, prompts, apps, and activity seed data
│   │
│   ├── lib/                           # Server & auth integration libraries
│   │   ├── firebase.ts                # Client session state, token refresh, restoreSessionOnBoot, authFetch (410 lines)
│   │   ├── firebase-admin.ts          # Firebase Admin SDK Auth export (11 lines)
│   │   ├── gemini.ts                  # @google/genai client: embeddings, classification, RAG & SSE streaming (1,077 lines)
│   │   ├── gmailRoutes.ts             # Server indexing routes for live Gmail connector (/api/app/gmail/*)
│   │   ├── googleDriveAuth.tsx        # Client-side Firebase Google Workspace OAuth (Drive + Gmail scopes, in-memory token)
│   │   ├── googleDriveRoutes.ts       # Server indexing routes for live Google Drive connector (/api/app/google-drive/*)
│   │   ├── microsoftOAuth.ts          # Entra ID PKCE state, authorize URL, token decoding, Graph profile, callback HTML
│   │   ├── personaAuth.ts             # Demo personas, demo admin check, JWT sign/verify/refresh (318 lines)
│   │   ├── pptxCompiler.ts            # Verbatim PPTX slide inspector & OOXML zip assembler (1,171 lines)
│   │   ├── realtimeSyncEngine.ts      # Microsoft Graph (SharePoint/OneDrive/Outlook/Teams), Slack, Jira, Confluence sync & webhooks
│   │   ├── firebaseAuth.test.ts       # Unit tests for client auth/session handling
│   │   └── personaAuth.test.ts        # Unit tests for persona JWT signing & verification
│   │
│   ├── middleware/
│   │   ├── auth.ts                    # Express Bearer auth middleware (requireAuth, requireAuthenticatedIdentity)
│   │   └── auth.test.ts               # Unit tests for token verification and Firebase error handling
│   │
│   ├── data/
│   │   └── orgDirectorySeed.ts        # Canonical 1CloudHub org chart records (REAL_1CH_ORG_DIRECTORY)
│   │
│   └── utils/                         # Pure TypeScript business logic & unit test suites
│       ├── approvalQueue.ts           # Approval queue counts & document upsert helper
│       ├── citationMatch.ts           # Paragraph splitting & best citation passage matcher
│       ├── commandPalette.ts          # Command item scoring, filtering, and ranking
│       ├── csvExport.ts               # RFC-safe CSV builder & browser download trigger
│       ├── deckAssembly.ts            # Slide classification, governance eligibility, pitch planning, gap detection (1,501 lines)
│       ├── deckDraftVersioning.ts     # Draft-to-source version drift analysis
│       ├── docParser.ts               # Browser-side PDF/text extraction helpers
│       ├── extractDocumentText.ts     # Server/shared PPTX, DOCX, XLSX full-text extraction
│       ├── knowledgeEngine.ts         # Access control, search ranking, staleness, governance KPIs, org tree (1,274 lines)
│       ├── orgChart.ts                # Org directory validation, safe tree builder, integrity assertions
│       ├── platformIntent.ts          # Detects "about 1CH ATLAS" meta-questions
│       ├── pptxSlideLayout.ts         # OOXML slide geometry/fill/text/table parser for thumbnail rendering
│       ├── rbac.ts                    # Canonical 4-role RBAC matrix, screen/action gating, bulk-invite parser (459 lines)
│       ├── realtimeSync.ts            # Webhook signature verification, Graph provider routing, ACL mapping, scope governance
│       ├── rolePrompts.ts             # Role-specific suggested prompts
│       ├── streamMetaSplitter.ts      # Splits embedded JSON metadata from streaming SSE chunks
│       ├── taxonomy.ts                # Service lines, industries, countries, deal stages, ownership rules
│       ├── uploadQueue.ts             # File validation, filename derivation, batch upload summary & concurrency runner
│       ├── userInitials.ts            # Clean avatar initials computation (strips parenthetical suffixes & punctuation)
│       ├── versionDiff.ts             # Snapshot text & metadata diff computation
│       ├── viewerLayout.ts            # Viewer scaling, scroll-spacing audit, Excel sheet sanitizer
│       └── *.test.ts                  # 24 unit test files (117 tests across utils, lib, and middleware; run via npm test)
│
├── scripts/
│   ├── benchmark_and_verify.ts        # HTTP/SSE latency benchmark & verification script against running server
│   ├── create_24_slide_deck.py        # Python script generating sample 24-slide GenAI AWS deck
│   └── generateSampleDocs.js          # Node script generating sample XLSX/DOCX/etc. under public/assets/sample-docs/
│
├── public/                            # Static assets served directly by Vite / Express
│   ├── favicon.ico                    # App favicon (ICO)
│   ├── favicon.png                    # App favicon (180×180 rounded RGBA PNG)
│   ├── assets/
│   │   ├── atlas-logo-cutout.png      # Alpha-transparent full logo for light surfaces
│   │   ├── atlas-logo-cutout-dark.png # Alpha-transparent full logo for dark surfaces
│   │   ├── atlas-mark-cutout.png      # Alpha-transparent cloud+A mark for light surfaces
│   │   ├── atlas-mark-cutout-dark.png # Alpha-transparent cloud+A mark for dark surfaces
│   │   ├── hero-desktop-clean.webp    # Landing hero image (desktop)
│   │   ├── hero-mobile-clean.webp     # Landing hero image (mobile)
│   │   ├── aistudio/                  # Attached logos/screenshots & reference walkthrough videos (binary media)
│   │   └── sample-docs/               # Bundled sample PPTX, PDF, DOCX, XLSX demo files
│   └── videos/                        # Landing page looping MP4/AV1 videos (binary media)
│
├── uploads/                           # Runtime uploaded document binaries (43 files, ~141 MB currently present)
└── render-cache/                      # Cached rendered PDF preview artifact(s)
```

---

## Data Model

Defined in `src/db/schema.ts` using Drizzle ORM (`drizzle-orm/pg-core`). The database contains **23 PostgreSQL tables** and **2 Drizzle relations** (`documentsRelations`, `collectionsRelations`).

| Table | Purpose & Key Columns |
| --- | --- |
| `users` | RBAC accounts (`uid` unique, `email`, `fullName`, `role`, `permissions` jsonb, `status`, `department`, `country`, `managerUid`, onboarding timestamps). |
| `categories` | Hierarchical knowledge taxonomy (`slug` unique, `name`, `parentId`, `color`). |
| `documents` | Central asset registry (FK `categoryId`, `title`, `description`, `content`, `status`, `accessLevel`, `allowedDepartments`, `tags`, `extractedMetadata` jsonb, `embedding` jsonb, `currentVersion`, `reviewFrequency`, `nextReviewDate`, `isOutdated`, `verificationStatus`, `duplicateOfId`, `assetKey`, `masterAssetId`, `isLocalized`, `isAuthorizedLocalization`, `migrationStatus`, `viewCount`, `downloadCount`, `storagePath`). |
| `document_versions` | Version snapshots (FK `documentId` cascade, `versionNumber`, `storagePath`, `isOfficialLatest`, `status`). |
| `approval_actions` | Governance audit trail per doc (FK `documentId` cascade, `action`, `actorUid`, `actorName`, `actorRole`, `comment`). |
| `notifications` | In-app & queued email notifications (FK `documentId` set null, `recipientUid`, `eventType`, `channel`, `emailStatus`, `targetScreen`, `isRead`, `readByUids`, `dismissedByUids`). |
| `document_comments` | Comments & threaded replies (FK `documentId` cascade, `parentCommentId`, `authorUid`, `mentions` jsonb). |
| `rollout_milestones` | Admin rollout tracker (`phase`, `status`, `progressPct`, `sortOrder`). |
| `connectors` | External source configs (`provider` unique, `status`, `isConfigured`, `requiredEnvVars`, `selectedScopes`, `availableScopes`, `syncFrequency`, `respectSourcePermissions`, `legacyReadOnly`, `indexedItemsCount`). |
| `connector_sync_logs` | Sync execution history (FK `connectorId` cascade, scanned/added/updated/deleted counts, `durationMs`). |
| `chat_sessions` | AI Assistant conversation threads (`userUid`, `title`). |
| `chat_messages` | Messages inside a session (FK `sessionId` cascade, `role`, `content`, `citations` jsonb, `confidence`, `steps` jsonb, `knowledgeScope`, `latencyMs`). |
| `prompts` | Reusable prompt templates (`promptTemplate`, `goal`, `steps`, `inputFields`, `category`, `department`, `usageCount`, `isFavorite`). |
| `custom_apps` | Custom AI assistant presets (`iconKey`, `iconColor`, `instructions`, `useCompanyKnowledge`, `useWorldKnowledge`, `starterPrompts`, `usageCount`). |
| `search_logs` | Search analytics (`userUid`, `query`, `filters`, `resultCount`, `latencyMs`, `clickedDocumentId`). |
| `audit_logs` | Security & admin event log (`actorUid`, `action`, `resourceType`, `resourceId`, `details` jsonb). |
| `org_settings` | Key-value JSONB store (`key` unique, `value` jsonb) — also hosts application state buckets listed below. |
| `collections` | Curated document collections (`name`, `emoji`, `creatorUid`, `isPinned`). |
| `collection_items` | Entries in a collection (FK `collectionId` cascade, FK `documentId` set null, `childCollectionId`, `sortOrder`). |
| `document_files` | Persistent PostgreSQL binary storage for uploaded documents (FK `documentId` cascade, `versionNumber`, `contentBase64`). |
| `assembled_decks` | Persistent compiled PPTX output storage (`id` text PK, `ownerUid`, `contentBase64`). |
| `deal_kits` | Stage/audience-tagged bundles (`stage`, `audience`, `documentIds` jsonb, `isShared`). |
| `org_directory` | People directory & org chart (`uid` unique, `managerUid`, `verified`, nullable `photoUrl`), decoupled from `users` RBAC accounts. |

### Structured `org_settings` JSON buckets (in `server.ts`)

Instead of adding extra tables, `server.ts` stores five structured JSON documents in `org_settings`:
- `doc_annotations_meta_v1` — Page/slide annotation anchors and resolve/reopen metadata linked to `document_comments`.
- `deck_assembly_drafts_v1` — Saved Assemble Deck drafts and slide references.
- `deck_slide_bookmarks_v1` — Per-user bookmarked slide IDs.
- `deck_assembly_gaps_v1` — Logged content gap requests detected during deck planning.
- `prompt_sharing_v1` — Sharing visibility metadata for reusable prompts.

---

## Roles & Permissions (RBAC)

Source of truth: **`src/utils/rbac.ts`** (shared by both frontend UI gating and backend Express enforcement in `server.ts`).

There are **4 canonical roles** — `admin`, `sales`, `presales`, and `delivery` — plus a blocked `pending` state for newly authenticated users awaiting role assignment. Notably, `sales` and `delivery` share the exact same frozen `FIELD_MEMBER_PERMISSIONS` object reference and differ only in display metadata.

### Capability Matrix

| Capability | `admin` | `presales` | `sales` | `delivery` | `pending` |
| --- | :---: | :---: | :---: | :---: | :---: |
| `view_documents` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `download_documents` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `search` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `ai_assistant` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `comment` | ✅ | ✅ | ✅ | ✅ | ❌ |
| `upload_documents` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `edit_documents` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `request_localization` | ✅ | ✅ | ❌ | ❌ | ❌ |
| `bulk_actions` *(non-approve statuses)* | ✅ | ✅ | ❌ | ❌ | ❌ |
| `approve_governance` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `verify_content` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `manage_users` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `manage_settings` | ✅ | ❌ | ❌ | ❌ | ❌ |
| `bulk_actions_approve` *(all 5 statuses)* | ✅ | ❌ | ❌ | ❌ | ❌ |
| `canAssembleDeck(role)` | ✅ | ✅ | ✅ | ✅ | ❌ |

### Screen Gating (`canAccessScreen` in `src/utils/rbac.ts`)

| Screen ID(s) | Required Capability / Gate |
| --- | --- |
| `home`, `library`, `search`, `assistant`, `doc-preview`, `collections`, `analytics`, `directory` | Allowed for all active roles |
| `deck-compiler` | `canAssembleDeck(role)` (all 4 active roles; blocked for `pending`) |
| `upload` | `upload_documents` (`admin`, `presales`) |
| `doc-details` | `edit_documents` OR `approve_governance` (`admin`, `presales`) |
| `localization` | `request_localization` (`admin`, `presales`) |
| `verification` | `verify_content` (`admin`) |
| `governance`, `approvals`, `calendar`, `versions` | `approve_governance` (`admin`) |
| `admin`, `admin-users`, `admin-taxonomy`, `admin-rollout`, `connectors`, `connector-config`, `connector-logs`, `connector-migration` | `manage_settings` (`admin`) |

Legacy role strings (`country_head`, `reviewer`, `editor`, `approver`) are normalized least-privilege by `normalizeRole()` in `src/utils/rbac.ts`.

---

## Setup & Run Instructions

### Prerequisites

- **Node.js** (modern LTS compatible with `tsx`, Vite 8, and `node:test`) and **npm**
- **PostgreSQL** (v14+ recommended) reachable via `SQL_HOST`, with both a runtime role (`SQL_USER`) and a schema-migration/admin role (`SQL_ADMIN_USER`)
- **Google Gemini API key** (`GEMINI_API_KEY`) for AI classification, semantic embeddings, streaming overviews, and grounded Q&A
- *(Optional)* **OnlyOffice Document Server** for live server-assisted viewing/editing (falls back automatically to built-in client-side `RealDocViewer` when omitted)
- *(Optional)* **Microsoft Entra ID** app registration for corporate SSO & M365 Graph connectors, plus Slack / Confluence / Jira credentials (see [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md))

### Step-by-Step Local Setup

1. **Clone the repository**

   ```bash
   git clone <repository-url>
   cd <repository-directory>
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

3. **Copy `.env.example` to `.env`**

   ```bash
   cp .env.example .env
   ```

4. **Configure required environment variables**

   Open `.env` and set at minimum:
   - `NODE_ENV="development"` and `APP_URL="http://localhost:3000"`
   - `GEMINI_API_KEY` (required for AI features; search degrades to lexical mode without it)
   - `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` (runtime pool read by `src/db/index.ts`)
   - `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` (DDL credentials read by `src/db/drizzle.config.ts`)
   - `SESSION_SECRET` (generate via `openssl rand -hex 32`) and optional non-production demo password overrides (`DEMO_PERSONA_PASSWORD`, `DEMO_ADMIN_PASSWORD`). Set `DISABLE_DEMO_ADMIN_LOGIN="true"` in production.

5. **Set up PostgreSQL**

   Create the target database and ensure both `SQL_USER` (runtime DML) and `SQL_ADMIN_USER` (schema DDL) can connect to `SQL_HOST` / `SQL_DB_NAME`:

   ```sql
   CREATE DATABASE atlas_db;
   CREATE USER atlas_app WITH PASSWORD 'replace-with-runtime-db-password';
   GRANT ALL PRIVILEGES ON DATABASE atlas_db TO atlas_app;
   ```

   *(Note: `src/db/drizzle.config.ts` defaults to `ssl: false` for local/Cloud SQL proxy; set `SQL_SSL="true"` if targeting a TLS-required remote Postgres instance.)*

6. **Run database schema migration (Drizzle ORM)**

   ```bash
   npx drizzle-kit push --config src/db/drizzle.config.ts
   ```

   On first server boot, `seedDatabaseIfNeeded()` in `src/db/seed.ts` automatically seeds default taxonomy categories, connectors, org directory, rollout milestones, and sample knowledge assets idempotently.

7. **Configure OnlyOffice and optional external integrations**

   - **OnlyOffice (optional):** Set **both** `ONLYOFFICE_SERVER_URL` and `ONLYOFFICE_JWT_SECRET` (must match your OnlyOffice server's `JWT_SECRET`, and `APP_URL` must be reachable from the OnlyOffice server). If either is omitted, ATLAS fails closed and automatically uses built-in client-side rendering (`RealDocViewer`).
   - **Microsoft Entra ID SSO & SharePoint/M365 Graph (optional):** Register an Entra ID app with redirect URI `${APP_URL}/auth/callback`, set `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`, and `MS_GRAPH_WEBHOOK_CLIENT_STATE`, then configure ingestion scopes (site names or `*`) in **Connectors Hub**.
   - **Google Drive & Gmail (browser-direct):** Works live via Firebase Google OAuth (`firebase-applet-config.json`) directly from **Connectors Hub** without server-side Google secrets.
   - **Slack, Confluence, Jira, Notion, Dropbox (optional):** Populate their corresponding tokens and webhook secrets in `.env`. See **[docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)** for complete setup instructions and required vendor permissions.

8. **Start the application**

   ```bash
   # Development mode (Express API + Vite dev middlewares on http://localhost:3000)
   npm run dev
   ```

   For a production build and run:

   ```bash
   npm run build
   NODE_ENV=production npm run start
   ```

   *(Server listens on `APP_PORT` from `.env`, defaulting to `3000` on `0.0.0.0`.)*

### Environment Variables Reference

Every variable in `.env.example` is verified as referenced in code. **Never commit `.env` or real secrets.**

| Category | Variable Name(s) | Read By |
| --- | --- | --- |
| **Core Runtime & AI** | `NODE_ENV`, `APP_PORT`, `APP_URL`, `GEMINI_API_KEY`, `DISABLE_HMR` | `server.ts`, `vite.config.ts`, `src/lib/gemini.ts`, `src/lib/microsoftOAuth.ts`, `src/lib/realtimeSyncEngine.ts` |
| **PostgreSQL (Runtime)** | `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | `src/db/index.ts` |
| **PostgreSQL (Migrations)** | `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`, `SQL_SSL` | `src/db/drizzle.config.ts` |
| **Sessions & Access Controls** | `SESSION_SECRET`, `DISABLE_DEMO_ADMIN_LOGIN`, `ENABLE_PUBLIC_PREVIEW_SNAPSHOT`, `DEMO_ADMIN_PASSWORD`, `DEMO_PERSONA_PASSWORD` | `server.ts`, `src/lib/personaAuth.ts`, `src/lib/realtimeSyncEngine.ts` |
| **OnlyOffice (Optional)** | `ONLYOFFICE_SERVER_URL`, `ONLYOFFICE_JWT_SECRET` | `server.ts` |
| **Microsoft Entra ID / M365** | `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`, `MS_GRAPH_WEBHOOK_CLIENT_STATE`, `MS_GRAPH_SHAREPOINT_SITE_ID`, `MS_GRAPH_USER_ID`, `MS_GRAPH_DRIVE_ID` | `src/lib/microsoftOAuth.ts`, `src/lib/realtimeSyncEngine.ts`, `src/db/seed.ts` |
| **Slack (Optional)** | `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET` | `server.ts`, `src/lib/realtimeSyncEngine.ts`, `src/db/seed.ts` |
| **Google Workspace (Optional)** | `GOOGLE_WORKSPACE_ACCESS_TOKEN` | `src/db/seed.ts` *(live Drive/Gmail panels use browser-direct Firebase OAuth)* |
| **Confluence & Jira (Optional)** | `CONFLUENCE_BASE_URL`, `CONFLUENCE_EMAIL`, `CONFLUENCE_API_TOKEN`, `CONFLUENCE_WEBHOOK_SECRET`, `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_WEBHOOK_SECRET` | `server.ts`, `src/lib/realtimeSyncEngine.ts`, `src/db/seed.ts` |
| **Notion & Dropbox (Optional)** | `NOTION_API_KEY`, `DROPBOX_ACCESS_TOKEN` | `src/lib/realtimeSyncEngine.ts`, `src/db/seed.ts` |

Client Firebase configuration lives in `firebase-applet-config.json` at the repository root.

### Additional npm Scripts

Verified directly against `package.json`:

| Command | Script | Purpose |
| --- | --- | --- |
| `npm run dev` | `tsx server.ts` | Full-stack dev server (Express + Vite middlewares on `APP_PORT`, default `3000`) |
| `npm run build` | `vite build` | Production SPA bundle into `dist/` |
| `NODE_ENV=production npm run start` | `tsx server.ts` | Production server serving API + static `dist/` on `APP_PORT` (default `3000`) |
| `npm run preview` | `vite preview` | Preview built `dist/` static frontend only |
| `npm run lint` | `tsc --noEmit` | TypeScript type-check across frontend and server |
| `npm test` | `tsx --test src/utils/*.test.ts src/lib/*.test.ts src/middleware/*.test.ts` | Runs the unit test suite |
| `npm run clean` | `rm -rf dist server.js` | Removes build output artifacts |

### Third-Party Services

Named only (see **[docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)** for full setup & status): **PostgreSQL**, **Google Gemini API** (`@google/genai`), **Firebase Authentication**, **Google Drive v3 & Gmail v1 APIs** (browser-direct OAuth), **Microsoft Entra ID & Microsoft Graph** (SharePoint, OneDrive, Teams, Outlook), **OnlyOffice Document Server** (optional), **Slack**, **Confluence**, **Jira**, **Notion**, and **Dropbox**.

---

## Known Limitations & Technical Debt

Grounded strictly in codebase inspection (see **[docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md#9-existing-implementation-vs-recommended-future-improvements)** for the full architectural gap analysis):

- **No checked-in SQL migration history** — Schema updates are applied via `drizzle-kit push` (all 23 tables and 20 B-tree secondary indexes are defined in `src/db/schema.ts`), rather than versioned SQL files under `drizzle/`.
- **Process-local in-memory caches & rate limiters** — Rate limiters (`createRateLimiter`), query embedding LRU cache, Gemini 429 cooldown map, and SSE `SyncEventHub` live in Node.js process memory (externalize to Redis for multi-instance scaling).
- **Microsoft Graph profile photos not yet wired** — `org_directory.photoUrl` is nullable awaiting `/users/{id}/photo` sync.
- **Server-side connectors require vendor credentials** — Google Drive and Gmail work live via browser-direct Google OAuth, while SharePoint, OneDrive, Teams, Outlook, Slack, Confluence, Jira, Notion, and Dropbox remain *Not Configured* until server env vars are provided.
- **Bundle & DB binary footprint** — Workspace media (`uploads/` ~141 MB + `public/` ~54 MB) approaches Cloud Run's 250 MB publishing limit, and `document_files`/`assembled_decks` store base64 binaries in PostgreSQL (migrate to object storage like GCS/S3 for large-scale production).
- **Large lazy chunks & monolithic `server.ts`** — `AnalyticsDashboard`, `RealDocViewer`, and `extractDocumentText` exceed 500 kB minified due to `recharts`/`pdfjs-dist`/`xlsx`; `server.ts` is ~11,400 lines.
