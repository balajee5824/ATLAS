# 1CH ATLAS — Component & Technical Architecture

> Companion to **[docs/SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md)**. Provides the verified component architecture diagram, frontend-to-backend/API mapping across all 14 workspace screens and 22 hub components, Express middleware execution order, and client-side rendering/code-splitting internals.

---

## 1. Component Architecture Diagram

```mermaid
flowchart LR
    subgraph Entry["Entry & Routing (src/)"]
        Main["main.tsx"]
        App["App.tsx\n(Landing vs Workspace Switcher\n+ URL Screen Parser)"]
        Main --> App
    end

    subgraph PublicUI["Public Landing (src/components/, 15 files)"]
        PubShell["Navbar, Hero, Capabilities,\nCoverage, GraphIntelligence,\nUseCases, WhoWeServe,\nTrustedPartners, Footer"]
        PubModals["ContactModal, DemoModal,\nLoader"]
        App --> PubShell
        PubShell --> PubModals
    end

    subgraph WorkspaceUI["Authenticated Workspace (src/hub/)"]
        Shell["WorkspaceShell.tsx\n(Nav, Mobile Drawer, Auth Gate,\nCmd+K, SSE Freshness, Toasts)"]
        AuthGate["PersonaLoginView +\nOnboardingScreens"]
        CoreScreens["Core Knowledge Screens:\nHomeDashboard, EnterpriseSearch,\nKnowledgeLibrary, DocumentView,\nDocumentUpload"]
        AiScreens["AI & Sales Enablement:\nAiAssistant, DeckCompiler,\nCollectionsHub, DirectoryHub"]
        GovAdminScreens["Governance & Admin:\nGovernanceHub, VerificationHub,\nAnalyticsDashboard, ConnectorsHub,\nAdminHub"]
        SharedComps["22 Reusable Hub Components:\nRealDocViewer, DocumentAnnotationsPanel,\nDocumentChatPanel, CommandPalette,\nSlideDiffModal, VersionCompareView,\nGoogleDriveLivePanel, GmailLivePanel,\nUserManagementPanel, etc."]
        HubApi["src/hub/api.ts\n(Typed hubApi + SSE Consumer)"]
        AuthClient["src/lib/firebase.ts\n(In-memory Token + authFetch)\n& googleDriveAuth.tsx"]

        App --> Shell
        Shell --> AuthGate
        Shell -->|"React.lazy()"| CoreScreens
        Shell -->|"React.lazy()"| AiScreens
        Shell -->|"React.lazy()"| GovAdminScreens
        CoreScreens --> SharedComps
        AiScreens --> SharedComps
        GovAdminScreens --> SharedComps
        SharedComps --> HubApi
        CoreScreens --> HubApi
        AiScreens --> HubApi
        GovAdminScreens --> HubApi
        HubApi --> AuthClient
    end

    subgraph Backend["Express Backend (server.ts + src/lib/ + src/middleware/)"]
        MW["Middleware Pipeline:\nSecurity/CSP → JSON+rawBody →\nRate Limiters → Auth/RBAC → Multer"]
        DomainHandlers["REST & SSE Handlers (120 routes)\nserver.ts + googleDriveRoutes.ts\n+ gmailRoutes.ts"]
        Services["Service Libraries:\ngemini.ts, pptxCompiler.ts,\nrealtimeSyncEngine.ts,\nmicrosoftOAuth.ts, personaAuth.ts"]
        Utils["Shared Pure Engines (src/utils/):\nrbac.ts, knowledgeEngine.ts,\ndeckAssembly.ts, extractDocumentText.ts,\nrealtimeSync.ts, orgChart.ts"]
        DBLayer["Persistence Layer (src/db/):\nindex.ts, schema.ts,\nrepository.ts, seed.ts"]

        MW --> DomainHandlers
        DomainHandlers --> Services
        DomainHandlers --> Utils
        DomainHandlers --> DBLayer
        Services --> DBLayer
        Services --> Utils
    end

    AuthClient <-->|"HTTP / Cookies / SSE"| MW
```

