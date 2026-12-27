# 1CH ATLAS — Application Data Flows & Workflows

> Every workflow diagram and processing step below is verified directly against `server.ts`, `src/hub/api.ts`, `src/lib/*`, `src/middleware/auth.ts`, and `src/utils/*`.

---

## 1. Authentication, Entra ID PKCE SSO & Session Refresh

1CH ATLAS supports three authentication paths — **Microsoft Entra ID OAuth 2.0 (PKCE)**, **Persona / Non-Production Demo Admin JWT**, and **Firebase ID Tokens** — converging on a single canonical `users` lookup in `src/middleware/auth.ts`.

```mermaid
sequenceDiagram
    autonumber
    participant Browser as Browser (React SPA + firebase.ts)
    participant Express as Express Server (server.ts)
    participant Entra as Microsoft Entra ID + Graph /me
    participant AuthMW as auth.ts (requireAuth)
    participant PG as PostgreSQL (users)

    rect rgb(245, 248, 255)
        note over Browser,Entra: Flow A — Microsoft Entra ID OAuth 2.0 + PKCE SSO
        Browser->>Express: GET /api/auth/microsoft/url
        Express-->>Browser: { authorizeUrl } + signed HttpOnly PKCE/state cookie
        Browser->>Entra: Redirect / Popup to Microsoft authorize endpoint (S256 challenge)
        Entra-->>Browser: Redirect to GET /auth/callback?code=...&state=...
        Browser->>Express: GET /auth/callback
        Express->>Entra: POST /oauth2/v2.0/token (code + code_verifier + client_secret)
        Entra-->>Express: { access_token, id_token }
        Express->>Entra: GET /v1.0/me (profile email, displayName, department)
        Express->>PG: getOrCreateUser() (resolve/create canonical users row)
        Express-->>Browser: Set HttpOnly refresh cookie (7d) + callback HTML postMessage
    end

    rect rgb(250, 246, 240)
        note over Browser,PG: Flow B — Persona / Demo Admin Login
        Browser->>Express: POST /api/auth/persona-login (Origin validated, authRateLimiter)
        Express->>Express: Verify passcode via scryptSync + timingSafeEqual
        Express->>PG: Resolve canonical user row
        Express-->>Browser: { accessToken (4h), user } + Set HttpOnly refresh cookie (7d)
    end

    rect rgb(242, 250, 245)
        note over Browser,PG: Flow C — Protected API Request & Automatic 401 Refresh
        Browser->>AuthMW: GET /api/app/bootstrap (Authorization: Bearer <accessToken>)
        AuthMW->>AuthMW: verifyBearerToken() (HMAC persona.* JWT OR Firebase verifyIdToken)
        AuthMW->>PG: SELECT user by uid/email (check removed/deactivated/pending)
        alt Active user
            AuthMW-->>Express: Attach canonical req.user (role, department, uid)
            Express-->>Browser: 200 JSON payload
        else Expired Access Token (401)
            Browser->>Express: POST /api/auth/refresh (sends HttpOnly refresh cookie)
            Express-->>Browser: Fresh 4h accessToken + rotated cookie
            Browser->>AuthMW: Retry original request transparently (authFetch)
        else Pending or Deactivated (403)
            AuthMW-->>Browser: 403 { code: ACCOUNT_PENDING | ACCOUNT_DEACTIVATED }
            Browser->>Browser: Render PendingApprovalView / AccountDeactivatedView
        end
    end
```

---

## 2. Document Upload, Extraction, Dual Binary Storage & Governance

```mermaid
flowchart TD
    A["User drops files in DocumentUpload\n(src/utils/uploadQueue.ts validates type & <= 25 MB)"] --> B["POST /api/app/documents/upload\n(requireAuth + RBAC upload_documents + multer memoryStorage)"]
    B --> C["Extract full text from buffer\n(src/utils/extractDocumentText.ts:\nPPTX/DOCX/XLSX/PDF/MD/TXT)"]
    C --> D{"GEMINI_API_KEY set\n& auto-classify enabled?"}
    D -->|"Yes"| E["Gemini classification & embedding\n(src/lib/gemini.ts -> title, tags,\nsummary, category, embedding vector)"]
    D -->|"No / 429 fallback"| F["Deterministic metadata fallback\n& filename-derived title"]
    E --> G["Duplicate / version detection\n& write file to local disk (uploads/)"]
    F --> G
    G --> H[("PostgreSQL Transaction:\n1. INSERT documents (status='draft' or role-allowed)\n2. INSERT document_versions (v1)\n3. INSERT document_files (content_base64)\n4. INSERT approval_actions & audit_logs")]
    H --> I["Governance Lifecycle:\ndraft -> in_review -> approved -> archived\n(POST /api/app/documents/:id/governance)"]
    I --> J["Version Replacement or Restore:\nPOST /:id/replace OR /:id/versions/:versionId/restore\n(increments currentVersion, updates isOfficialLatest)"]
```

