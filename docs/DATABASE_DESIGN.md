# 1CH ATLAS — Database Design & Schema Reference

> Source of truth: **`src/db/schema.ts`**, **`src/db/index.ts`** (105 lines), **`src/db/drizzle.config.ts`** (30 lines), **`src/db/repository.ts`**, and **`src/db/seed.ts`**. All 23 tables, 10 enforced foreign keys, 5 unique constraints, 20 B-tree secondary indexes, and 2 Drizzle relations documented below are verified directly against the current repository and live PostgreSQL schema.

---

## 1. PostgreSQL Architecture & Connection Pooling

- **Driver & ORM**: `pg` (`8.23.1`) paired with `drizzle-orm/node-postgres` (`0.45.4`) and `drizzle-kit` (`0.31.11`).
- **Connection Pool (`src/db/index.ts`)**: Singleton `global._postgresPool` initialized from runtime environment variables `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, and `SQL_PASSWORD`.
  - `max: 10` connections
  - `connectionTimeoutMillis: 30_000` (30s)
  - `idleTimeoutMillis: 10_000` (10s)
  - `maxLifetimeSeconds: 180` (3m)
  - `keepAlive: true`, `keepAliveInitialDelayMillis: 5_000`, `allowExitOnIdle: false`
- **Transient / Scale-to-Zero Retry Wrapper (`src/db/index.ts:69-96`)**: Wraps promise-based `pool.query` calls (used by Drizzle) with up to **3 retries** (`250ms`, `800ms`, `2000ms` backoff) when PostgreSQL / Cloud SQL returns transient errors:
  - SQLSTATE codes: `57P01` (`admin_shutdown`), `57P02` (`crash_shutdown`), `57P03` (`cannot_connect_now` / scale-to-zero wake-up), `08000`, `08003`, `08006`
  - Network/socket errors: `ECONNRESET`, `ECONNREFUSED`, `ETIMEDOUT`, `EPIPE`, or messages matching `connection terminated|connection timeout|timeout expired|socket hang up|database system is starting up`.

---

## 2. Entity Relationship Diagram (ERD)

Solid lines (`||--o{`) represent **enforced PostgreSQL foreign keys** defined via `.references(...)` in `src/db/schema.ts`. Dashed lines (`||..o{`) represent **logical application-level references** (no SQL FK constraint).

```mermaid
erDiagram
    categories ||--o{ documents : "category_id (SET NULL)"
    categories ||..o{ categories : "parent_id (logical)"

    documents ||--o{ document_versions : "document_id (CASCADE)"
    documents ||--o{ document_files : "document_id (CASCADE)"
    documents ||--o{ approval_actions : "document_id (CASCADE)"
    documents ||--o{ document_comments : "document_id (CASCADE)"
    documents ||--o{ notifications : "document_id (SET NULL)"
    documents ||--o{ collection_items : "document_id (SET NULL)"
    documents ||..o{ documents : "duplicate_of_id / master_asset_id (logical)"

    document_comments ||..o{ document_comments : "parent_comment_id (logical)"

    collections ||--o{ collection_items : "collection_id (CASCADE)"
    collections ||..o{ collection_items : "child_collection_id (logical)"

    connectors ||--o{ connector_sync_logs : "connector_id (CASCADE)"

    chat_sessions ||--o{ chat_messages : "session_id (CASCADE)"

    users ||..o{ users : "manager_uid (logical)"
    users ||..o{ documents : "owner_uid / reviewer_uid / approver_uid (logical)"
    users ||..o{ chat_sessions : "user_uid (logical)"
    users ||..o{ assembled_decks : "owner_uid (logical)"
    users ||..o{ deal_kits : "creator_uid (logical)"
    users ||..o{ search_logs : "user_uid (logical)"
    users ||..o{ audit_logs : "actor_uid (logical)"

    org_directory ||..o{ org_directory : "manager_uid (logical)"

    users {
        serial id PK
        text uid UK
        text email
        text full_name
        text role
        text department
        text country
        text status
        jsonb permissions
        timestamp last_login_at
    }

    org_directory {
        serial id PK
        text uid UK
        text full_name
        text job_title
        text department
        text email
        boolean verified
        text manager_uid
        text photo_url
    }

    categories {
        serial id PK
        text name
        text slug UK
        integer parent_id
        text color
    }

    documents {
        serial id PK
        text title
        text file_name
        text mime_type
        integer file_size
        integer category_id FK
        text source_app
        text status
        text access_level
        jsonb allowed_departments
        jsonb tags
        jsonb extracted_metadata
        jsonb embedding
        integer current_version
        text verification_status
        integer duplicate_of_id
        integer master_asset_id
        text storage_path
    }

    document_versions {
        serial id PK
        integer document_id FK
        integer version_number
        text title
        text storage_path
        boolean is_official_latest
        text status
    }

    document_files {
        serial id PK
        integer document_id FK
        integer version_number
        text file_name
        text mime_type
        integer file_size
        text content_base64
    }

    approval_actions {
        serial id PK
        integer document_id FK
        text action
        text actor_uid
        text actor_role
        text comment
    }

    document_comments {
        serial id PK
        integer document_id FK
        integer parent_comment_id
        text author_uid
        text content
        jsonb mentions
    }

    notifications {
        serial id PK
        text recipient_uid
        text event_type
        integer document_id FK
        text email_status
        boolean is_read
        jsonb read_by_uids
        jsonb dismissed_by_uids
    }

    collections {
        serial id PK
        text name
        text emoji
        text creator_uid
        boolean is_pinned
    }

    collection_items {
        serial id PK
        integer collection_id FK
        integer document_id FK
        integer child_collection_id
        text title
        integer sort_order
    }

    deal_kits {
        serial id PK
        text name
        text stage
        text audience
        jsonb document_ids
        text creator_uid
        boolean is_shared
    }

    assembled_decks {
        text id PK
        text owner_uid
        text file_name
        text mime_type
        integer file_size
        text content_base64
    }

    connectors {
        serial id PK
        text provider UK
        text name
        text status
        boolean is_configured
        jsonb required_env_vars
        jsonb selected_scopes
        jsonb available_scopes
        integer indexed_items_count
        timestamp last_sync_at
    }

    connector_sync_logs {
        serial id PK
        integer connector_id FK
        text status
        text trigger_type
        integer items_scanned
        integer items_added
        integer items_updated
        integer items_deleted
        integer duration_ms
    }

    chat_sessions {
        serial id PK
        text user_uid
        text title
    }

    chat_messages {
        serial id PK
        integer session_id FK
        text role
        text content
        jsonb citations
        text confidence
        jsonb steps
        integer latency_ms
    }

    prompts {
        serial id PK
        text title
        text prompt_template
        jsonb steps
        jsonb input_fields
        integer usage_count
        boolean is_favorite
    }

    custom_apps {
        serial id PK
        text name
        text instructions
        boolean use_company_knowledge
        boolean use_world_knowledge
        jsonb starter_prompts
        integer usage_count
    }

    search_logs {
        serial id PK
        text user_uid
        text query
        jsonb filters
        integer result_count
        integer latency_ms
        integer clicked_document_id
    }

    audit_logs {
        serial id PK
        text actor_uid
        text action
        text resource_type
        text resource_id
        jsonb details
    }

    org_settings {
        serial id PK
        text key UK
        jsonb value
        timestamp updated_at
    }

    rollout_milestones {
        serial id PK
        text phase
        text title
        text status
        integer progress_pct
        integer sort_order
    }
```

---

## 3. Complete Table Reference (23 Tables)

### A. Identity & Directory

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `users` | `id` (`serial`) | `uid` `UNIQUE NOT NULL`; logical self-ref `manager_uid` | Canonical RBAC user accounts (`role` default `'sales'`, `status` default `'active'`, `permissions` JSONB `UserPermissionsConfig`, `invited_by_*`, `invited_at`, `joined_at`, `onboarding_completed_at`, `last_login_at`). |
| `org_directory` | `id` (`serial`) | `uid` `UNIQUE NOT NULL`; logical self-ref `manager_uid` | Canonical 1CloudHub employee directory & org chart decoupled from login accounts. `photo_url` is nullable (reserved for future Microsoft Graph `/users/{id}/photo` sync). |

### B. Knowledge Taxonomy, Documents & Binaries

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `categories` | `id` (`serial`) | `slug` `UNIQUE NOT NULL`; logical self-ref `parent_id` | Hierarchical knowledge taxonomy (`name`, `description`, `color`). |
| `documents` | `id` (`serial`) | FK `category_id → categories.id ON DELETE SET NULL`; logical self-refs `duplicate_of_id`, `master_asset_id`; logical user refs `owner_uid`, `reviewer_uid`, `approver_uid`; B-tree indexes on `category_id`, `status`, `source_app`, `updated_at`, `owner_uid` | Core asset record (57 columns): file metadata, taxonomy (`service_line`, `deal_stage`, `country`, `industry`, `department`, `doc_type`), governance (`status`, `current_version`, `review_frequency`, `next_review_date`, `is_outdated`, `verification_status`, `verified_*`), access control (`access_level`, `allowed_departments` JSONB), AI payloads (`summary`, `content`, `extracted_metadata` JSONB, `embedding` JSONB `number[]`), localization (`asset_key`, `master_asset_id`, `is_localized`, `is_authorized_localization`), migration (`migration_status`), counters (`view_count`, `download_count`), and `storage_path`. |
| `document_versions` | `id` (`serial`) | FK `document_id → documents.id ON DELETE CASCADE` | Immutable version history (`version_number`, `title`, `file_name`, `mime_type`, `file_size`, `storage_path`, `content`, `summary`, `change_note`, `changed_by_*`, `approved_by_name`, `published_at`, `is_official_latest`, `status`). |
| `document_files` | `id` (`serial`) | FK `document_id → documents.id ON DELETE CASCADE` | Persistent PostgreSQL copy of uploaded binary payloads (`version_number`, `file_name`, `mime_type`, `file_size`, `content_base64`) ensuring binaries survive ephemeral container restarts. |

### C. Governance, Collaboration & Notifications

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `approval_actions` | `id` (`serial`) | FK `document_id → documents.id ON DELETE CASCADE` | Per-document governance event log (`action`, `actor_uid`, `actor_name`, `actor_role`, `comment`). |
| `document_comments` | `id` (`serial`) | FK `document_id → documents.id ON DELETE CASCADE`; logical self-ref `parent_comment_id` | Threaded comments and page/slide annotations (`author_uid`, `author_name`, `author_role`, `content`, `mentions` JSONB array). Page/slide anchor metadata and resolve state are merged from `org_settings['doc_annotations_meta_v1']`. |
| `notifications` | `id` (`serial`) | FK `document_id → documents.id ON DELETE SET NULL` | In-app and queued-email notifications (`recipient_uid`, `recipient_email`, `event_type`, `channel`, `email_status`, `target_screen`, `is_read`, `read_by_uids` JSONB, `dismissed_by_uids` JSONB). |
| `rollout_milestones` | `id` (`serial`) | None | Admin adoption/rollout phase tracker (`phase`, `title`, `owner_role`, `status`, `progress_pct`, `sort_order`). |

### D. Curation & Sales Enablement Output

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `collections` | `id` (`serial`) | None | User/team-curated collections (`name`, `emoji`, `description`, `creator_uid`, `creator_name`, `is_pinned`). |
| `collection_items` | `id` (`serial`) | FK `collection_id → collections.id ON DELETE CASCADE`; FK `document_id → documents.id ON DELETE SET NULL`; logical ref `child_collection_id` | Ordered links/documents/sub-collections inside a collection (`title`, `url`, `source_app`, `file_name`, `sort_order`, `added_by_name`). |
| `deal_kits` | `id` (`serial`) | None (logical array `document_ids` JSONB `number[]`) | Stage- and audience-tagged document bundles (`name`, `stage`, `audience`, `document_ids`, `creator_uid`, `is_shared`). |
| `assembled_decks` | `id` (`text` UUID) | None | Persistent compiled `.pptx` outputs (`owner_uid`, `file_name`, `mime_type`, `file_size`, `content_base64`). |

### E. Connectors & Sync History

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `connectors` | `id` (`serial`) | `provider` `UNIQUE NOT NULL` | Enterprise connector registry (`provider`, `name`, `category`, `auth_type`, `status`, `is_configured`, `required_env_vars` JSONB, `selected_scopes` JSONB, `available_scopes` JSONB, `sync_frequency`, `respect_source_permissions`, `legacy_read_only`, `indexed_items_count`, `last_sync_at`, `last_error`). |
| `connector_sync_logs` | `id` (`serial`) | FK `connector_id → connectors.id ON DELETE CASCADE` | Historical sync execution telemetry (`connector_name`, `status`, `trigger_type`, `items_scanned`, `items_added`, `items_updated`, `items_deleted`, `duration_ms`, `message`). |

### F. AI Assistant, Prompts, Apps, Analytics & Settings

| Table | Primary Key | Constraints & Keys | Purpose & Notable Columns |
| --- | --- | --- | --- |
| `chat_sessions` | `id` (`serial`) | None | Multi-turn AI Assistant conversation headers (`user_uid`, `title`). |
| `chat_messages` | `id` (`serial`) | FK `session_id → chat_sessions.id ON DELETE CASCADE` | Messages inside a chat session (`role`, `content`, `citations` JSONB, `confidence`, `steps` JSONB, `knowledge_scope`, `latency_ms`). |
| `prompts` | `id` (`serial`) | None | Reusable prompt templates (`title`, `prompt_template`, `goal`, `steps` JSONB, `input_fields` JSONB, `category`, `department`, `usage_count`, `is_favorite`). |
| `custom_apps` | `id` (`serial`) | None | Custom AI assistant presets (`name`, `icon_key`, `icon_color`, `instructions`, `use_company_knowledge`, `use_world_knowledge`, `starter_prompts` JSONB, `usage_count`). |
| `search_logs` | `id` (`serial`) | None (logical ref `clicked_document_id`) | Enterprise Search analytics (`user_uid`, `query`, `filters` JSONB, `result_count`, `latency_ms`, `clicked_document_id`). |
| `audit_logs` | `id` (`serial`) | None | Security, governance, and admin event trail (`actor_uid`, `actor_name`, `actor_email`, `action`, `resource_type`, `resource_id`, `details` JSONB). |
| `org_settings` | `id` (`serial`) | `key` `UNIQUE NOT NULL` | Key-value JSONB configuration and structured state store (see Section 4). |

### Drizzle ORM Relations (`src/db/schema.ts:432-442`)

- `documentsRelations`: `category` (`one` → `categories`), `versions` (`many` → `document_versions`), `files` (`many` → `document_files`), `approvals` (`many` → `approval_actions`), `comments` (`many` → `document_comments`).
- `collectionsRelations`: `items` (`many` → `collection_items`).

---

## 4. Structured `org_settings` JSONB Keys

Rather than creating single-purpose tables for auxiliary metadata, `server.ts` and `src/lib/realtimeSyncEngine.ts` persist **8 verified keys** inside `org_settings`:

| Key | Written By | Purpose |
| --- | --- | --- |
| `organization` | `src/db/seed.ts`, `server.ts` (`PATCH /api/app/admin/settings`) | Organization name, review cadence defaults, governance settings |
| `auth_signing_secret` | `server.ts:1128-1143` | Auto-generated fallback JWT signing secret persisted across restarts when `SESSION_SECRET` env var is unset |
| `connector_realtime_state_v1` | `src/lib/realtimeSyncEngine.ts` | Per-provider webhook subscription IDs, expiry timestamps, delta cursor tokens (`@odata.deltaLink`), and `needsRecovery` flags |
| `doc_annotations_meta_v1` | `server.ts` | Page/slide anchor coordinates and resolved/reopened status linked to `document_comments.id` |
| `deck_assembly_drafts_v1` | `server.ts` | Saved Assemble Deck drafts and pinned source slide version references |
| `deck_slide_bookmarks_v1` | `server.ts` | Per-user bookmarked slide identifiers |
| `deck_assembly_gaps_v1` | `server.ts` | Content gaps logged during Assemble Deck topic planning |
| `prompt_sharing_v1` | `server.ts` | Visibility/sharing metadata for reusable prompts in `prompts` |

---

## 5. Drizzle Configuration, Migrations & Seeding

### Drizzle Kit (`src/db/drizzle.config.ts`)

- Schema file: `./src/db/schema.ts`
- Output directory: `./drizzle` *(Note: no generated migration SQL directory exists in the repository; schema updates are pushed directly.)*
- Dialect: `postgresql`, `schemaFilter: ['public']`
- Credentials: Requires `SQL_HOST`, `SQL_DB_NAME`, `SQL_ADMIN_USER`, and `SQL_ADMIN_PASSWORD` (loads `.env` via `dotenv.config()`).
- TLS setting: Defaults to `ssl: false` for local/Cloud SQL proxy; set `SQL_SSL="true"` to enable TLS (`{ rejectUnauthorized: false }`).
- Command:
  ```bash
  npx drizzle-kit push --config src/db/drizzle.config.ts
  ```

### Secondary B-Tree Indexes (20 Verified in PostgreSQL)

Defined in `src/db/schema.ts` and applied to PostgreSQL:
- `documents`: `documents_category_id_idx`, `documents_status_idx`, `documents_source_app_idx`, `documents_updated_at_idx`, `documents_owner_uid_idx`
- `document_versions`: `document_versions_doc_id_idx`
- `document_files`: `document_files_doc_id_idx`
- `approval_actions`: `approval_actions_doc_id_idx`
- `document_comments`: `document_comments_doc_id_idx`
- `notifications`: `notifications_recipient_uid_idx`, `notifications_doc_id_idx`
- `collection_items`: `collection_items_collection_id_idx`, `collection_items_doc_id_idx`
- `connector_sync_logs`: `connector_sync_logs_connector_id_idx`
- `chat_sessions`: `chat_sessions_user_uid_idx`
- `chat_messages`: `chat_messages_session_id_idx`
- `search_logs`: `search_logs_user_uid_idx`, `search_logs_created_at_idx`
- `audit_logs`: `audit_logs_created_at_idx`, `audit_logs_actor_uid_idx`

### Startup Seeding (`src/db/seed.ts`, `server.ts`)

On server startup, `seedDatabaseIfNeeded()` idempotently initializes:
1. Default `org_settings['organization']`, categories (`oneCloudHubSeed.ts`), connectors (updating `isConfigured` flags from current `process.env`), rollout milestones, sample enterprise documents (`richSeedData.ts`), prompts, custom apps, and the canonical 1CloudHub org chart (`src/data/orgDirectorySeed.ts`).
2. Ten seconds post-boot, `syncDocumentBinariesWithPostgres()` ensures local/bundled files in `uploads/` and `public/assets/sample-docs/` have matching `document_files` base64 rows in PostgreSQL.

---

## 6. Remaining Database Recommendations

1. **Base64 Binaries in PostgreSQL**: Storing uploaded files (`document_files.content_base64`) and compiled PPTX decks (`assembled_decks.content_base64`) as base64 text adds ~33% storage overhead and inflates WAL/backup size compared to external object storage (GCS/S3).
2. **JSONB Embeddings vs. `pgvector`**: `documents.embedding` stores `number[]` in JSONB and computes cosine similarity in Node.js memory. For larger corpora, migrating to PostgreSQL `pgvector` with an HNSW index is recommended.
3. **Versioned SQL Migration History**: Relying exclusively on `drizzle-kit push` works for development but lacks versioned, reviewable SQL rollback history under `drizzle/` for production releases.