---

## 2. Frontend Architecture & Code Splitting

### Entry & View Switching (`src/main.tsx`, `src/App.tsx`)

- `src/main.tsx` mounts `<App />` and wraps Google Workspace OAuth context where needed.
- `src/App.tsx` parses URL query/path state (`?screen=...`, `/auth/callback` popup handoff) and switches between the public marketing landing page and `<WorkspaceShell />`.
- On boot, `src/lib/firebase.ts` runs `restoreSessionOnBoot()`, calling `GET /api/auth/session` (using the `HttpOnly` refresh cookie) to rehydrate an in-memory access token without exposing tokens to `localStorage`.

### Workspace Shell (`src/hub/WorkspaceShell.tsx`, 2,403 lines)

`WorkspaceShell.tsx` is the central client orchestrator responsible for:
- **Session & Onboarding Gating**: Renders `PersonaLoginView` when signed out, `PendingApprovalView` / `AccountDeactivatedView` when `AccountBlockedError` is thrown by `/api/app/bootstrap`, and `FirstLoginWelcomeModal` when `onboardingCompletedAt` is null.
- **RBAC Navigation**: Filters sidebar and mobile drawer links through `canAccessScreen(role, screenId)` from `src/utils/rbac.ts`.
- **Lazy Screen Loading**: Uses `React.lazy()` + `<Suspense>` + `<ErrorBoundary>` so heavy modules (`AnalyticsDashboard` with `recharts`, `RealDocViewer` with `pdfjs-dist`/`xlsx`/`docx-preview`, `DeckCompiler`, `AdminHub`, `ConnectorsHub`) load on demand.
- **Global Overlay Services**: Hosts `<CommandPalette />` (`⌘K`/`Ctrl+K`), `<PermissionsModal />`, `<AssembleDeckModal />`, bottom-center toast notifications (`GleanBrand.tsx`), and the `/api/app/sync/stream` SSE subscription for live connector freshness updates.

### Client-Side Document Viewing (`RealDocViewer.tsx` & `PptxSlideThumbnail.tsx`)

Rather than requiring a server-side LibreOffice or CloudConvert pipeline, 1CH ATLAS renders uploaded documents directly in the browser:
- **PDF**: `pdfjs-dist` canvas rendering with page navigation and zoom.
- **PPTX**: `jszip` + `src/utils/pptxSlideLayout.ts` + `@meshesha/pptxjs` DOM/canvas rendering with thumbnail caching (`PptxSlideThumbnail.tsx`).
- **DOCX**: `docx-preview` / `mammoth` sanitized with `dompurify`.
- **XLSX / CSV**: `xlsx` SheetJS parsing + `src/utils/viewerLayout.ts` sheet sanitization.
- **Markdown / Text**: `MarkdownRenderer.tsx` (React-safe markdown + clickable citation pills).
- **Optional OnlyOffice Mode**: When `GET /api/onlyoffice/health` reports configured, the viewer can request a signed editor JWT via `GET /api/documents/:id/onlyoffice-token`.

### Build & Asset Pipeline (`vite.config.ts`)

- Plugins: `@vitejs/plugin-react`, `@tailwindcss/vite`, and a custom `copy-unbundled-src-assets` plugin that copies `src/assets` into `dist/` during production builds.
- `server.hmr` and `server.watch` honor `process.env.DISABLE_HMR === 'true'` for hosted preview/iframe stability.

---

## 3. Frontend-to-Backend & Database Component Mapping

### Public Landing Components (`src/components/`)

| Component(s) | Responsibility | Backend API / Storage |
| --- | --- | --- |
| `Hero`, `Navbar`, `Capabilities`, `Coverage`, `GraphIntelligence`, `UseCases`, `WhoWeServe`, `TrustedPartners`, `Footer`, `Reveal`, `Chip`, `Loader` | Public marketing showcase, interactive graph preview, deep-link triggers into workspace screens | Static assets (`public/assets/*`, `public/videos/*`), `sessionStorage` (`1ch_atlas_loader_seen`), optional `GET /api/preview/snapshot` |
| `ContactModal`, `DemoModal` | IT Support & demo inquiry submission with Escape/backdrop dismissal & ARIA dialog roles | `POST /api/public/contact` (`contactRateLimiter`) → `audit_logs` / `notifications` |
| `CookieBanner` | Present in `src/components/CookieBanner.tsx`; currently unused / not mounted | None |

