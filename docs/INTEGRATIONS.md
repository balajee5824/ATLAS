# 1CH ATLAS — External Integrations & Configuration Guide

> This document catalogs every external service and integration **verified in the repository codebase**, detailing connection protocols, exact environment variables, API endpoints, data flows, and honest implementation status.

---

## Integration Status Overview

| Integration | Status in Codebase | Auth Mechanism | Key Source Files |
| --- | --- | --- | --- |
| **PostgreSQL** | **Required / Active** | Username + Password (`pg` Pool) | `src/db/index.ts`, `src/db/drizzle.config.ts`, `src/db/schema.ts` |
| **Google Gemini API (`@google/genai`)** | **Required for AI / Active** | `GEMINI_API_KEY` | `src/lib/gemini.ts`, `server.ts`, `src/lib/realtimeSyncEngine.ts` |
| **Firebase Auth + Google Drive v3 / Gmail v1** | **Live (Browser-Direct OAuth)** | `firebase-applet-config.json` + Firebase Popup OAuth (in-memory token) | `src/lib/firebase.ts`, `src/lib/firebase-admin.ts`, `src/lib/googleDriveAuth.tsx`, `src/lib/googleDriveRoutes.ts`, `src/lib/gmailRoutes.ts` |
| **Microsoft Entra ID SSO** | **Implemented (Env-Gated)** | OAuth 2.0 + PKCE (`S256`) + Client Secret | `src/lib/microsoftOAuth.ts`, `server.ts` |
| **Microsoft 365 Graph (SharePoint, OneDrive, Teams, Outlook)** | **Implemented (Env-Gated)** | App-Only Client Credentials + Webhooks + Delta API | `src/lib/realtimeSyncEngine.ts`, `src/utils/realtimeSync.ts`, `server.ts` |
| **OnlyOffice Document Server** | **Optional (Env-Gated)** | Shared HS256 JWT + 5-min `ooToken` | `server.ts` (`lines 3223–4097`, `5425–5426`) |
| **Slack** | **Implemented (Env-Gated)** | Bot Token (`xoxb-*`) + HMAC-SHA256 Signing Secret | `src/lib/realtimeSyncEngine.ts`, `server.ts` (`/api/webhooks/slack`) |
| **Confluence Cloud** | **Implemented (Env-Gated)** | Basic Auth (Email + API Token) + Webhook HMAC | `src/lib/realtimeSyncEngine.ts`, `server.ts` (`/api/webhooks/confluence`) |
| **Jira Cloud** | **Implemented (Env-Gated)** | Basic Auth (Email + API Token) + Webhook HMAC | `src/lib/realtimeSyncEngine.ts`, `server.ts` (`/api/webhooks/jira`) |
| **Notion & Dropbox** | **Implemented (Env-Gated)** | Bearer Integration Token / OAuth Token + Incremental Cursor | `src/lib/realtimeSyncEngine.ts`, `src/utils/realtimeSync.ts`, `src/db/seed.ts` |
| **CloudConvert** | **Not Implemented (Removed from `.env.example`)** | None | *0 code references in `server.ts` or `src/`* |

---

## 1. PostgreSQL

- **Purpose**: Primary transactional store for all 23 tables (users, documents, versions, base64 binaries, governance actions, AI chat history, connectors, org chart, and settings).
- **Required Variables**:
  - Runtime (`src/db/index.ts`): `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD`
  - Schema Migrations (`src/db/drizzle.config.ts`): `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD`
- **Connection Behavior**: Pooled via `pg.Pool` (`max: 10`, TCP keep-alive enabled) with automatic 3-attempt exponential retry (`250ms`, `800ms`, `2000ms`) for transient disconnects and Cloud SQL scale-to-zero wake-up errors (`57P03`, `ECONNRESET`, etc.).
- **Schema Sync**: Run `npx drizzle-kit push --config src/db/drizzle.config.ts`. Defaults to `ssl: false` for local/Cloud SQL proxy; set `SQL_SSL="true"` for TLS-required PostgreSQL servers.

---

## 2. Google Gemini API (`@google/genai`)

- **Purpose**: Automated document classification and summarization on upload, semantic embeddings for hybrid search, streaming AI search overviews, whole-document summaries, and grounded multi-turn RAG Q&A.
- **Required Variable**: `GEMINI_API_KEY`
- **Verified Models Used (`src/lib/gemini.ts`)**:
  - Fast synthesis / classification / streaming: `gemini-3.5-flash-lite`
  - Deep grounded RAG synthesis: `gemini-4-hydrogen`
  - Semantic vector embeddings: `gemini-embedding-2`
- **Resilience & Quotas**:
  - Per-model **5-minute cooldown map** automatically entered on `429` / rate-limit responses so callers gracefully fall back without hammering quota.
  - **In-memory LRU query embedding cache** reduces repeated embedding API calls for identical search queries.
  - When `GEMINI_API_KEY` is absent, non-AI routes continue functioning normally and search degrades cleanly to lexical scoring.

