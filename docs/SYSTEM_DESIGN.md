# 1CH ATLAS — System Design Document

> **Scope & Verification:** This document describes the **verified, currently implemented** system architecture of **1CH ATLAS** (1CloudHub's internal knowledge management, content governance, AI RAG, and sales-enablement platform). Every component, API route, database table, middleware layer, environment variable, and integration documented here has been verified directly against the repository source code. Observed gaps and future recommendations are explicitly separated from existing behavior in [Section 9](#9-existing-implementation-vs-recommended-future-improvements).

### Related Documentation
- **[README.md](../README.md)** — Project overview, feature summary, and sequential local setup guide.
- **[docs/ARCHITECTURE.md](./ARCHITECTURE.md)** — Detailed frontend-to-backend component mapping, Express middleware pipeline, and bundling/runtime internals.
- **[docs/DATABASE_DESIGN.md](./DATABASE_DESIGN.md)** — PostgreSQL schema, Mermaid ERD (23 tables), Drizzle ORM configuration, and migration workflow.
- **[docs/DATA_FLOWS.md](./DATA_FLOWS.md)** — End-to-end sequence and workflow diagrams (Auth, Upload/Governance, Hybrid Search/RAG SSE, Connectors/Webhooks, Deck Compilation, Document Viewing).
- **[docs/INTEGRATIONS.md](./INTEGRATIONS.md)** — External service integrations (PostgreSQL, Gemini AI, Firebase/Google Workspace OAuth, Microsoft Entra ID & Graph, OnlyOffice, Slack, Confluence, Jira, Notion, Dropbox).
- **[docs/CODE_REFERENCE.md](./CODE_REFERENCE.md)** — Exhaustive module-by-module export and endpoint catalog.

---

## 1. High-Level Architecture

1CH ATLAS is implemented as a **full-stack TypeScript monorepo** serving both a React 19 Single-Page Application (SPA) and an Express 4 REST + Server-Sent Events (SSE) backend from a single Node.js process (`server.ts`, 11,372 lines) listening on port `3000`.

### Architectural Style & Technology Choices

| Concern | Verified Implementation |
| --- | --- |
| **Frontend Runtime** | React `19.0.1`, TypeScript `7.0.2`, Vite `8.3.0`, Tailwind CSS `4.3.3` (`@tailwindcss/vite`) |
| **Backend Runtime** | Node.js + Express `4.21.2` executed via `tsx server.ts` (`package.json` `dev` and `start` scripts) |
| **Frontend Serving** | Development (`NODE_ENV !== 'production'`): Express mounts `vite.middlewares` on port `3000`. Production (`NODE_ENV === 'production'`): Express serves pre-built `dist/` static files with SPA fallback (`app.get('*', ...)`). |
| **Primary Persistence** | PostgreSQL (`pg` `8.23.1` Pool with transient/scale-to-zero retry wrapper) + Drizzle ORM `0.45.4` (23 tables in `src/db/schema.ts`) |
| **Binary File Storage** | Dual persistence: local filesystem (`uploads/`) plus base64-encoded rows in PostgreSQL (`document_files`, `assembled_decks`) synchronized on startup |
| **AI & Semantic Retrieval** | Google Gemini via `@google/genai` `2.4.0` (`gemini-3.5-flash-lite`, `gemini-4-hydrogen`, `gemini-embedding-2`) combined with local RBAC-filtered lexical + cosine ranking (`src/utils/knowledgeEngine.ts`) |
| **Document Viewing & Compilation** | Built-in client-side renderers (`pdfjs-dist`, `docx-preview`, `mammoth`, `xlsx`, `jszip`, `@meshesha/pptxjs`, `dompurify`) via `RealDocViewer`; optional OnlyOffice Document Server JWT integration; verbatim OOXML `.pptx` assembly via `src/lib/pptxCompiler.ts` |
| **Authentication** | Multi-provider Bearer/Cookie auth: custom HMAC-SHA256 `persona.*` JWTs + `HttpOnly` refresh cookie (`src/lib/personaAuth.ts`), Microsoft Entra ID OAuth 2.0 + PKCE SSO (`src/lib/microsoftOAuth.ts`), and Firebase Auth client/admin ID tokens (`src/lib/firebase.ts`, `src/lib/firebase-admin.ts`) |
| **Real-Time Updates** | Server-Sent Events (SSE) for AI search overviews, AI Assistant/document streaming Q&A, and live connector sync freshness (`/api/app/sync/stream`) |

### High-Level System Architecture Diagram

```mermaid
flowchart TB
    subgraph Client["Client Tier — Browser (React 19 + Vite SPA)"]
        Landing["Public Marketing Landing\n(src/components/*)"]
        AuthClient["Session & OAuth Client\n(src/lib/firebase.ts,\nsrc/lib/googleDriveAuth.tsx)"]
        Workspace["WorkspaceShell + 14 Screens\n(src/hub/WorkspaceShell.tsx,\nsrc/hub/screens/*)"]
        Viewers["Client Document Viewers\n(RealDocViewer: PDF/PPTX/DOCX/XLSX)"]
        ApiClient["Typed API & SSE Client\n(src/hub/api.ts)"]
        Landing --> Workspace
        Workspace --> Viewers
        Workspace --> ApiClient
        AuthClient --> ApiClient
    end

    subgraph Server["Application Tier — Node.js + Express (server.ts, 0.0.0.0:3000)"]
        SecMW["Security Headers, CSP, JSON/RawBody,\nIn-Memory Rate Limiters"]
        AuthMW["Auth Middleware\n(src/middleware/auth.ts)\nPersona JWT / Entra JWT / Firebase ID Token"]
        RestAPI["REST & SSE Routes (120 endpoints)\n/api/auth/*, /api/app/*, /api/webhooks/*,\n/api/documents/*, /auth/callback"]
        GWorkspaceRoutes["Google Drive & Gmail Indexing Routes\n(googleDriveRoutes.ts, gmailRoutes.ts)"]
        DomainLogic["Pure Business Logic\n(rbac.ts, knowledgeEngine.ts,\ndeckAssembly.ts, extractDocumentText.ts)"]
        PptxEngine["Verbatim OOXML Compiler\n(src/lib/pptxCompiler.ts)"]
        SyncEngine["Realtime Sync Engine & Event Hub\n(src/lib/realtimeSyncEngine.ts)\n30-min Maintenance Timer"]
        StaticServe["Vite Dev Middlewares (dev)\nor dist/ Static SPA (prod)"]

        SecMW --> AuthMW --> RestAPI
        RestAPI --> GWorkspaceRoutes
        RestAPI --> DomainLogic
        RestAPI --> PptxEngine
        RestAPI --> SyncEngine
        SecMW --> StaticServe
    end

    subgraph Storage["Persistence Tier"]
        PG[("PostgreSQL (Drizzle ORM)\n23 tables incl. documents, users,\ndocument_files, assembled_decks,\norg_settings, chat_*, connectors")]
        Disk[("Local Disk Storage\nuploads/ & render-cache/")]
    end

    subgraph External["External Services & Connectors"]
        Gemini["Google Gemini API\n(@google/genai)"]
        Entra["Microsoft Entra ID & Graph API\n(SSO + SharePoint/OneDrive/Teams/Outlook)"]
        Firebase["Firebase Authentication\n(Client SDK + Admin SDK)"]
        GoogleAPIs["Google Drive v3 & Gmail v1\n(Browser-Direct OAuth REST)"]
        OnlyOffice["OnlyOffice Document Server\n(Optional JWT Viewer/Editor)"]
        ThirdParty["External Enterprise APIs\n(Slack, Jira, Confluence Webhooks/REST)"]
    end

    ApiClient <-->|"HTTPS JSON / Multipart / SSE"| SecMW
    AuthClient <-->|"Popup Sign-In & Direct REST"| Firebase
    AuthClient <-->|"In-Memory OAuth Token"| GoogleAPIs
    RestAPI <-->|"pg Pool (3-retry transient guard)"| PG
    RestAPI <-->|"Binary fallback & cache"| Disk
    RestAPI <-->|"Embeddings, Classification, SSE RAG"| Gemini
    RestAPI <-->|"PKCE Token Exchange & /me"| Entra
    SyncEngine <-->|"Graph Delta & Subscriptions"| Entra
    SyncEngine <-->|"Webhooks & REST Ingestion"| ThirdParty
    AuthMW <-->|"verifyIdToken"| Firebase
    OnlyOffice -.->|"Short-lived ooToken raw-file fetch"| RestAPI
```

---

## 2. Application Component Design

The application is partitioned into five clear functional layers (mapped screen-by-screen and module-by-module in **[docs/ARCHITECTURE.md](./ARCHITECTURE.md)**):

1. **Public Entry & Marketing Surface (`src/App.tsx`, `src/components/*`)**: Renders the pre-authentication marketing landing page with 15 modular components (`Hero`, `Navbar`, `Capabilities`, `Coverage`, `GraphIntelligence`, `UseCases`, `WhoWeServe`, `TrustedPartners`, `Footer`, `ContactModal`, `DemoModal`, `Loader`). Clicking **Sign in** or any deep-linked module switches `App.tsx` into the authenticated `WorkspaceShell`.
2. **Authenticated Workspace Shell (`src/hub/WorkspaceShell.tsx`, `src/hub/screens/*`, `src/hub/components/*`)**: Manages global navigation, mobile drawer, session lifecycle, `⌘K`/`Ctrl+K` command palette, real-time sync freshness SSE listener, and lazy-loaded rendering (`React.lazy`) of all **14 workspace screens** backed by **22 reusable hub components** and a typed API client (`src/hub/api.ts`).
3. **Pure Shared Business Logic (`src/utils/*`)**: Framework-agnostic TypeScript modules imported by both browser and server (and covered by 117 `node:test` unit tests):
   - `rbac.ts`: Single source of truth for the 4 canonical roles (`admin`, `presales`, `sales`, `delivery`), 14 granular capabilities, screen access gating, and bulk-invite parsing.
   - `knowledgeEngine.ts`: Document visibility filtering, hybrid lexical + cosine search scoring, staleness calculation, governance KPIs, and org tree helpers.
   - `deckAssembly.ts` & `deckDraftVersioning.ts`: Pitch request analysis, slide classification, governance eligibility filtering, content-gap detection, and version-drift diffing.
   - `extractDocumentText.ts`, `pptxSlideLayout.ts`, `citationMatch.ts`, `streamMetaSplitter.ts`, `realtimeSync.ts`, `uploadQueue.ts`, `versionDiff.ts`, `orgChart.ts`, `userInitials.ts`.
4. **Server Runtime & Integration Engines (`server.ts`, `src/lib/*`, `src/middleware/*`)**:
   - `server.ts`: Express server setup, security/rate-limiting middleware, 114 direct routes + 6 mounted Google Drive/Gmail routes, Multer multipart handling (`memoryStorage`, 25 MB limit), binary storage sync, and Vite/static serving.
   - `src/lib/gemini.ts`: `@google/genai` client with per-model 5-minute 429 cooldown tracking, in-memory query embedding LRU cache, token/time budgets, and streaming SSE helpers.
   - `src/lib/pptxCompiler.ts`: `jszip`-based OOXML slide inspector and verbatim slide compiler.
   - `src/lib/realtimeSyncEngine.ts`: Provider sync adapters (`sharepoint`, `onedrive`, `outlook`, `teams`, `slack`, `jira`, `confluence`), webhook subscription maintenance, `SyncEventHub` SSE broadcaster, and persisted sync cursor state.
   - `src/lib/googleDriveRoutes.ts` & `src/lib/gmailRoutes.ts`: Server-side document indexing endpoints fed by browser-direct Google Drive/Gmail OAuth sessions.
5. **Data Persistence & Seeding (`src/db/*`, `src/data/*`)**: Drizzle ORM schema (`schema.ts`), resilient `pg` connection pool (`index.ts`), user/audit repository (`repository.ts`), and idempotent enterprise seeders (`seed.ts`, `oneCloudHubSeed.ts`, `richSeedData.ts`, `orgDirectorySeed.ts`).

---

## 3. Backend and API Architecture

### Request-Processing Flow

Every incoming HTTP request to port `3000` traverses the Express pipeline in `server.ts` in this verified order:

1. **Server Hardening**: `app.disable('x-powered-by')` and `app.set('trust proxy', 1)` (Cloud Run / reverse-proxy IP & protocol awareness).
2. **Security Headers & CSP Middleware (`server.ts:1265`)**: Attaches `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy`, and conditional `Strict-Transport-Security` when served over HTTPS (`req.secure` or `x-forwarded-proto === 'https'`).
3. **Body Parsing (`server.ts:1279`)**: `express.json({ limit: '5mb', verify })` captures `req.rawBody` on every JSON request so HMAC webhook signatures (Slack, Jira, Confluence) can be verified against raw bytes.
4. **In-Memory Sliding-Window Rate Limiters (`server.ts:1288-1326`, `9808`)**:
   - `authRateLimiter`: `30 req / 60s` per IP on `/api/auth/persona-login`, `/api/auth/demo-admin-login`, `/api/auth/refresh`.
   - `contactRateLimiter`: `10 req / 5 min` per IP on `/api/public/contact`.
   - `webhookLimiter`: `180 req / 60s` per IP on `/api/webhooks/{microsoft-graph,slack,jira,confluence}`.
5. **Authentication & Authorization Middleware (`src/middleware/auth.ts`)**:
   - `requireAuthenticatedIdentity`: Verifies `Authorization: Bearer <token>` without blocking `pending` accounts (used by `/api/app/onboarding/me`).
   - `requireAuth`: Verifies Bearer token, loads the canonical user row from PostgreSQL `users`, blocks `ACCOUNT_REMOVED` (`403`), `ACCOUNT_DEACTIVATED` (`403`), and `ACCOUNT_PENDING` (`403`), and attaches canonical `role`, `department`, `status`, and `uid` onto `req.user`.
   - `requireAuthOrOnlyOffice` (`server.ts`): Allows either standard `requireAuth` or a verified short-lived `ooToken` query parameter (5-minute TTL, document-scoped) so OnlyOffice Document Server can fetch raw bytes from `/raw-file`.
   - Route handlers perform fine-grained RBAC checks via `src/utils/rbac.ts` (`hasPermission`, `canPerformBulkAction`, `canAssembleDeck`, `canManageUsers`) and document visibility checks via `canAccessDocument` (`src/utils/knowledgeEngine.ts`).
6. **File Upload Middleware (`multer`, `server.ts:202`)**: Single-file multipart upload stored in memory (`memoryStorage`, `25 MB` max file size) for `/api/app/documents/upload` and `/api/app/documents/:id/replace`.
7. **Error Handling & Fallbacks (`server.ts:11310-11340`)**:
   - Global Express error middleware handles `LIMIT_FILE_SIZE` (`413`), malformed JSON (`400`), and unexpected errors (`500`).
   - `app.use('/api', ...)` returns a structured JSON `404` for unknown API paths so clients never receive HTML for mistyped `/api/*` endpoints.
   - All remaining `GET` requests fall through to Vite dev middlewares or `dist/index.html`.

### API Route Groups Summary (120 Total Endpoints)

| Route Group | Count | Auth | Representative Endpoints |
| --- | :---: | --- | --- |
| **Health & Public** | 3 | Public | `GET /api/health`, `POST /api/public/contact`, `GET /api/preview/snapshot` |
| **Auth, Sessions & Entra SSO** | 12 | Public / Cookie / `requireAuthenticatedIdentity` | `POST /api/auth/persona-login`, `/demo-admin-login`, `GET /api/auth/session`, `POST /api/auth/refresh`, `POST /api/auth/logout`, `GET /api/auth/microsoft/{status,url}`, `GET /auth/callback`, `GET /api/app/onboarding/me`, `POST /api/app/onboarding/complete` |
| **Bootstrap & Directory** | 3 | `requireAuth` | `GET /api/app/bootstrap`, `GET/POST /api/app/org-directory` |
| **Documents, Versions & Comments** | 15 | `requireAuth` | `GET /api/app/documents`, `/:id`, `POST /upload`, `/:id/replace`, `/bulk`, `PATCH /:id`, `POST /:id/localize`, `GET/POST/PATCH/DELETE /:id/comments`, `/:id/activity`, `/:id/download`, `/versions/:versionId/{download,restore}` |
| **Raw File Preview & OnlyOffice** | 8 | `requireAuth` / `requireAuthOrOnlyOffice` / Public | `GET /api{/app}/documents/:id/raw-file`, `/versions/:versionId/raw-file`, `/:id/onlyoffice-token`, `GET /api{/app}/onlyoffice/health` |
| **Assemble Deck (PPTX)** | 11 | `requireAuth` | `GET /api/app/deck-assembly/{catalog,history,drafts,bookmarks,download/:assemblyId}`, `POST /drafts`, `/bookmarks/toggle`, `/search`, `/assemble`, `PATCH/DELETE /drafts/:draftId` |
| **Governance, Verification, Deal Kits & Collections** | 16 | `requireAuth` | `GET /api/app/governance`, `POST /documents/:id/{governance,verify}`, `POST /verification/{bulk-verify,send-reminders}`, `GET /governance/staleness-reminders`, CRUD `/deal-kits`, CRUD `/collections` & `/collections/:id/items` |
| **AI Search, RAG Assistant (SSE), Prompts & Apps** | 16 | `requireAuth` | `POST /api/app/documents/:id/{summarize,summarize/stream,ask,ask/stream}`, `POST /api/app/search`, `/search/overview/stream`, `GET/PATCH/DELETE /api/app/assistant/sessions*`, `POST /assistant/{ask,ask/stream}`, `GET /knowledge-graph`, CRUD `/prompts`, `/apps` |
| **Connectors, Realtime Sync & Webhooks** | 13 | `requireAuth` / `webhookLimiter` | `GET /api/app/sync/{stream,freshness}`, `POST /api/webhooks/{microsoft-graph,slack,jira,confluence}`, `GET/PATCH /api/app/connectors*`, `POST /:id/{sync,subscribe,reconcile}`, `PATCH /api/app/migration/:id` |
| **Live Google Drive & Gmail Indexing** | 6 | `requireAuth` | `POST /api/app/google-drive/{status,index}`, `DELETE /google-drive/index/:fileId`, `POST /api/app/gmail/{status,index}`, `DELETE /gmail/index/:messageId` |
| **Notifications, Analytics & Admin** | 17 | `requireAuth` | `GET/PATCH/POST/DELETE /api/app/notifications*`, `GET /api/app/analytics`, `GET /api/app/admin`, `PATCH /admin/rollout/:id`, `POST /admin/users/{invite,bulk-invite}`, `PATCH/DELETE /admin/users/:id`, `POST/DELETE /admin/categories*`, `PATCH /admin/settings` |

> For the full endpoint-by-endpoint contract, see **[docs/CODE_REFERENCE.md](./CODE_REFERENCE.md#1-server-api-routes-serverts)**.

---

## 4. Database Design Summary

PostgreSQL serves as the single authoritative transactional store, accessed via Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`).

- **23 Relational Tables** covering identity (`users`, `org_directory`), taxonomy & content (`categories`, `documents`, `document_versions`, `document_files`), governance & collaboration (`approval_actions`, `document_comments`, `notifications`, `rollout_milestones`), curation & output (`collections`, `collection_items`, `deal_kits`, `assembled_decks`), AI & analytics (`chat_sessions`, `chat_messages`, `prompts`, `custom_apps`, `search_logs`, `audit_logs`), connectors (`connectors`, `connector_sync_logs`), and key-value JSONB configuration/state (`org_settings`).
- **2 Drizzle Relations** (`documentsRelations`, `collectionsRelations`) and **10 enforced foreign keys** (`ON DELETE CASCADE` for child artifacts like `document_versions`, `document_files`, `approval_actions`, `document_comments`, `connector_sync_logs`, `chat_messages`, `collection_items.collection_id`; `ON DELETE SET NULL` for `documents.category_id`, `notifications.document_id`, `collection_items.document_id`).
- **Resilient Pool**: `src/db/index.ts` configures a singleton `pg.Pool` (`max: 10`, `keepAlive: true`, `connectionTimeoutMillis: 30_000`, `idleTimeoutMillis: 10_000`, `maxLifetimeSeconds: 180`) with an automatic **3-retry exponential backoff** (`250ms`, `800ms`, `2000ms`) for transient disconnects and Cloud SQL scale-to-zero wake-up errors (`57P01`, `57P02`, `57P03`, `08000`, `08003`, `08006`, `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `EPIPE`).
- **Schema Management**: Managed via `npx drizzle-kit push --config src/db/drizzle.config.ts` using separate admin credentials (`SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`).

> For the full Mermaid ERD, column-level specification, JSONB state buckets, and indexing findings, see **[docs/DATABASE_DESIGN.md](./DATABASE_DESIGN.md)**.

---

## 5. Authentication and Security Architecture

### Supported Authentication Flows

1. **Microsoft Entra ID OAuth 2.0 + PKCE SSO** (`src/lib/microsoftOAuth.ts`, `server.ts`):
   - `GET /api/auth/microsoft/url` generates a cryptographically random `state`, `nonce`, and PKCE `code_verifier` / `code_challenge` (`S256`), stores the transaction in a signed `HttpOnly` cookie, and returns the Microsoft authorize URL.
   - `GET /auth/callback` validates state, exchanges the authorization code at Microsoft's `/oauth2/v2.0/token` endpoint, decodes the ID token / queries Graph `/me`, reconciles the user in PostgreSQL `users` (`getOrCreateUser`), mints a 1CH ATLAS access token + `HttpOnly` refresh cookie (`atlas_refresh`), and returns a callback HTML page that posts completion back to the SPA.
2. **Persona & Non-Production Demo Admin Login** (`src/lib/personaAuth.ts`, `server.ts`):
   - `POST /api/auth/persona-login` enforces same-origin checks (`Origin` / `Referer` validation) and verifies `DEMO_PERSONA_PASSWORD` using `crypto.scryptSync` + `crypto.timingSafeEqual`.
   - `POST /api/auth/demo-admin-login` is gated by `DISABLE_DEMO_ADMIN_LOGIN` (disabled when `"true"`) and verifies `DEMO_ADMIN_PASSWORD` with constant-time comparison.
3. **Firebase Authentication** (`src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `src/middleware/auth.ts`):
   - `verifyBearerToken` first checks for `persona.`-prefixed custom HMAC JWTs; otherwise it validates standard JWTs via `firebase-admin` `auth.verifyIdToken(token)`. Malformed or unsigned tokens are rejected with `401`.
   - Browser-direct Google Drive & Gmail connectors use Firebase `GoogleAuthProvider` popups (`src/lib/googleDriveAuth.tsx`) requesting `drive.file`, `drive.readonly`, and `gmail.modify`, holding the Google OAuth access token **strictly in browser memory** (never persisted to `localStorage` or PostgreSQL).

### Session Management & Signing

- **Access Token**: HMAC-SHA256 (`persona.<base64url-payload>.<base64url-sig>`), **4-hour TTL** (`ACCESS_TOKEN_TTL_MS`), held in browser memory by `src/lib/firebase.ts`.
- **Refresh Cookie**: Signed `HttpOnly`, `SameSite=None; Secure` (on HTTPS) or `SameSite=Lax` (local HTTP) cookie with **7-day TTL** (`REFRESH_TOKEN_TTL_MS`), rotated via `POST /api/auth/refresh` and cleared via `POST /api/auth/logout`.
- **Secret Resolution Order (`src/lib/personaAuth.ts`)**: `process.env.SESSION_SECRET` → persisted `org_settings.key = 'auth_signing_secret'` loaded at server boot → ephemeral in-memory random fallback.

### Role-Based Access Control (RBAC)

Defined in `src/utils/rbac.ts` and enforced identically on client and server:
- **4 Canonical Active Roles**: `admin`, `presales`, `sales`, `delivery` (plus blocked `pending` and `deactivated` account states).
- **14 Granular Capabilities**: `sales` and `delivery` share read/search/assistant/comment/deck-assembly access; `presales` adds upload, edit, localization, and non-approve bulk actions; `admin` adds governance approval, content verification, user management, settings/connectors, and full bulk approval.
- **Document Visibility**: `canAccessDocument()` in `src/utils/knowledgeEngine.ts` enforces `accessLevel` (`public`, `department`, `restricted`) and `allowedDepartments` against the caller's canonical role and department on list, search, detail, download, and AI RAG endpoints.

### Security-Sensitive Environment Variables

| Variable(s) | Sensitivity & Impact |
| --- | --- |
| `SESSION_SECRET` | Signs all access/refresh JWTs and derives Graph webhook fallback clientState |
| `SQL_PASSWORD`, `SQL_ADMIN_PASSWORD` | Full runtime and DDL access to PostgreSQL |
| `GEMINI_API_KEY` | Billable Google Gemini API access |
| `DEMO_ADMIN_PASSWORD`, `DEMO_PERSONA_PASSWORD`, `DISABLE_DEMO_ADMIN_LOGIN` | Controls non-production demo logins; must set `DISABLE_DEMO_ADMIN_LOGIN="true"` in production |
| `ONLYOFFICE_JWT_SECRET` | Shared secret signing OnlyOffice editor JWTs |
| `MS_GRAPH_CLIENT_SECRET`, `MS_GRAPH_WEBHOOK_CLIENT_STATE` | Entra ID confidential client credentials and Graph webhook validation |
| `SLACK_BOT_TOKEN`, `SLACK_SIGNING_SECRET`, `CONFLUENCE_*`, `JIRA_*`, `GOOGLE_WORKSPACE_ACCESS_TOKEN`, `NOTION_API_KEY`, `DROPBOX_ACCESS_TOKEN` | Enterprise SaaS read/webhook tokens |

### Verified Security Protections & Remaining Considerations

1. **Gated Public Preview Snapshot**: `GET /api/preview/snapshot` is rate-limited (`60 req / 60s`), strips full document body `content`, and defaults to **disabled (`403`) when `NODE_ENV="production"`** unless `ENABLE_PUBLIC_PREVIEW_SNAPSHOT="true"` is explicitly configured.
2. **Production Demo-Login Defaults**: `isDemoAdminLoginEnabled()` in `src/lib/personaAuth.ts` defaults to **disabled (`false`) when `NODE_ENV="production"`** unless explicitly opted in; `SESSION_SECRET` missing in production logs a clear startup warning.
3. **Dynamic CSP Directives**: `Content-Security-Policy` dynamically loads `authDomain` from `firebase-applet-config.json` rather than hardcoding a single project host; `'unsafe-inline'` and `'unsafe-eval'` remain required for Vite dev tooling and client-side PDF/Office renderers.
4. **Fail-Closed OnlyOffice Configuration**: OnlyOffice is treated as configured only when **both** `ONLYOFFICE_SERVER_URL` and `ONLYOFFICE_JWT_SECRET` are explicitly set (no ephemeral secret fallback), and the health check blocks cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`).
5. **Process-Local Rate Limiting**: `createRateLimiter` stores request counters in a Node.js `Map`; behind multiple container replicas, limits apply per instance rather than globally.
6. **Configurable Drizzle Migration TLS**: `src/db/drizzle.config.ts` defaults to `ssl: false` for local/Cloud SQL proxy and enables TLS via `SQL_SSL="true"`.

---

## 6. External Integrations Summary

All verified integrations are documented in full (endpoints, auth, env vars, data flows, and live vs. scaffolded status) in **[docs/INTEGRATIONS.md](./INTEGRATIONS.md)**:

- **PostgreSQL** (required): Primary database via `pg` + Drizzle ORM.
- **Google Gemini API (`@google/genai`)** (required for AI features): Classification, semantic embeddings (`gemini-embedding-2`), streaming search overviews, whole-document summaries, and grounded RAG chat (`gemini-3.5-flash-lite`, `gemini-4-hydrogen`).
- **Firebase Auth + Google Drive v3 / Gmail v1** (live browser-direct): Popup Google OAuth in `src/lib/googleDriveAuth.tsx` with direct browser CRUD + server-side ATLAS Search indexing (`/api/app/google-drive/*`, `/api/app/gmail/*`).
- **Microsoft Entra ID & Microsoft Graph** (env-configured): OAuth 2.0 + PKCE SSO plus live delta sync and real-time webhook subscriptions for SharePoint, OneDrive, Teams, and Outlook.
- **OnlyOffice Document Server** (optional): JWT-signed viewer/editor config (`/onlyoffice-token`) and short-lived `ooToken` raw-file fetch (`/raw-file`). Automatically falls back to built-in `RealDocViewer` when unconfigured.
- **Slack, Confluence, Jira** (env-configured): Verified webhook signature handlers + live REST sync adapters in `src/lib/realtimeSyncEngine.ts`.
- **Notion & Dropbox** (env-configured): Live incremental REST delta sync adapters (`fetchNotionDelta`, `fetchDropboxDelta`) in `src/lib/realtimeSyncEngine.ts`.

---

## 7. Data Flow Summary

Core workflows — including validation, database persistence, streaming, and error recovery — are illustrated with Mermaid sequence diagrams in **[docs/DATA_FLOWS.md](./DATA_FLOWS.md)**:

1. **Authentication & Refresh Lifecycle** (Entra ID PKCE SSO, Persona/Demo JWT, Firebase ID Token, and `authFetch` transparent 401 refresh).
2. **Document Upload, Text Extraction, Dual Binary Storage & Governance Versioning**.
3. **Hybrid Enterprise Search + Streaming AI Overview & Grounded RAG Assistant SSE** (with `MetaStreamSplitter`).
4. **Connector Real-Time Webhooks, Delta Sync & Browser-Direct Google Drive/Gmail Indexing**.
5. **Assemble Deck Verbatim OOXML PPTX Compilation & Draft Drift Diffing**.
6. **Document Viewing (`RealDocViewer` vs. Optional OnlyOffice `ooToken` Flow)**.

---

## 8. Deployment and Infrastructure Design

### Runtime Architecture

- **Process Model**: Single Node.js HTTP server (`tsx server.ts`) bound to `0.0.0.0:${APP_PORT}` (`process.env.APP_PORT`, defaulting to `3000`; avoids colliding with reverse-proxy `PORT=8080`).
- **HTTP Server Timeouts (`server.ts:11351-11354`)**: Tuned for Google Cloud Run / reverse proxies: `keepAliveTimeout = 65_000ms`, `headersTimeout = 66_000ms`, `requestTimeout = 180_000ms` (accommodating multipart uploads and streaming AI responses).
- **Graceful Shutdown (`server.ts:11357-11367`)**: Handles `SIGTERM` and `SIGINT` by closing the HTTP server with a 5-second forced-exit safeguard.
- **Background Jobs & Timers**:
  - **Boot + 10 seconds (one-shot)**: `syncDocumentBinariesWithPostgres()` reconciles local `uploads/` / bundled sample files with `document_files` rows in PostgreSQL.
  - **Boot + 15 seconds, then every 30 minutes (`setInterval`)**: `startSubscriptionMaintenance()` (`src/lib/realtimeSyncEngine.ts`) renews expiring Microsoft Graph webhook subscriptions and triggers `delta_recovery` syncs for connectors flagged `needsRecovery: true`.
  - **Per-Client SSE Heartbeat**: `SyncEventHub` sends periodic keep-alive comments to connected `/api/app/sync/stream` clients.

### Build, Start & Deployment Pipeline

| Phase | Command (`package.json`) | Behavior |
| --- | --- | --- |
| **Install** | `npm install` | Installs runtime + dev dependencies |
| **Schema Push** | `npx drizzle-kit push --config src/db/drizzle.config.ts` | Applies `src/db/schema.ts` to PostgreSQL `public` schema |
| **Development** | `npm run dev` (`tsx server.ts`) | Starts Express on `:3000` with `vite.middlewares` (respects `DISABLE_HMR`) |
| **Type-Check** | `npm run lint` (`tsc --noEmit`) | Verifies TypeScript across frontend & server |
| **Unit Tests** | `npm test` | Runs 113 `node:test` cases via `tsx --test` |
| **Production Build** | `npm run build` (`vite build`) | Bundles React SPA into `dist/` and copies unbundled `src/assets` via custom Vite plugin |
| **Production Start** | `NODE_ENV=production npm run start` | Runs `tsx server.ts` serving API + static `dist/` SPA on `APP_PORT` (default `3000`) |

### Infrastructure Dependencies & Constraints

- **Required**: Node.js LTS, reachable PostgreSQL instance (supporting runtime and admin users), `GEMINI_API_KEY` (for AI features).
- **Optional**: External OnlyOffice Document Server, Microsoft Entra ID App Registration, Firebase Auth project (`firebase-applet-config.json`), and SaaS connector credentials.
- **Bundle Size Constraint**: Workspace media (`uploads/` ~141 MB + `public/` ~54 MB) approaches Cloud Run's 250 MB deployment artifact ceiling; large binaries should be pruned or moved to object storage before production publishing.

---

## 9. Existing Implementation vs. Recommended Future Improvements

The table below clearly separates verified current implementation from recommended architectural improvements (none of the recommendations below have been implemented yet):

| Area | Existing Implementation (Verified) | Recommended Future Improvement |
| --- | --- | --- |
| **Server Modularity** | Monolithic `server.ts` (~11,400 lines) with 114 inline routes plus 2 extracted Google route modules | Split `server.ts` into domain Express routers (`auth`, `documents`, `governance`, `assistant`, `deckAssembly`, `connectors`, `admin`) |
| **Database Migrations** | Direct `drizzle-kit push` (all 23 tables + 20 B-tree indexes, `SQL_SSL` configurable) with no checked-in SQL files under `drizzle/` | Generate versioned SQL migrations (`drizzle-kit generate`) for audited production rollback history |
| **Binary Storage** | Dual local disk (`uploads/`) + base64 strings inside PostgreSQL (`document_files`, `assembled_decks`) | Offload binaries to object storage (GCS / S3) and store signed object keys in PostgreSQL to reduce DB bloat and container bundle size |
| **Multi-Instance State** | In-memory `Map` rate limiters, embedding LRU cache, Gemini 429 cooldown map, and SSE `SyncEventHub` | Externalize rate limits, caches, and SSE pub/sub to Redis when scaling beyond 1 server instance |
| **Vector Search** | Embeddings stored as JSONB `number[]` in `documents.embedding` with in-process cosine scoring | Migrate to PostgreSQL `pgvector` extension with HNSW/IVFFlat index as corpus scales past thousands of documents |
| **Graph Profile Photos** | `org_directory.photo_url` is nullable | Wire `/users/{id}/photo/$value` sync when Microsoft Graph credentials are provisioned |

---

## 10. Deferred Infrastructure & Scaling Roadmap (Remaining Items)

The items below require external infrastructure provisioning, tenant permissions, or architectural refactoring beyond single-container application code. They are **not yet implemented** and should be planned prior to large-scale multi-replica production rollout:

### 1. External Cloud Object Storage for Uploaded & Compiled Binaries
- **Current State:** Uploaded documents (`uploads/` + `document_files.content_base64`) and compiled PowerPoint decks (`assembled_decks.content_base64`) are stored on local container disk and as base64 text in PostgreSQL. Local media (`uploads/` ~141 MB + `public/` ~54 MB) also approaches Cloud Run's 250 MB publishing limit.
- **External Prerequisite:** Provision a managed object storage bucket (Google Cloud Storage or Amazon S3) with IAM service account permissions and lifecycle policies.
- **Target Migration Path:**
  - Replace base64 writes in `persistDocumentBinaryToDb()` and `POST /api/app/deck-assembly/assemble` with object-store uploads keyed by `documents/{docId}/v{version}/{fileName}` and `assembled/{assemblyId}.pptx`.
  - Store object keys (and checksums) in `document_files` / `assembled_decks` and stream via short-lived signed URLs or server-streamed downloads.
  - Prune local `uploads/` and move large static videos/reference media under `public/` to CDN/bucket hosting.

### 2. Redis Backing Store for Multi-Replica Horizontal Scaling
- **Current State:** `createRateLimiter` IP windows (`server.ts`), query embedding LRU cache and 5-minute Gemini 429 cooldown map (`src/lib/gemini.ts`), preview snapshot cache (`server.ts`), and `SyncEventHub` SSE client registry (`src/lib/realtimeSyncEngine.ts`) are stored in Node.js process memory.
- **External Prerequisite:** Provision a managed Redis instance (e.g., Memorystore for Redis or Upstash) reachable from all container replicas.
- **Target Migration Path:**
  - Back rate limiters (`auth`, `contact`, `preview`, `webhooks`) with Redis sliding-window counters so limits apply globally across replicas.
  - Share Gemini embedding cache and 429 cooldown keys across instances to avoid duplicate API spend.
  - Fan out connector freshness updates over Redis Pub/Sub so SSE clients connected to any replica receive real-time webhook sync events.

### 3. Microsoft Graph Employee Profile Photo Sync
- **Current State:** `org_directory.photo_url` is nullable; UI components gracefully render normalized initials via `src/utils/userInitials.ts`.
- **External Prerequisite:** Configured Microsoft Entra ID app registration (`MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`) with admin-consented `User.Read.All` application permission, plus an object storage bucket (or CDN path) to host cached avatars.
- **Target Migration Path:** Add a scheduled sync step calling `GET https://graph.microsoft.com/v1.0/users/{email}/photo/$value`, storing resized avatars in object storage (not raw base64 in PostgreSQL), and persisting the public/signed URL into `org_directory.photo_url`.

### 4. PostgreSQL `pgvector` Indexing & Versioned SQL Migrations
- **Current State:** All 23 tables and 20 B-tree secondary indexes are live in PostgreSQL via `drizzle-kit push`, while document embeddings (`documents.embedding`) are stored as JSONB `number[]` and scored in Node.js memory.
- **External Prerequisite:** Enable the `vector` extension (`CREATE EXTENSION IF NOT EXISTS vector;`) on the target PostgreSQL instance when corpus volume scales into the thousands of documents.
- **Target Migration Path:**
  - Introduce versioned SQL migrations via `npx drizzle-kit generate --config src/db/drizzle.config.ts` committed under `drizzle/` for audited production rollouts and rollbacks.
  - Migrate `documents.embedding` to a native `vector(768)` / `vector(1536)` column with an HNSW cosine index to move top-K semantic retrieval into PostgreSQL.

### 5. Monolithic Server Decomposition
- **Current State:** `server.ts` (~11,400 lines) hosts middleware, helpers, and 114 inline Express routes alongside 2 extracted Google route modules (`googleDriveRoutes.ts`, `gmailRoutes.ts`).
- **Target Migration Path:** Incrementally extract cohesive Express routers under `src/routes/` (`auth.ts`, `documents.ts`, `governance.ts`, `assistant.ts`, `deckAssembly.ts`, `connectors.ts`, `admin.ts`) while keeping shared middleware (`auth.ts`) and pure business logic (`src/utils/*`) unchanged.