### Authenticated Workspace Screens (`src/hub/screens/`, 14 Screens)

| Screen | Gate (`rbac.ts`) | Key Child Components | Primary Backend API Routes | Primary DB Tables / Services |
| --- | --- | --- | --- | --- |
| **HomeDashboard** | All active roles | `DealKitsPanel`, `StalenessBadge`, `GleanBrand` | `GET /api/app/bootstrap`, `GET/POST/DELETE /api/app/deal-kits*`, `GET /api/app/notifications` | `documents`, `deal_kits`, `collections`, `notifications`, `categories` |
| **EnterpriseSearch** | All active roles | `MarkdownRenderer`, `StalenessBadge` | `POST /api/app/search`, `POST /api/app/search/overview/stream` (SSE) | `documents`, `search_logs`, `gemini.ts`, `knowledgeEngine.ts` |
| **AiAssistant** | All active roles | `MarkdownRenderer` | `GET/PATCH/DELETE /api/app/assistant/sessions*`, `POST /api/app/assistant/{ask,ask/stream}`, `GET/POST/PATCH /api/app/prompts*`, `GET/POST /api/app/apps` | `chat_sessions`, `chat_messages`, `prompts`, `custom_apps`, `documents`, `org_settings` (`prompt_sharing_v1`), `gemini.ts` |
| **KnowledgeLibrary** | All active roles | `BulkActionsBar`, `StalenessBadge`, `AssembleDeckModal` | `GET /api/app/documents`, `POST /api/app/documents/bulk`, `GET /api/app/collections` | `documents`, `categories`, `approval_actions`, `audit_logs` |
| **DocumentUpload** | `upload_documents` (`admin`, `presales`) | — (uses `src/utils/uploadQueue.ts`) | `POST /api/app/documents/upload` (multipart `multer`) | `documents`, `document_versions`, `document_files`, `uploads/`, `extractDocumentText.ts`, `gemini.ts` |
| **DocumentView** | All active roles (`doc-preview`); edit/approve actions RBAC-gated | `RealDocViewer`, `DocumentAnnotationsPanel`, `DocumentChatPanel`, `VersionCompareView`, `StalenessBadge` | `GET/PATCH /api/app/documents/:id`, `POST /:id/replace`, `POST /:id/localize`, `GET/POST/PATCH/DELETE /:id/comments*`, `GET /:id/activity`, `GET /:id/download`, `GET /api{/app}/documents/:id/raw-file`, `GET /:id/onlyoffice-token`, `POST /:id/{summarize,ask}{,/stream}`, `POST /:id/versions/:versionId/restore`, `POST /:id/{governance,verify}` | `documents`, `document_versions`, `document_files`, `document_comments`, `approval_actions`, `org_settings` (`doc_annotations_meta_v1`), `gemini.ts` |
| **DeckCompiler** | `canAssembleDeck` (all 4 active roles) | `PptxSlideThumbnail`, `SlideDiffModal`, `SlideThumbnailReviewModal` | `GET /api/app/deck-assembly/{catalog,history,drafts,bookmarks,download/:assemblyId}`, `POST /drafts`, `/bookmarks/toggle`, `/search`, `/assemble`, `PATCH/DELETE /drafts/:draftId` | `documents`, `document_files`, `assembled_decks`, `org_settings` (`deck_assembly_drafts_v1`, `deck_slide_bookmarks_v1`, `deck_assembly_gaps_v1`), `pptxCompiler.ts`, `deckAssembly.ts` |
| **CollectionsHub** | All active roles | — | `GET/POST/PATCH/DELETE /api/app/collections*`, `POST/PATCH/DELETE /api/app/collections/:id/items*` | `collections`, `collection_items`, `documents` |
| **DirectoryHub** | All active roles | — (uses `src/utils/orgChart.ts`, `userInitials.ts`) | `GET/POST /api/app/org-directory` | `org_directory` |
| **VerificationHub** | `verify_content` (`admin`) | `StalenessBadge`, `BulkActionsBar` | `GET /api/app/governance`, `POST /api/app/documents/:id/verify`, `POST /api/app/verification/{bulk-verify,send-reminders}`, `GET /api/app/governance/staleness-reminders` | `documents`, `approval_actions`, `notifications`, `audit_logs` |
| **GovernanceHub** | `approve_governance` (`admin`; `localization` sub-view also `presales`) | `VersionCompareView`, `StalenessBadge` | `GET /api/app/governance`, `POST /api/app/documents/:id/governance`, `POST /api/app/documents/:id/localize`, `POST /api/app/notifications/check-reviews` | `documents`, `document_versions`, `approval_actions`, `notifications`, `audit_logs` |
| **AnalyticsDashboard** | All active roles | Recharts charts, `csvExport.ts` | `GET /api/app/analytics`, `GET /api/app/knowledge-graph` | `documents`, `search_logs`, `audit_logs`, `chat_messages`, `users` |
| **ConnectorsHub** | `manage_settings` (`admin`) | `GoogleDriveLivePanel`, `GmailLivePanel` | `GET/PATCH /api/app/connectors*`, `POST /:id/{sync,subscribe,reconcile}`, `PATCH /api/app/migration/:id`, `GET /api/app/sync/{stream,freshness}`, `POST/DELETE /api/app/google-drive/*`, `POST/DELETE /api/app/gmail/*` | `connectors`, `connector_sync_logs`, `documents`, `org_settings` (`connector_realtime_state_v1`), `realtimeSyncEngine.ts`, `googleDriveRoutes.ts`, `gmailRoutes.ts` |
| **AdminHub** | `manage_settings` (`admin`) | `UserManagementPanel`, `PermissionsModal` | `GET /api/app/admin`, `PATCH /admin/rollout/:id`, `POST /admin/users/{invite,bulk-invite}`, `PATCH/DELETE /admin/users/:id`, `POST/DELETE /admin/categories*`, `PATCH /admin/settings` | `users`, `categories`, `rollout_milestones`, `org_settings` (`organization`), `audit_logs` |