---

## 3. Firebase Authentication & Browser-Direct Google Workspace (Drive + Gmail)

### Firebase Auth
- **Client Config**: `firebase-applet-config.json` at repository root (loaded by `src/lib/firebase.ts` and `src/lib/googleDriveAuth.tsx`).
- **Server Verification**: `src/lib/firebase-admin.ts` verifies incoming Firebase ID tokens inside `src/middleware/auth.ts` (`verifyBearerToken`) whenever a Bearer token is not a custom `persona.*` JWT.

### Live Google Drive & Gmail Connectors (Browser-Direct OAuth)
- **How It Connects**: Users click **Connect Google Drive** or **Connect Gmail** inside **Connectors Hub** (`GoogleDriveLivePanel.tsx`, `GmailLivePanel.tsx`). `src/lib/googleDriveAuth.tsx` opens a Firebase `GoogleAuthProvider` popup requesting:
  - `https://www.googleapis.com/auth/drive.file`
  - `https://www.googleapis.com/auth/drive.readonly`
  - `https://www.googleapis.com/auth/gmail.modify`
- **Token Security**: The Google OAuth access token is held **strictly in React memory** (never written to `localStorage`, cookies, or PostgreSQL). No client secret is stored or proxied by the server.
- **Data Flow**:
  1. The browser calls Google Drive v3 (`https://www.googleapis.com/drive/v3/files`) and Gmail v1 (`https://gmail.googleapis.com/gmail/v1/users/me/messages`) directly for listing, reading, creating, editing, renaming, and deleting items.
  2. To make Drive files or Gmail threads searchable in ATLAS, the UI posts extracted metadata/text to server indexing routes:
     - `POST /api/app/google-drive/status`, `POST /api/app/google-drive/index`, `DELETE /api/app/google-drive/index/:fileId` (`src/lib/googleDriveRoutes.ts`)
     - `POST /api/app/gmail/status`, `POST /api/app/gmail/index`, `DELETE /api/app/gmail/index/:messageId` (`src/lib/gmailRoutes.ts`)
- **Optional Server Flag**: `GOOGLE_WORKSPACE_ACCESS_TOKEN` is checked only by `src/db/seed.ts` for legacy server-side connector readiness; browser-direct Google Drive and Gmail work without it.

---

## 4. Microsoft Entra ID SSO & Microsoft 365 Graph Connectors

### A. Corporate SSO (`src/lib/microsoftOAuth.ts`, `server.ts`)
- **Required Variables**: `APP_URL`, `MS_GRAPH_TENANT_ID`, `MS_GRAPH_CLIENT_ID`, `MS_GRAPH_CLIENT_SECRET`
- **Entra ID App Registration Setup**:
  1. Register a Web application in Microsoft Entra ID.
  2. Configure Redirect URI: `${APP_URL}/auth/callback` (e.g., `http://localhost:3000/auth/callback` locally or your HTTPS origin in production).
  3. Grant delegated permissions `openid`, `profile`, `email`, and `User.Read`.
- **Endpoints**:
  - `GET /api/auth/microsoft/status` — Reports readiness and computed redirect URI.
  - `GET /api/auth/microsoft/url` — Issues signed PKCE/CSRF state cookie and returns Entra authorize URL.
  - `GET /auth/callback` — Exchanges auth code, fetches Graph `/v1.0/me`, creates/resolves user in `users`, and sets the 7-day `HttpOnly` refresh cookie.

### B. SharePoint, OneDrive, Teams & Outlook Ingestion (`src/lib/realtimeSyncEngine.ts`)
- **Additional Optional Variables**:
  - `MS_GRAPH_WEBHOOK_CLIENT_STATE`: Shared secret verified on `POST /api/webhooks/microsoft-graph` (falls back to deterministic HMAC from `MS_GRAPH_CLIENT_SECRET` + `SESSION_SECRET` if unset; webhook fails closed with `503` when unconfigured).
  - `MS_GRAPH_SHAREPOINT_SITE_ID`: Explicit SharePoint site ID override (useful with `Sites.Selected` permission).
  - `MS_GRAPH_USER_ID`: Target mailbox/OneDrive UPN or user ID for app-only Outlook/OneDrive sync.
  - `MS_GRAPH_DRIVE_ID`: Explicit Drive ID override for OneDrive sync.
- **Required Microsoft Graph Application Permissions (Admin Consented)**:
  - SharePoint: `Sites.Read.All` + `Files.Read.All` (or `Sites.Selected` + `MS_GRAPH_SHAREPOINT_SITE_ID`)
  - OneDrive: `Files.Read.All`
  - Outlook: `Mail.Read`
  - Teams: `ChannelMessage.Read.All`, `Team.ReadBasic.All`