**Payload Optimization Note:** List routes (`/api/app/bootstrap`, `/api/app/documents`, `/api/app/search`, `/api/app/governance`) intentionally strip full document `content` strings (returning empty strings in list items) and load full content on demand via `GET /api/app/documents/:id`.

---

## 3. Hybrid Enterprise Search & Grounded RAG Assistant (SSE Streaming)

Both **Enterprise Search AI Overview** (`POST /api/app/search/overview/stream`) and **AI Assistant / Document Q&A** (`POST /api/app/assistant/ask/stream`, `POST /api/app/documents/:id/ask/stream`) use the same RBAC-filtered hybrid retrieval and Server-Sent Events streaming pattern:

```mermaid
sequenceDiagram
    autonumber
    participant UI as EnterpriseSearch / AiAssistant / DocumentView
    participant API as Express Route (server.ts)
    participant PG as PostgreSQL (documents, chat_*)
    participant KE as knowledgeEngine.ts
    participant Gemini as gemini.ts (@google/genai)

    UI->>API: POST /api/app/assistant/ask/stream (query, sessionId, scope)
    API->>PG: Load candidate documents & persist user chat_message
    API->>KE: Filter via canAccessDocument(user, doc) (RBAC + department ACL)
    API->>Gemini: Embed query (gemini-embedding-2, in-memory LRU cache)
    API->>KE: rankSearchResults() (hybrid lexical + cosine similarity + freshness/verified boost)
    API-->>UI: SSE event: step ("Searching company knowledge...") + matched citations
    API->>Gemini: Stream grounded synthesis (gemini-4-hydrogen / gemini-3.5-flash-lite)
    loop Token Chunks
        Gemini-->>API: Text delta (with trailing structured metadata block)
        API->>API: MetaStreamSplitter separates visible markdown from JSON meta
        API-->>UI: SSE event: delta (visible markdown tokens rendered live)
    end
    API->>PG: INSERT assistant chat_message (content, citations, confidence, latencyMs)
    API-->>UI: SSE event: done (final citations, confidence, sessionId)
```

---

## 4. Enterprise Connectors: Real-Time Webhooks, Delta Sync & Live Google OAuth

1CH ATLAS runs two complementary connector ingestion architectures:

### A. Server-Side Enterprise Connectors (SharePoint, OneDrive, Teams, Outlook, Slack, Jira, Confluence)

```mermaid
sequenceDiagram
    autonumber
    participant Vendor as External SaaS (M365 Graph / Slack / Jira / Confluence)
    participant WH as Express Webhook (/api/webhooks/*)
    participant Engine as realtimeSyncEngine.ts
    participant PG as PostgreSQL (documents, connectors, org_settings)
    participant SSE as SyncEventHub (/api/app/sync/stream)
    participant UI as WorkspaceShell / ConnectorsHub

    Note over Engine,Vendor: Startup +15s & every 30 min: startSubscriptionMaintenance() renews Graph webhooks & runs delta recovery

    Vendor->>WH: POST /api/webhooks/{microsoft-graph|slack|jira|confluence}
    WH->>WH: webhookLimiter (180/min) + verify clientState / HMAC-SHA256 rawBody
    alt Graph Validation Handshake (?validationToken=...)
        WH-->>Vendor: 200 text/plain validationToken
    else Verified Change Notification
        WH-->>Vendor: 202 Accepted (immediate ACK)
        WH->>Engine: runConnectorSync(provider, trigger='webhook')
        Engine->>Vendor: Incremental delta fetch (@odata.nextLink pagination / REST API)
        Engine->>Engine: Scope filtering (ingestion scopes / '*' wildcard) + ACL mapping
        Engine->>PG: Upsert documents + update connector_realtime_state_v1 deltaLink + log connector_sync_logs
        Engine->>SSE: Broadcast sync freshness event
        SSE-->>UI: Live SSE update refreshes connector status & document counts
    end
```