---

## 4. Express Middleware & Request Pipeline (`server.ts`)

```mermaid
flowchart TD
    Req["Incoming HTTP Request (:3000)"] --> Proxy["trust proxy: 1 & disable x-powered-by"]
    Proxy --> Headers["Security Headers + CSP + Conditional HSTS"]
    Headers --> JsonParse["express.json({ limit: '5mb', verify: save rawBody })"]
    JsonParse --> Branch{"Route Prefix?"}

    Branch -->|"/api/auth/{persona-login,demo-admin-login,refresh}"| AuthRL["authRateLimiter (30 req / 60s)"]
    Branch -->|"/api/public/contact"| ContactRL["contactRateLimiter (10 req / 5m)"]
    Branch -->|"/api/webhooks/*"| WebhookRL["webhookLimiter (180 req / 60s) + HMAC/clientState Verify"]
    Branch -->|"/api/app/onboarding/me"| AuthId["requireAuthenticatedIdentity (allows pending)"]
    Branch -->|"/api{/app}/documents/:id/raw-file"| RawAuth["requireAuthOrOnlyOffice (Bearer OR 5m ooToken)"]
    Branch -->|"/api/app/*"| ReqAuth["requireAuth (Bearer JWT/Firebase + DB active check)"]
    Branch -->|"/api/* (unmatched)"| Api404["JSON 404 Handler"]
    Branch -->|"Non-/api GET"| Static["vite.middlewares (dev) OR dist/ + SPA fallback (prod)"]

    ReqAuth --> UploadCheck{"Upload/Replace Route?"}
    UploadCheck -->|"Yes"| Multer["multer memoryStorage (25 MB max)"] --> Handler["Route Handler + RBAC Check"]
    UploadCheck -->|"No"| Handler

    AuthRL --> Handler
    ContactRL --> Handler
    WebhookRL --> Handler
    AuthId --> Handler
    RawAuth --> Handler

    Handler -->|"Thrown Error"| ErrMW["Global Error Middleware (413 / 400 / 500 JSON)"]
    Handler -->|"Success"| Res["JSON / Binary Stream / SSE Response"]
```

