# 1CH ATLAS — Code Reference

Companion technical reference to **[README.md](../README.md)**, **[SYSTEM_DESIGN.md](./SYSTEM_DESIGN.md)**, **[ARCHITECTURE.md](./ARCHITECTURE.md)**, **[DATABASE_DESIGN.md](./DATABASE_DESIGN.md)**, **[DATA_FLOWS.md](./DATA_FLOWS.md)**, and **[INTEGRATIONS.md](./INTEGRATIONS.md)**. Organized top-down by folder and file, documenting real exported functions, React components, types, classes, database schema objects, and Express API endpoints verified directly in the repository.

---

## Table of Contents

- [1. Server API Routes (`server.ts`)](#1-server-api-routes-serverts)
- [2. Frontend API Client (`src/hub/api.ts`)](#2-frontend-api-client-srchubapits)
- [3. Workspace Shell & Helpers (`src/hub/`)](#3-workspace-shell--helpers-srchub)
- [4. Workspace Screens (`src/hub/screens/`)](#4-workspace-screens-srchubscreens)
- [5. Workspace Components (`src/hub/components/`)](#5-workspace-components-srchubcomponents)
- [6. Public Landing Page Components (`src/components/`)](#6-public-landing-page-components-srccomponents)
- [7. Root Entry (`src/App.tsx`, `src/main.tsx`)](#7-root-entry-srcapptsx-srcmaintsx)
- [8. Database Layer (`src/db/`)](#8-database-layer-srcdb)
- [9. Middleware & Seed Data (`src/middleware/`, `src/data/`)](#9-middleware--seed-data-srcmiddleware-srcdata)
- [10. Integration & Auth Libraries (`src/lib/`)](#10-integration--auth-libraries-srclib)
- [11. Utility Modules (`src/utils/`)](#11-utility-modules-srcutils)
- [12. Scripts (`scripts/`)](#12-scripts-scripts)

---

## 1. Server API Routes (`server.ts`)

`server.ts` (11,372 lines) mounts `express.json({ limit: '5mb' })`, serves all REST and Server-Sent Events (SSE) endpoints, and attaches either `vite.middlewares` (dev) or static `dist/` hosting with SPA fallback (prod). Protected routes use `requireAuth` (or `requireAuthenticatedIdentity` for onboarding status).

### Health & Authentication / SSO

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server health check |
| `GET` | `/api/auth/personas` | Public | Lists available demo personas |
| `GET` | `/api/auth/demo-admin/status` | Public | Whether demo admin login is enabled and its display metadata |
| `POST` | `/api/auth/demo-admin-login` | Public | Non-production demo admin sign-in (guarded by `DISABLE_DEMO_ADMIN_LOGIN`) |
| `POST` | `/api/auth/persona-login` | Public | Issues access token + HttpOnly refresh cookie for a persona |
| `GET` | `/api/auth/session` | Cookie | Returns current session user if refresh cookie is valid |
| `POST` | `/api/auth/refresh` | Cookie | Rotates and returns a fresh access token |
| `POST` | `/api/auth/logout` | Public | Clears refresh session cookie |
| `GET` | `/api/auth/microsoft/status` | Public | Reports Microsoft Entra ID OAuth config readiness & redirect URI |
| `GET` | `/api/auth/microsoft/url` | Public | Creates PKCE/CSRF state cookie and returns Microsoft authorize URL |
| `GET` | `/auth/callback` (and `/auth/callback/`) | Public | Exchanges authorization code, fetches Graph `/me`, resolves user, sets refresh cookie, returns callback HTML |
| `GET` | `/api/app/onboarding/me` | `requireAuthenticatedIdentity` | Onboarding/status check (allowed for active and pending; blocked for deactivated) |
| `POST` | `/api/app/onboarding/complete` | `requireAuth` | Marks first-login onboarding completed for the user |

### Bootstrap, Preview & Org Directory

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/preview/snapshot` | Public | Returns read-only preview snapshot data |
| `GET` | `/api/app/bootstrap` | `requireAuth` | Initial workspace payload (user, categories, documents, settings, etc.) |
| `GET` | `/api/app/org-directory` | `requireAuth` | Returns validated `org_directory` records |
| `POST` | `/api/app/org-directory` | `requireAuth` | Adds a person record to `org_directory` |

### Documents, Versions, Comments & Annotations

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/app/documents` | `requireAuth` | Lists documents visible to the caller's role/department |
| `GET` | `/api/app/documents/:id` | `requireAuth` | Returns document detail, versions, and metadata |
| `POST` | `/api/app/documents/upload` | `requireAuth` | Multipart upload (`multer`), text extraction, AI classification/embedding, DB persistence |
| `POST` | `/api/app/documents/:id/replace` | `requireAuth` | Uploads a new version of an existing document |
| `PATCH` | `/api/app/documents/:id` | `requireAuth` | Updates document metadata/fields |
| `POST` | `/api/app/documents/bulk` | `requireAuth` | Bulk status/metadata/governance action (gated by `canPerformBulkAction`) |
| `POST` | `/api/app/documents/:id/localize` | `requireAuth` | Creates or requests a localized copy of a master asset |
| `GET` | `/api/app/documents/:id/comments` | `requireAuth` | Lists comments/annotations merged with `doc_annotations_meta_v1` |
| `POST` | `/api/app/documents/:id/comments` | `requireAuth` | Creates comment or anchored annotation thread with `@mentions` |
| `PATCH` | `/api/app/documents/:id/comments/:commentId` | `requireAuth` | Updates comment body or resolves/reopens annotation metadata |
| `DELETE` | `/api/app/documents/:id/comments/:commentId` | `requireAuth` | Deletes a comment/annotation |
| `GET` | `/api/app/documents/:id/activity` | `requireAuth` | Returns approval/activity history for a document |
| `GET` | `/api/app/documents/:id/download` | `requireAuth` | Downloads current binary file and increments `downloadCount` |
| `GET` | `/api/app/documents/:id/versions/:versionId/download` | `requireAuth` | Downloads a specific historical version |
| `POST` | `/api/app/documents/:id/versions/:versionId/restore` | `requireAuth` | Restores a prior version as latest |

### Raw File Preview & OnlyOffice

Both `/api/*` and `/api/app/*` aliases are mounted:

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/documents/:id/raw-file` & `/api/app/documents/:id/raw-file` | `requireAuth` | Streams raw file bytes for client-side viewers |
| `GET` | `/api/documents/:id/versions/:versionId/raw-file` & `/api/app/...` | `requireAuth` | Streams raw file bytes for a specific version |
| `GET` | `/api/documents/:id/onlyoffice-token` & `/api/app/...` | `requireAuth` | Signs an OnlyOffice config JWT when configured |
| `GET` | `/api/onlyoffice/health` & `/api/app/onlyoffice/health` | Public | Reports OnlyOffice server configuration status |

### Assemble Deck (Slide Planner, Drafts, Bookmarks & Compilation)

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/app/deck-assembly/catalog` | `requireAuth` | Returns eligible source decks and slide version catalog |
| `GET` | `/api/app/deck-assembly/history` | `requireAuth` | Lists previously compiled decks from `assembled_decks` |
| `GET` | `/api/app/deck-assembly/drafts` | `requireAuth` | Lists saved drafts (`deck_assembly_drafts_v1`) |
| `POST` | `/api/app/deck-assembly/drafts` | `requireAuth` | Creates a new deck draft |
| `PATCH` | `/api/app/deck-assembly/drafts/:draftId` | `requireAuth` | Updates draft slides/metadata |
| `DELETE` | `/api/app/deck-assembly/drafts/:draftId` | `requireAuth` | Deletes a draft |
| `GET` | `/api/app/deck-assembly/bookmarks` | `requireAuth` | Returns bookmarked slide IDs (`deck_slide_bookmarks_v1`) |
| `POST` | `/api/app/deck-assembly/bookmarks/toggle` | `requireAuth` | Toggles a slide bookmark |
| `POST` | `/api/app/deck-assembly/search` | `requireAuth` | Runs deck request analysis, slide scoring, and gap detection (`deck_assembly_gaps_v1`) |
| `POST` | `/api/app/deck-assembly/assemble` | `requireAuth` | Compiles verbatim `.pptx` via `assembleVerbatimPptx` and persists in `assembled_decks` |
| `GET` | `/api/app/deck-assembly/download/:assemblyId` | `requireAuth` | Downloads a compiled `.pptx` blob |

### Governance, Verification, Deal Kits & Collections

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/app/governance` | `requireAuth` | Governance dashboard & queue payload |
| `POST` | `/api/app/documents/:id/governance` | `requireAuth` | Approve, reject, archive, or submit document for review |
| `POST` | `/api/app/documents/:id/verify` | `requireAuth` | Marks single document verified/unverified with review horizon |
| `POST` | `/api/app/verification/bulk-verify` | `requireAuth` | Bulk verifies selected documents |
| `POST` | `/api/app/verification/send-reminders` | `requireAuth` | Queues verification reminder notifications |
| `GET` | `/api/app/governance/staleness-reminders` | `requireAuth` | Returns `lastRemindedByDocId` map |
| `GET` / `POST` / `DELETE` | `/api/app/deal-kits`, `/api/app/deal-kits/:id` | `requireAuth` | Lists, creates, or deletes Deal Kits |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/app/collections`, `/api/app/collections/:id` | `requireAuth` | CRUD for Collections |
| `POST` / `PATCH` / `DELETE` | `/api/app/collections/:id/items`, `.../:itemId` | `requireAuth` | Manages items/sub-collections inside a Collection |

### AI Search, Summarization, Assistant (SSE), Prompts & Custom Apps

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/app/documents/:id/summarize` & `.../summarize/stream` | `requireAuth` | Whole-document summary (JSON or SSE stream) |
| `POST` | `/api/app/documents/:id/ask` & `.../ask/stream` | `requireAuth` | Grounded document Q&A (JSON or SSE stream) |
| `POST` | `/api/app/search` | `requireAuth` | Hybrid lexical + semantic search with logging |
| `POST` | `/api/app/search/overview/stream` | `requireAuth` | Streaming AI search overview (SSE) |
| `GET` | `/api/app/assistant/sessions` | `requireAuth` | Lists caller's chat sessions |
| `GET` | `/api/app/assistant/sessions/:id/messages` | `requireAuth` | Loads messages for a chat session |
| `PATCH` / `DELETE` | `/api/app/assistant/sessions/:id` | `requireAuth` | Renames or deletes a chat session |
| `POST` | `/api/app/assistant/ask` & `.../ask/stream` | `requireAuth` | Grounded RAG assistant reply (JSON or SSE stream) |
| `GET` / `POST` / `PATCH` | `/api/app/prompts`, `/api/app/prompts/:id` | `requireAuth` | Reusable prompt templates + sharing (`prompt_sharing_v1`) |
| `GET` / `POST` | `/api/app/apps` | `requireAuth` | Custom AI apps presets |

### Connectors, Migration, Notifications, Analytics & Admin

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` / `PATCH` | `/api/app/connectors`, `/api/app/connectors/:id` | `requireAuth` | Lists/configures enterprise connectors |
| `POST` | `/api/app/connectors/:id/sync` | `requireAuth` | Triggers connector sync (returns `"not yet configured"` if env vars missing) |
| `PATCH` | `/api/app/migration/:id` | `requireAuth` | Triages document migration status |
| `GET` | `/api/app/notifications` | `requireAuth` | Lists notifications for caller |
| `PATCH` | `/api/app/notifications/:id/read` | `requireAuth` | Marks single notification read |
| `POST` | `/api/app/notifications/mark-all-read` | `requireAuth` | Marks all notifications read |
| `DELETE` | `/api/app/notifications/:id` | `requireAuth` | Dismisses notification |
| `POST` | `/api/app/notifications/check-reviews` | `requireAuth` | Scans for overdue/due-soon docs and emits escalation notifications |
| `GET` | `/api/app/analytics` | `requireAuth` | Returns usage, search, and governance analytics |
| `GET` | `/api/app/admin` | `requireAuth` | Admin console payload (users, categories, settings, rollout) |
| `PATCH` | `/api/app/admin/rollout/:id` | `requireAuth` | Updates rollout milestone progress/status |
| `POST` | `/api/app/admin/users/invite` | `requireAuth` | Invites a single user |
| `POST` | `/api/app/admin/users/bulk-invite` | `requireAuth` | Bulk invites multiple users |
| `PATCH` / `DELETE` | `/api/app/admin/users/:id` | `requireAuth` | Updates role/status or removes a user |
| `POST` / `DELETE` | `/api/app/admin/categories`, `/api/app/admin/categories/:id` | `requireAuth` | Manages taxonomy categories |
| `PATCH` | `/api/app/admin/settings` | `requireAuth` | Updates `org_settings` |

---

## 2. Frontend API Client (`src/hub/api.ts`)

`src/hub/api.ts` (1,841 lines) wraps `authFetch` with typed request/response helpers, SSE streaming parsing, and account-status error handling (`AccountBlockedError` for `'ACCOUNT_DEACTIVATED' | 'ACCOUNT_PENDING' | 'ACCOUNT_REMOVED'`).

Grouped `hubApi` methods:

- **Auth & Onboarding**: `getMicrosoftAuthStatus`, `getMicrosoftAuthUrl`, `getDemoAdminStatus`, `demoAdminLogin`, `getPersonas`, `personaLogin`, `getOnboardingStatus`, `completeOnboarding`
- **Bootstrap & Org Directory**: `getPreviewSnapshot`, `bootstrap`, `getOrgDirectory`, `addOrgPerson`
- **Documents & Versions**: `getDocument`, `getDocumentComments`, `createDocumentComment`, `updateDocumentComment`, `deleteDocumentComment`, `getDocumentActivity`, `downloadDocument`, `downloadDocumentVersion`, `uploadDocument`, `updateDocument`, `replaceDocumentVersion`, `bulkDocumentAction`, `restoreDocumentVersion`, `requestLocalization`, `governanceAction`
- **AI Search, Summaries & Assistant**: `summarizeDocument`, `summarizeDocumentStream`, `askDocument`, `askDocumentStream`, `search`, `searchOverviewStream`, `getChatSessions`, `getChatMessages`, `renameChatSession`, `deleteChatSession`, `askAssistant`, `askAssistantStream`
- **Prompts & Custom Apps**: `getPrompts`, `createPrompt`, `updatePrompt`, `getApps`, `createApp`
- **Connectors & Migration**: `getConnectors`, `updateConnector`, `syncConnector`, `triageMigrationDocument`
- **Governance, Verification & Notifications**: `getGovernance`, `verifyDocument`, `bulkVerifyDocuments`, `sendVerificationReminders`, `getStalenessReminders`, `getNotifications`, `markNotificationRead`, `markAllNotificationsRead`, `dismissNotification`, `triggerReviewEscalations`
- **Deal Kits & Collections**: `getDealKits`, `createDealKit`, `deleteDealKit`, `getCollections`, `createCollection`, `updateCollection`, `deleteCollection`, `addCollectionItem`, `updateCollectionItem`, `deleteCollectionItem`
- **Analytics & Admin**: `getAnalytics`, `getAdmin`, `inviteUser`, `bulkInviteUsers`, `updateUser`, `deleteUser`, `createCategory`, `deleteCategory`, `updateSettings`, `updateRolloutMilestone`
- **Assemble Deck**: `searchDeckAssemblyCandidates`, `getDeckAssemblyCatalog`, `getDeckAssemblyHistory`, `assembleDeck`, `downloadAssembledDeckBlob`, `getDeckDrafts`, `saveDeckDraft`, `updateDeckDraft`, `deleteDeckDraft`, `getSlideBookmarks`, `toggleSlideBookmark`

---

## 3. Workspace Shell & Helpers (`src/hub/`)

- **`WorkspaceShell.tsx`** (`export const WorkspaceShell`) — 2,232 lines. Owns authenticated session state, role-aware sidebar/mobile drawer navigation, global `⌘K` / `Ctrl+K` Command Palette state, notification center, onboarding/blocked gates, modals, and screen routing across all 14 `HubScreen` views.
- **`types.ts`** — Shared domain TypeScript interfaces (`HubScreen`, `HubUser`, `HubDocument`, `HubDocumentComment`, `HubCollection`, `HubDealKit`, `HubConnector`, `HubDeckDraftRecord`, etc.).
- **`sourceMeta.tsx`** —
  - Brand/connector SVG components: `SlackLogo`, `GoogleDriveLogo`, `JiraLogo`, `ConfluenceLogo`, `SharePointLogo`, `GitHubLogo`, `SalesforceLogo`, `TeamsLogo`, `OneDriveLogo`, `OutlookLogo`, `GmailLogo`, `NotionLogo`, `DropboxLogo`, `KnowledgeLibraryLogo`, `GenericPlatformLogo`, `FigmaLogo`, `GoogleCalendarLogo`.
  - File-type SVG icons: `PowerPointDeckIcon`, `ExcelSheetIcon`, `WordDocIcon`, `PdfDocIcon`, `ImageFileIcon`, `GoogleDocsIcon`, `GoogleSlidesIcon`, `GoogleSheetsIcon`, `DocumentFileIcon`.
  - Helpers & constants: `SourceDisplay`, `SOURCE_META`, `HOME_SEARCH_PRIMARY_SOURCES`, `HOME_SEARCH_EXTRA_SOURCES`, `getDocumentFileTypeDisplay`, `inferSourceAppFromName`, `getSourceMeta`, `StatusIndicator`, `formatBytes`, `formatShortDate`, `formatRelativeAge`, `formatDateTime`.
- **`lib/demoStorage.ts`** — `StoredSlide`, `StoredDemoItem`, `saveDemoDocument`, `getStoredDemoDocsMeta`, `loadDemoDocuments`, `getDemoFileData`, `clearDemoDocuments`.
- **`lib/useScrollDepth.ts`** — `useRevealOnScroll`, `useScrollElevated`.

---

## 4. Workspace Screens (`src/hub/screens/`)

Each file exports a single named React functional component matching its filename:

| File | Export | Purpose |
| --- | --- | --- |
| `HomeDashboard.tsx` | `HomeDashboard` | Authenticated home dashboard with search bar, quick actions, Deal Kits, and curated docs |
| `EnterpriseSearch.tsx` | `EnterpriseSearch` | Hybrid search with faceted filters and streaming AI overview |
| `AiAssistant.tsx` | `AiAssistant` | Multi-session streaming AI assistant, prompt library, and custom apps |
| `KnowledgeLibrary.tsx` | `KnowledgeLibrary` | Filterable library table/cards with bulk actions and upload CTA |
| `DocumentUpload.tsx` | `DocumentUpload` | Multi-file upload queue with validation, progress, and classification |
| `DocumentView.tsx` | `DocumentView` | Full document detail view: `RealDocViewer`, AI summary/chat, versions, `DocumentAnnotationsPanel`, governance actions |
| `DeckCompiler.tsx` | `DeckCompiler` | Assemble Deck builder: slide search, governance checks, drafts, bookmarks, `SlideDiffModal`, PPTX compilation |
| `CollectionsHub.tsx` | `CollectionsHub` | Pinned and nested Collections manager |
| `DirectoryHub.tsx` | `DirectoryHub` | People directory and interactive org chart (`photoUrl` Graph sync TODO noted) |
| `VerificationHub.tsx` | `VerificationHub` | Admin verification queue, bulk verify, staleness reminder sending |
| `GovernanceHub.tsx` | `GovernanceHub` | Approvals, review calendar, versions, and localization workflows |
| `AnalyticsDashboard.tsx` | `AnalyticsDashboard` | Recharts KPI dashboards and CSV export |
| `ConnectorsHub.tsx` | `ConnectorsHub` | Enterprise connectors config, sync logs, and migration triage |
| `AdminHub.tsx` | `AdminHub` | User management, taxonomy categories, org settings, rollout milestones |

---

## 5. Workspace Components (`src/hub/components/`)

| File | Exports | Purpose |
| --- | --- | --- |
| `AssembleDeckModal.tsx` | `AssembleDeckModal` | Modal launcher for assembling a deck from selected documents |
| `BulkActionsBar.tsx` | `BulkActionPayload`, `BulkActionsBar` | Floating multi-select bulk actions bar |
| `CommandPalette.tsx` | `CommandPaletteProps`, `CommandPalette` | Global `⌘K` / `Ctrl+K` quick-search and navigation palette |
| `DealKitsPanel.tsx` | `DealKitsPanel` | Deal Kits grid with create/delete dialogs |
| `DocumentAnnotationsPanel.tsx` | `DocumentAnnotationsPanel` | Anchored comment threads, `@mention` picker, replies, resolve/reopen toggle |
| `DocumentChatPanel.tsx` | `DocChatMessage`, `DocumentChatPanel` | Streaming in-document Q&A panel |
| `GleanBrand.tsx` | `ATLAS_LOGO_SRC`, `AtlasFullLogo`, `GleanLogoMark`, `GleanWordmark`, `StarfieldOverlayLayer`, `GleanStarfieldSplash`, `GleanStarfieldModal`, `VerificationBadge`, `GleanToastBanner` | Brand artwork (alpha-transparent light/dark cutouts with hover tile fade), badges, splashes, and toast banner |
| `Icons3D.tsx` | `IconHome3D`, `IconUsers3D`, `IconCollections3D`, `IconShield3D`, `IconInsights3D`, `IconDeckCompiler3D` | Dimensional SVG sidebar navigation icons |
| `MarkdownRenderer.tsx` | `MarkdownRenderer` | Safe Markdown + clickable citation rendering |
| `OnboardingScreens.tsx` | `PendingApprovalView`, `AccountDeactivatedView`, `FirstLoginWelcomeModal` | Account state gates & welcome dialog |
| `PermissionsModal.tsx` | `PermissionsModal` | Displays role capabilities modal |
| `PersonaLoginView.tsx` | `PersonaLoginView` | Sign-in view (Microsoft SSO, persona cards, optional demo admin) |
| `PptxSlideThumbnail.tsx` | `clearPptxThumbnailCache`, `PptxSlideThumbnailProps`, `PptxSlideThumbnail` | Client-side OOXML slide thumbnail renderer with cache |
| `RealDocViewer.tsx` | `RealDocVersionOverride`, `RealDocViewer` | Embedded PDF, PPTX, DOCX, XLSX, and text/markdown previewer |
| `SlideDiffModal.tsx` | `SlideDiffDraftLike`, `SlideDiffModal` | Side-by-side diff modal comparing saved draft slides vs updated source deck slides |
| `SlideThumbnailReviewModal.tsx` | `SlideThumbnailReviewModalProps`, `SlideThumbnailReviewModal` | Full-resolution slide review and reorder modal |
| `StalenessBadge.tsx` | `StalenessBadge` | Review freshness indicator (`overdue`, `due_soon`, `ok`) |
| `UserManagementPanel.tsx` | `UserManagementPanel` | Admin user table/card manager (invite, bulk invite, role/status edit, delete) |
| `VersionCompareView.tsx` | `VersionCompareView` | Side-by-side document version diff viewer |

---

## 6. Public Landing Page Components (`src/components/`)

Kept visually isolated from in-app elevation styles:

| File | Export | Purpose |
| --- | --- | --- |
| `Capabilities.tsx` | `Capabilities` | Capabilities showcase section |
| `Chip.tsx` | `Chip` | Pill/chip UI primitive used across landing sections |
| `ContactModal.tsx` | `ContactModal` | Contact form modal |
| `CookieBanner.tsx` | `CookieBanner` | Cookie notice & preferences modal |
| `Coverage.tsx` | `Coverage` | Regional/platform coverage section |
| `DemoModal.tsx` | `DemoModal` | Request-demo modal |
| `Footer.tsx` | `Footer` | Landing footer |
| `GraphIntelligence.tsx` | `GraphIntelligence` | Interactive knowledge graph showcase (includes ATLAS mark hover tile fade) |
| `Hero.tsx` | `Hero` | Hero section with desktop/mobile media |
| `Loader.tsx` | `Loader` | Initial landing loader |
| `Navbar.tsx` | `Navbar` | Top navigation bar |
| `Reveal.tsx` | `Reveal` | Scroll reveal animation wrapper |
| `TrustedPartners.tsx` | `TrustedPartners` | Partner logo strip |
| `UseCases.tsx` | `UseCases` | Use-case cards routing into workspace screens |
| `WhoWeServe.tsx` | `WhoWeServe` | Audience summary section |

---

## 7. Root Entry (`src/App.tsx`, `src/main.tsx`)

- **`src/App.tsx`** (`export default function App()`) — Reads `?view=app&screen=...&preview=1` via `getInitialRouteState()` against `VALID_SCREENS` (24 screens; currently omits `'deck-compiler'`), manages landing modals (`ContactModal`, `CookieBanner`), and renders either the public landing page or `WorkspaceShell`.
- **`src/main.tsx`** — Mounts `<App />` into `#root` with `src/index.css`.

---

## 8. Database Layer (`src/db/`)

- **`schema.ts`** (444 lines) — Exports 23 `pgTable` definitions (`users`, `categories`, `documents`, `documentVersions`, `approvalActions`, `notifications`, `documentComments`, `rolloutMilestones`, `connectors`, `connectorSyncLogs`, `chatSessions`, `chatMessages`, `prompts`, `customApps`, `searchLogs`, `auditLogs`, `orgSettings`, `collections`, `collectionItems`, `documentFiles`, `assembledDecks`, `dealKits`, `orgDirectory`) plus `documentsRelations` and `collectionsRelations`. See [README Data Model](../README.md#data-model).
- **`index.ts`** — `createPool`, `db` (`drizzle(pool, { schema })`). Reads `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME`.
- **`drizzle.config.ts`** — Drizzle Kit config pointing at `./src/db/schema.ts`, output `./drizzle`, dialect `postgresql`. Reads `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`.
- **`repository.ts`** — `CanonicalUserStatus`, `normalizeUserStatus`, `AccountStatusError`, `deriveDisplayNameFromEmail`, `ResolveSignInResult`, `resolveUserSignIn`, `getOrCreateUser`, `writeAuditLog`.
- **`seed.ts`** — `CONNECTOR_DESCRIPTIONS`, `checkConnectorEnvConfigured`, `ensureDatabaseSeeded`, `seedRealOrgDirectory`.
- **`oneCloudHubSeed.ts`** — `seedOneCloudHubStructure`.
- **`richSeedData.ts`** — `seedRichEnterpriseData`.

---

## 9. Middleware & Seed Data (`src/middleware/`, `src/data/`)

- **`src/middleware/auth.ts`** (183 lines) — `AuthUserPayload`, `AuthRequest`, `TokenAuthError`, `verifyBearerToken`, `requireAuthenticatedIdentity`, `requireAuth`.
- **`src/data/orgDirectorySeed.ts`** — `ORG_UIDS`, `REAL_1CH_ORG_DIRECTORY` (canonical 1CloudHub org chart seed; `photoUrl` Microsoft Graph sync TODO noted).

---

## 10. Integration & Auth Libraries (`src/lib/`)

| File | Key Exports |
| --- | --- |
| `firebase.ts` (410 lines) | `getSessionEpoch`, `SessionExpiredError`, `isSessionExpiredError`, `onSessionExpired`, `notifySessionExpired`, `setPersonaSession`, `setPersonaSessionToken`, `clearPersonaSessionToken`, `refreshPersonaSession`, `restoreSessionOnBoot`, `syncSessionFromCookie`, `ensureFreshAuthToken`, `getAuthToken`, `logOut`, `authFetch` |
| `firebase-admin.ts` (11 lines) | `adminAuth` (Firebase Admin Auth instance) |
| `gemini.ts` (1,077 lines) | `AiGenerationTimings`, `getCachedQueryEmbedding`, `parseDelimitedAnswer`, `ParsedGeminiError`, `parseGeminiError`, `generateEmbedding`, `ClassificationResult`, `classifyAndExtractDocument`, `summarizeWholeDocument`, `streamSummarizeWholeDocument`, `generatePlatformAboutAnswer`, `streamPlatformAboutAnswer`, `GroundedAnswerParams`, `generateGroundedAnswer`, `streamGroundedAnswer` |
| `microsoftOAuth.ts` (261 lines) | `OAUTH_STATE_COOKIE_NAME`, `MICROSOFT_CALLBACK_PATH`, `MICROSOFT_SCOPES`, `PendingOAuthState`, `getAppUrl`, `getExpectedOrigin`, `getMicrosoftRedirectUri`, `getMicrosoftOAuthConfig`, `createMicrosoftOAuthState`, `consumeMicrosoftOAuthState`, `buildMicrosoftAuthorizeUrl`, `getMicrosoftTokenEndpoint`, `MicrosoftUserProfile`, `decodeIdTokenClaims`, `extractMicrosoftProfile`, `renderOAuthCallbackHtml` |
| `personaAuth.ts` (318 lines) | `DemoPersona`, `DEMO_PERSONAS`, `DEMO_ADMIN_ACCOUNT`, `isDemoAdminLoginEnabled`, `verifyDemoAdminCredentials`, `ACCESS_TOKEN_TTL_MS`, `REFRESH_TOKEN_TTL_MS`, `registerSessionSecretResolver`, `setPersistedSessionSigningSecret`, `ensureSessionSigningSecret`, `verifyDummyPasscode`, `findDemoPersona`, `PersonaTokenPayload`, `TokenInspectionResult`, `signPersonaTokenWithExpiry`, `signPersonaToken`, `signPersonaRefreshToken`, `inspectPersonaToken`, `inspectPersonaRefreshToken`, `verifyPersonaToken`, `verifyPersonaRefreshToken` |
| `pptxCompiler.ts` (1,171 lines) | `ExtractedPptxSlide`, `AssemblySlideInput`, `AssemblePptxOptions`, `AssembledSlideManifestEntry`, `AssemblePptxResult`, `inspectPptxSlides`, `assembleVerbatimPptx` |
| `firebaseAuth.test.ts` | Unit tests for client auth/session helpers |
| `personaAuth.test.ts` | Unit tests for persona JWT signing/verification |

---

## 11. Utility Modules (`src/utils/`)

| File | Key Exports |
| --- | --- |
| `approvalQueue.ts` | `ApprovalQueueCounts`, `getApprovalQueueCounts`, `upsertDocumentById` |
| `citationMatch.ts` | `CitationTargetContext`, `MatchedPassage`, `splitDocumentParagraphs`, `findBestCitationPassage` |
| `commandPalette.ts` | `CommandItemCategory`, `CommandPaletteItem`, `scoreCommandItem`, `filterAndRankCommands` |
| `csvExport.ts` | `escapeCsvCell`, `buildCsvDocument`, `triggerCsvDownload` |
| `deckAssembly.ts` (1,501 lines) | `SlideSectionType`, `SLIDE_TYPE_ORDER`, `SLIDE_TYPE_LABELS`, `DeckGovernanceDocInput`, `GovernanceEligibilityResult`, `SlideVisualPreview`, `DeckCandidateSlide`, `DeckSourceContribution`, `DeckGapItem`, `DeckRequestAnalysis`, `DeckSearchResultPayload`, `evaluateGovernanceEligibility`, `analyzeDeckRequest`, `classifySlideType`, `scoreCandidateRelevance`, `orderCandidatesForAssembly`, `detectRequestGaps`, `extractVerbatimDocumentSections`, `classifyDeckRole`, `extractStorySignature`, `composeMultiDeckPitchPlan`, `SourceDeckColumnGroup`, `groupCandidatesBySourceDeck`, `DeckTopicChip`, `DECK_TOPIC_CHIPS`, `matchesDeckTopicChip`, `reorderSlideList` |
| `deckDraftVersioning.ts` | `DraftSlideRefLike`, `CatalogSlideVersionLike`, `DraftSlideSyncStatus`, `DraftSlideSyncDetail`, `DraftVersionDriftSummary`, `analyzeDraftVersionDrift` |
| `docParser.ts` | `ParsedDocResult`, `extractPdfFullTextBrowser`, `parseUploadedFileContent` |
| `extractDocumentText.ts` | `ExtractedDocumentText`, `extractPptxFullText`, `extractDocxFullText`, `extractSpreadsheetFullText`, `isPlaceholderExtractedContent`, `extractFullTextFromBuffer` |
| `identity.ts` | `MatchAttributes`, `calculateMatchScore`, `formatLatency`, `getRiskClassification`, `generateAuditRecord` *(⚠️ Appears leftover from the `"Identia"` template; confirm before removing)* |
| `knowledgeEngine.ts` (1,270 lines) | `AccessSubject`, `SearchableDocument`, `SearchFilters`, `isDocumentVerifiedForNonAdmin`, `canUserAccessDocument`, `cosineSimilarity`, `tokenize`, `computeLexicalScore`, `extractHighlightSnippet`, `extractRelevantExcerpt`, `condenseWholeDocumentForSummary`, `selectDistinctTopSources`, `rankSearchResults`, `NO_ANSWER_COMPANY_SOURCE_MESSAGE`, `extractMeaningfulTokens`, `buildConversationalRetrievalQuery`, `RetrievalRelevanceResult`, `evaluateRetrievalRelevance`, `detectDuplicateDocument`, `ReviewStalenessState`, `ReviewStalenessFilter`, `ReviewStalenessInfo`, `getReviewStalenessStatus`, `matchesStalenessFilter`, `compareByReviewUrgency`, `isDocumentOutdated`, `isReviewApproaching`, `computeNextQuarterlyReviewDate`, `ALLOWED_LIFECYCLE_TRANSITIONS`, `validateGovernanceTransition`, `canPublishAsset`, `canDirectlyEditContent`, `GovernanceKpiMetrics`, `computeManagementKpis`, `CsvColumnSummary`, `ParsedCsvDataset`, `parseCsvDataset`, `OrgPersonNodeInput`, `OrgTreeNode`, `buildOrgTree`, `DocumentSection`, `splitDocumentSections`, `DocumentFileTypeKey`, `resolveDocumentFileType`, `VerificationReminderPeriod`, `computeVerifiedUntilDate`, `filterVerificationQueue`, `filterCollectionsList` |
| `orgChart.ts` | `OrgPersonRecord`, `ValidatedOrgTreeNode`, `isExcludedServiceAccount`, `validateOrgDirectoryEntries`, `buildSafeOrgTree`, `assertOrgTreeIntegrity`, `getAncestorUids` |
| `platformIntent.ts` | `isPlatformIdentityQuestion`, `ABOUT_1CH_ATLAS_DESCRIPTION` |
| `pptxSlideLayout.ts` | `SlideGradientStop`, `SlideFill`, `SlideTextRun`, `SlideParagraph`, `SlideShapeElement`, `SlideImageElement`, `SlideTableCell`, `SlideTableElement`, `SlideVisualElement`, `ParsedSlideLayout`, `ParsedPresentationLayout`, `isDarkColorString`, `parsePptxPresentationLayouts`, `buildFallbackSlideLayout` |
| `rbac.ts` (453 lines) | `UserRole`, `VALID_ROLES`, `Capability`, `PermissionSet`, `ROLE_PERMISSION_MATRIX`, `RoleMetadata`, `ROLE_METADATA`, `CAPABILITY_LABELS`, `isValidRole`, `normalizeRole`, `isPendingRole`, `getRoleLabel`, `getPermissionsForRole`, `hasPermission`, `canAssembleDeck`, `getAllowedCapabilitiesForRole`, `getRoleOnboardingSummary`, `ParsedBulkInviteEntry`, `BulkInviteParseResult`, `isValidEmailAddress`, `parseBulkInviteInput`, `getAllowedBulkStatuses`, `canPerformBulkAction`, `canPerformGovernanceAction`, `canAccessScreen` |
| `rolePrompts.ts` | `SuggestedRolePrompt`, `ROLE_SUGGESTED_PROMPTS`, `getSuggestedPromptsForRole` |
| `streamMetaSplitter.ts` | `MetaStreamSplitter` |
| `taxonomy.ts` | `TaxonomyCategoryDef`, `SERVICE_LINES`, `ServiceLine`, `normalizeServiceLine`, `ONE_CLOUD_HUB_TAXONOMY`, `INDUSTRIES`, `INDUSTRY_CONFIRMATION_NOTE`, `ANONYMIZED_CLIENT_CODENAMES`, `isPlaceholderDocument`, `PRIORITY_COUNTRIES`, `ALL_COUNTRIES`, `DEAL_STAGES`, `ORG_TEAMS`, `OwnershipRule`, `getRequiredOwnershipModel` |
| `uploadQueue.ts` | `MAX_UPLOAD_FILE_SIZE_BYTES`, `SUPPORTED_UPLOAD_EXTENSIONS`, `BatchUploadItemStatus`, `UploadFileDescriptor`, `FileValidationResult`, `getFileExtension`, `validateUploadFile`, `deriveTitleFromFileName`, `inferDocTypeFromExtension`, `BatchSummary`, `summarizeBatchUpload`, `runWithConcurrency` |
| `versionDiff.ts` | `ComparableVersionSnapshot`, `DiffRow`, `MetadataChange`, `VersionDiffResult`, `computeVersionDiff` |
| `viewerLayout.ts` | `ScaledDimensions`, `VerticalItemRect`, `ScrollSpacingAudit`, `computeFitToWidthScale`, `computeScaledDimensions`, `computeExpectedStackHeight`, `auditScrollSpacing`, `SanitizedExcelSheet`, `sanitizeExcelSheetData` |
| `*.test.ts` (17 files) | Unit test suites for `approvalQueue`, `citationMatch`, `commandPalette`, `deckAssembly`, `deckDraftVersioning`, `identity`, `knowledgeEngine`, `microsoftOAuth`, `orgChart`, `platformIntent`, `pptxSlideLayout`, `rbac`, `rolePrompts`, `streamMetaSplitter`, `uploadQueue`, `versionDiff`, `viewerLayout` |

---

## 12. Scripts (`scripts/`)

| File | Language | Purpose |
| --- | --- | --- |
| `benchmark_and_verify.ts` | TypeScript | Logs into the local server and measures HTTP/SSE stream parsing & latency |
| `create_24_slide_deck.py` | Python | Builds `public/assets/sample-docs/Gen-AI-Led-Transformation-on-AWS.pptx` from the master pitch deck template |
| `generateSampleDocs.js` | JavaScript (ESM) | Generates sample XLSX/DOCX/etc. demo assets into `public/assets/sample-docs/` using `jszip` and `xlsx` |