- **Data Flow & Maintenance**:
  - Supports full `@odata.nextLink` delta pagination, ingestion scope matching (specific site names or `*` wildcard configured in Connectors Hub), ACL mirroring (`respectSourcePermissions`), and real-time webhook notifications at `POST /api/webhooks/microsoft-graph`.
  - `startSubscriptionMaintenance()` runs 15 seconds after server boot and every **30 minutes** thereafter to renew expiring Graph webhook subscriptions and execute `delta_recovery` syncs.

---

## 5. OnlyOffice Document Server (Optional)

- **Purpose**: Optional server-assisted high-fidelity viewing/editing of `.pptx`, `.docx`, `.xlsx`, and `.pdf` files. When **unconfigured**, 1CH ATLAS automatically falls back to its built-in client-side viewer (`RealDocViewer.tsx`) with zero loss of core functionality.
- **Variables (`server.ts`)**:
  - `ONLYOFFICE_SERVER_URL`: Base HTTPS URL of the OnlyOffice Document Server (e.g. `https://onlyoffice.company.internal`).
  - `ONLYOFFICE_JWT_SECRET`: Shared HS256 secret matching OnlyOffice's `JWT_SECRET`. **Fail-closed:** Both `ONLYOFFICE_SERVER_URL` and `ONLYOFFICE_JWT_SECRET` must be explicitly configured; if either is missing, OnlyOffice remains disabled and ATLAS automatically falls back to `RealDocViewer`.
  - Also requires `APP_URL` to be reachable from the OnlyOffice Document Server so OnlyOffice can pull raw files. Health probes also block cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`).
- **Endpoints (mounted on both `/api/*` and `/api/app/*`)**:
  - `GET /api/onlyoffice/health` — Public health check reporting whether OnlyOffice is configured (intentionally hides the internal `ONLYOFFICE_SERVER_URL` value from responses).
  - `GET /api/documents/:id/onlyoffice-token` (`requireAuth`) — Mints a **2-hour HS256 editor config JWT** and embeds a **5-minute document-scoped `ooToken`** download URL (`${APP_URL}/api/documents/:id/raw-file?ooToken=...`).
  - `GET /api/documents/:id/raw-file` (`requireAuthOrOnlyOffice`) — Validates either standard Bearer auth or the short-lived `ooToken` and streams raw document bytes from PostgreSQL `document_files` / `uploads/`.

---

## 6. Slack, Confluence & Jira Connectors

All three connectors support both manual/scheduled ingestion via `POST /api/app/connectors/:id/sync` and real-time push webhooks verified against `req.rawBody` inside `server.ts`:

### Slack
- **Variables**: `SLACK_BOT_TOKEN` (`xoxb-...`), `SLACK_SIGNING_SECRET`
- **Webhook**: `POST /api/webhooks/slack` — Verifies `x-slack-signature` (`v0=HMAC-SHA256`) and timestamp replay window (`src/utils/realtimeSync.ts`), handles Slack `url_verification` challenge, and triggers incremental sync.

### Confluence Cloud
- **Variables**: `CONFLUENCE_BASE_URL`, `CONFLUENCE_EMAIL`, `CONFLUENCE_API_TOKEN`, `CONFLUENCE_WEBHOOK_SECRET`
- **Webhook**: `POST /api/webhooks/confluence` — Verifies Atlassian webhook HMAC signature against `CONFLUENCE_WEBHOOK_SECRET` and triggers page re-indexing.

### Jira Cloud
- **Variables**: `JIRA_BASE_URL`, `JIRA_EMAIL` (falls back to `CONFLUENCE_EMAIL`), `JIRA_API_TOKEN`, `JIRA_WEBHOOK_SECRET`
- **Webhook**: `POST /api/webhooks/jira` — Verifies Jira webhook HMAC signature against `JIRA_WEBHOOK_SECRET` and triggers issue sync.

---

## 7. Extended Connectors (Notion & Dropbox) & Audit Notes

- **Notion (`NOTION_API_KEY`)**: `fetchNotionDelta` in `src/lib/realtimeSyncEngine.ts` queries `POST https://api.notion.com/v1/search` (`Notion-Version: 2022-06-28`) sorted by `last_edited_time`, enforces `isScopeGoverned`, marks archived/trashed pages deleted, and persists the `notion:edited` incremental cursor.
- **Dropbox (`DROPBOX_ACCESS_TOKEN`)**: `fetchDropboxDelta` in `src/lib/realtimeSyncEngine.ts` calls `POST https://api.dropboxapi.com/2/files/list_folder` (and `list_folder/continue` on subsequent runs), enforces `isScopeGoverned`, handles deleted file entries, and persists `dropbox:cursor`.
- **CloudConvert (`CLOUDCONVERT_API_KEY`)**: Verified to have **zero references** in `server.ts` and `src/` and removed from `.env.example`. Document rendering is handled client-side by `RealDocViewer` (or optionally by OnlyOffice).