---

## 5. Server Library Responsibilities (`src/lib/` & `src/middleware/`)

| Module | Lines (approx.) | Core Responsibility |
| --- | :---: | --- |
| `src/middleware/auth.ts` | 225 | Verifies `Bearer` tokens (`persona.*` HMAC JWT or Firebase Admin ID token), loads canonical DB user, blocks removed/deactivated/pending accounts |
| `src/lib/personaAuth.ts` | 318 | Defines 4 demo personas + optional demo admin, `scryptSync`/`timingSafeEqual` password verification, 4h access & 7d refresh token signing, `SESSION_SECRET` fallback chain |
| `src/lib/microsoftOAuth.ts` | ~260 | Microsoft Entra ID OAuth 2.0 + PKCE state/nonce generation, token exchange, Graph `/me` profile fetch, callback HTML renderer |
| `src/lib/firebase.ts` | 410 | Client-side auth state manager, `restoreSessionOnBoot`, in-memory access token storage, automatic `authFetch` 401 refresh retry |
| `src/lib/firebase-admin.ts` | 11 | Initializes Firebase Admin SDK Auth singleton for server-side ID token verification |
| `src/lib/googleDriveAuth.tsx` | ~220 | React context + Firebase `GoogleAuthProvider` popup flow (`drive.file`, `drive.readonly`, `gmail.modify`), in-memory Google OAuth access token |
| `src/lib/googleDriveRoutes.ts` | ~370 | Registers `POST /api/app/google-drive/{status,index}` and `DELETE /api/app/google-drive/index/:fileId` for syncing browser-fetched Drive items into `documents` |
| `src/lib/gmailRoutes.ts` | ~380 | Registers `POST /api/app/gmail/{status,index}` and `DELETE /api/app/gmail/index/:messageId` for syncing browser-fetched Gmail messages into `documents` |
| `src/lib/gemini.ts` | 1,077 | `@google/genai` integration: `gemini-3.5-flash-lite`, `gemini-4-hydrogen`, `gemini-embedding-2`, 5-min 429 cooldown map, query embedding LRU cache, SSE streaming |
| `src/lib/pptxCompiler.ts` | 1,171 | `jszip` OOXML slide extractor, relationship/media rewriter, and verbatim `.pptx` deck assembler |
| `src/lib/realtimeSyncEngine.ts` | 2,123 | Graph (`sharepoint`, `onedrive`, `outlook`, `teams`), Slack, Jira, and Confluence sync runners, webhook subscription renewal, 30-min maintenance timer, `SyncEventHub` SSE broadcaster |

---

## 6. Automated Test Coverage (`npm test`)

Pure business logic and auth modules are decoupled from Express and React so they run directly under Node's built-in test runner (`tsx --test src/utils/*.test.ts src/lib/*.test.ts src/middleware/*.test.ts`):
- **24 test files / 117 passing tests** covering RBAC (`rbac.test.ts`), search & access control (`knowledgeEngine.test.ts`), deck planning & drift (`deckAssembly.test.ts`, `deckDraftVersioning.test.ts`), SSE metadata splitting (`streamMetaSplitter.test.ts`), webhook verification & ACL mapping (`realtimeSync.test.ts`), auth/JWT/Firebase verification (`auth.test.ts`, `personaAuth.test.ts`, `firebaseAuth.test.ts`), org chart validation (`orgChart.test.ts`), upload queueing (`uploadQueue.test.ts`), viewer layout (`viewerLayout.test.ts`), citations (`citationMatch.test.ts`), version diffing (`versionDiff.test.ts`), initials (`userInitials.test.ts`), and more.