### B. Browser-Direct Live Google Drive & Gmail Connectors

Unlike server-token connectors, Google Drive and Gmail work live directly from the authenticated user's browser without requiring server-side Google OAuth secrets:

```mermaid
sequenceDiagram
    autonumber
    participant UI as GoogleDriveLivePanel / GmailLivePanel
    participant FB as Firebase GoogleAuthProvider Popup
    participant Google as Google Drive v3 / Gmail v1 REST APIs
    participant Server as googleDriveRoutes.ts / gmailRoutes.ts
    participant PG as PostgreSQL (documents, connectors, connector_sync_logs)

    UI->>FB: signInWithPopup (scopes: drive.file, drive.readonly, gmail.modify)
    FB-->>UI: Short-lived Google OAuth accessToken (held in React memory only)
    UI->>Google: Direct browser fetch (List, Read, Create, Edit, Rename, Delete)
    Google-->>UI: Live Drive files / Gmail threads
    UI->>Server: POST /api/app/google-drive/index (or /api/app/gmail/index) with fetched text & metadata
    Server->>PG: Upsert indexed documents (sourceApp='google_drive' | 'gmail') + update connector status
    Server-->>UI: Indexed count & confirmation (immediately searchable in ATLAS Search)
```

---

## 5. Assemble Deck — Verbatim OOXML PPTX Compilation & Drift Diffing

```mermaid
flowchart LR
    A["User enters pitch brief in DeckCompiler"] --> B["POST /api/app/deck-assembly/search\n(src/utils/deckAssembly.ts)"]
    B --> C["Score eligible PPTX slides from approved/accessible docs\n+ flag stale/outdated slides & topic gaps (deck_assembly_gaps_v1)"]
    C --> D["User selects/reorders slides,\nbookmarks slides, or saves draft (deck_assembly_drafts_v1)"]
    D --> E{"Source deck updated\nsince draft saved?"}
    E -->|"Yes"| F["SlideDiffModal\n(deckDraftVersioning.ts computes side-by-side slide diff)"]
    E -->|"No"| G["POST /api/app/deck-assembly/assemble"]
    F --> G
    G --> H["src/lib/pptxCompiler.ts (jszip):\nExtracts exact slide XML, layouts, themes,\nrelationships & media verbatim from source PPTX buffers"]
    H --> I[("INSERT assembled_decks\n(id UUID, owner_uid, content_base64)")]
    I --> J["GET /api/app/deck-assembly/download/:assemblyId\n(streams downloadable .pptx file)"]
```

---

## 6. Document Preview (`RealDocViewer` vs. Optional OnlyOffice)

```mermaid
flowchart TD
    Open["User opens document in DocumentView"] --> CheckOO["GET /api/onlyoffice/health"]
    CheckOO -->|"configured: false (default)"| ClientPath["Built-in Client Renderer (RealDocViewer.tsx)"]
    ClientPath --> RawFetch["GET /api/app/documents/:id/raw-file (Bearer Auth)"]
    RawFetch --> Format{"MIME / Extension"}
    Format -->|"PDF"| Pdf["pdfjs-dist canvas renderer"]
    Format -->|"PPTX"| Pptx["jszip + pptxSlideLayout.ts + @meshesha/pptxjs"]
    Format -->|"DOCX"| Docx["docx-preview / mammoth + DOMPurify"]
    Format -->|"XLSX / CSV"| Xlsx["xlsx SheetJS + viewerLayout sanitizer"]
    Format -->|"MD / TXT"| Md["MarkdownRenderer.tsx"]

    CheckOO -->|"configured: true"| OOPath["GET /api/documents/:id/onlyoffice-token (Bearer Auth)"]
    OOPath --> SignJWT["Server signs 2-hr OnlyOffice editor JWT +\n5-min document-scoped ooToken query URL"]
    SignJWT --> OOServer["External OnlyOffice Document Server\nfetches GET /api/documents/:id/raw-file?ooToken=..."]
    OOServer --> RenderOO["Embedded OnlyOffice Document Viewer/Editor"]
```
