# SaaSCheck — DATABASE SCHEMA (live, current, actual — not aspirational)

> This file describes what ACTUALLY EXISTS in the database right now, today. Not what's planned, not what a pending implementation_plan.md proposes. Update this ONLY after a migration is both approved AND actually run and confirmed. If this file and a pending Antigravity plan disagree, the plan hasn't landed yet — this file is still correct until it does.

## Status: ACTIVE

---

### `organizations`
- **Added in:** Phase 1, migration `001_initial_schema.sql` (updated in Phase 3 `003_auth_rls_schema.sql`)
- **Purpose:** Manages system organizations.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `name` | TEXT | Organization name |
  | `owner_id` | UUID | Nullable, owner of the organization, references `auth.users(id)` |
  | `created_at` | TIMESTAMPTZ | Creation timestamp |
- **Constraints:** Primary Key. Foreign Key referencing `auth.users(id) ON DELETE SET NULL`.
- **Confirmed working:** Yes.

---

### `team_members`
- **Added in:** Phase 3, migration `003_auth_rls_schema.sql`
- **Purpose:** Links authenticated users to organizations with specific roles.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `user_id` | UUID | Foreign key referencing `auth.users(id)` |
  | `role` | VARCHAR(20) | User role in organization: `owner`, `admin`, or `member` |
  | `joined_at` | TIMESTAMPTZ | Join timestamp |
- **Constraints:**
  - Composite Primary Key `(org_id, user_id)`.
  - Foreign Key referencing `organizations(id) ON DELETE CASCADE`.
  - Foreign Key referencing `auth.users(id) ON DELETE CASCADE`.
  - Check constraint: `role IN ('owner', 'admin', 'member')`.
- **Trigger:** A database trigger automatically creates an `'owner'` membership record in `team_members` whenever an organization is created or updated with a non-null `owner_id`.
- **Confirmed working:** Yes.

### `integrations`
- **Added in:** Phase 1, migration `001_initial_schema.sql` (Altered in Phase 2, `008_add_inference_key_to_integrations.sql`)
- **Purpose:** Stores encrypted API keys for OpenAI, Anthropic, DeepSeek, and other integrations.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `provider` | provider_enum | ENUM: `openai`, `anthropic`, `vercel`, `github`, `twilio`, `datadog`, `mistral`, or `deepseek` |
  | `encrypted_api_key` | TEXT | Encrypted key (format: `iv:tag:ciphertext` or compound JSON) used for cost/usage polling |
  | `encrypted_inference_api_key` | TEXT | Encrypted key used for standard model inference operations |
  | `created_at` | TIMESTAMPTZ | Creation timestamp |
  | `updated_at` | TIMESTAMPTZ | Modification timestamp |
- **Constraints:**
  - Foreign Key to `organizations(id) ON DELETE CASCADE`.
  - Unique constraint `UNIQUE (org_id, provider)`.
- **Confirmed working:** Yes.

---

### `provider_usage`
- **Added in:** Phase 1, migration `001_initial_schema.sql`
- **Purpose:** Stores aggregated Plane 1 daily usage and cost records.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `team_id` | UUID | Nullable, stays NULL in Phase 1 |
  | `integration_id` | UUID | Foreign key referencing `integrations(id)` |
  | `provider` | provider_enum | ENUM provider value (e.g. `openai`, `anthropic`, `mistral`, `deepseek`) |
  | `provider_workspace_id` | TEXT | OpenAI `project_id` or Anthropic `workspace_id` |
  | `provider_key_id` | TEXT | `api_key_id` for both providers |
  | `model` | TEXT | Model name (e.g. `gpt-4o`, `claude-3-5-sonnet`) |
  | `date_bucket` | DATE | Daily aggregation date bucket |
  | `input_tokens` | BIGINT | Number of input/prompt tokens |
  | `output_tokens` | BIGINT | Number of output/completion tokens |
  | `cost_usd` | NUMERIC(10,6) | Proportional daily cost in USD |
  | `raw_response_json` | JSONB | Saved raw payloads for auditing |
  | `fetched_at` | TIMESTAMPTZ | Timestamp when the record was polled |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Foreign key to `integrations(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (integration_id, provider_workspace_id, provider_key_id, model, date_bucket)`.
- **Confirmed working:** Yes.

---

### `infra_usage`
- **Added in:** Phase 3, migration `002_add_infra_usage.sql`
- **Purpose:** Stores resource-based or SKU-based cloud infrastructure charges.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `team_id` | UUID | Nullable, stays NULL in Phase 3 |
  | `integration_id` | UUID | Foreign key referencing `integrations(id)` |
  | `provider` | provider_enum | ENUM: `vercel`, `github`, `twilio`, or `datadog` |
  | `resource_or_sku` | TEXT | Standardized name of service (e.g. `Function CPU`) |
  | `date_bucket` | DATE | Daily aggregation date bucket |
  | `quantity` | NUMERIC | Measured quantity consumed |
  | `unit` | TEXT | Measurement unit (e.g., `GB-Hours`, `requests`) |
  | `cost_usd` | NUMERIC(10,6) | Billed cost in USD |
  | `cost_is_estimated` | BOOLEAN | Indicates whether the cost was estimated locally rather than parsed from real billing data |
  | `raw_response_json` | JSONB | Stored raw API response objects |
  | `fetched_at` | TIMESTAMPTZ | Fetch timestamp |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Foreign key to `integrations(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (integration_id, resource_or_sku, date_bucket)`.
  > [!WARNING]
  > **Spec-derived, not confirmed against live billing data**
  > The parser/cost mappings for Vercel are derived from standard FOCUS v1.3 spec documents. Live validation is currently blocked as it requires a Vercel Pro/Enterprise subscription tier.

---

### `manual_spend`
- **Added in:** Phase 3, migration `005_recreate_manual_spend.sql`
- **Purpose:** Stores manual spend/usage records entered by users for Tier 3 manual-entry-only connectors (e.g. GLM/Z.ai, DeepSeek, Kimi).
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `provider` | TEXT | Provider identifier string (e.g., `'glm'`, `'deepseek'`, `'kimi'`, `'cohere'`) |
  | `date_bucket` | DATE | Date/month bucket for the recorded spend |
  | `cost_usd` | NUMERIC(10,6) | Billed cost in USD |
  | `quantity` | NUMERIC | Optional token count or count of seats |
  | `unit` | TEXT | Measurement unit (e.g., `'tokens'`, `'seats'`) |
  | `description` | TEXT | Description or notes |
  | `created_at` | TIMESTAMPTZ | Creation timestamp |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (org_id, provider, date_bucket)`.
- **Confirmed working:** Yes.

---

### `developer_keys`
- **Added in:** Phase 2, migration `007_add_proxy_tables.sql`
- **Purpose:** Stores API keys assigned to developers by organizations to route and authenticate LLM proxy traffic.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `developer_name` | TEXT | Name of developer assigned to this key |
  | `api_key` | TEXT | Unique API key used by the developer to authenticate at the proxy gateway |
  | `created_at` | TIMESTAMPTZ | Creation timestamp |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (api_key)`.
- **Confirmed working:** Yes.

---

### `prompt_logs`
- **Added in:** Phase 2, migration `007_add_proxy_tables.sql`
- **Purpose:** Records asynchronous, out-of-band telemetry for intercepted API requests (prompts and completions) via the proxy.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `developer_key_id` | UUID | Foreign key referencing `developer_keys(id)` |
  | `session_id` | TEXT | Time-based sliding session identifier |
  | `provider` | TEXT | Upstream LLM provider (`openai` or `anthropic`) |
  | `model` | TEXT | Upstream model identifier |
  | `prompt_text` | TEXT | Content of user prompt(s) |
  | `completion_text` | TEXT | Assistant completion response |
  | `input_tokens` | BIGINT | Input tokens consumed |
  | `output_tokens` | BIGINT | Output tokens consumed |
  | `cost_usd` | NUMERIC(10,6) | Billed cost in USD |
  | `cost_is_estimated` | BOOLEAN | Indicates whether the cost was estimated locally rather than parsed from real billing data |
  | `project_name` | TEXT | Associated project identifier |
  | `created_at` | TIMESTAMPTZ | Capture timestamp |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Foreign key to `developer_keys(id) ON DELETE CASCADE`.
- **Confirmed working:** Yes.

---

### `loop_resolutions`
- **Added in:** Phase 2, migration `009_create_loop_resolutions_table.sql`
- **Purpose:** Tracks developer loops caught by local Jaccard analysis and diagnostic LLM suggestions.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `org_id` | UUID | Foreign key referencing `organizations(id)` |
  | `session_id` | TEXT | Session identifier associated with loop |
  | `developer_key_id` | UUID | Foreign key referencing `developer_keys(id)` |
  | `project_name` | TEXT | Project identifier |
  | `flagged_at` | TIMESTAMPTZ | Time loop was detected |
  | `loop_details` | JSONB | Debug properties (timestamps, prompt Jaccard score arrays) |
  | `resolved_prompt` | TEXT | Recommended alternative prompt |
  | `failed_reason` | TEXT | Categorized error explanation |
  | `estimated_tokens_saved`| BIGINT | Estimated total tokens saved by alternative |
  | `estimated_cost_saved` | NUMERIC(10,6) | Wasted cost logged in loop |
  | `status` | VARCHAR(25) | Trigger status: `pending`, `resolved`, `dismissed`, `failed_to_resolve` |
  | `resolved_at` | TIMESTAMPTZ | Time suggestion was accepted/dismissed |
- **Constraints:**
  - Foreign key to `organizations(id) ON DELETE CASCADE`.
  - Foreign key to `developer_keys(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (org_id, session_id)`.
- **Confirmed working:** Yes.

---

### `bedrock_credentials`
- **Added in:** Phase 2, migration `026_create_bedrock_credentials.sql`
- **Purpose:** Stores isolated Amazon Bedrock Access Key and Region credentials linked to a specific proxy gateway route.
- **Columns:**
  | Column | Type | Notes |
  |---|---|---|
  | `id` | UUID | Primary key, default `gen_random_uuid()` |
  | `proxy_route_id` | UUID | Unique, foreign key referencing `proxy_routes(id) ON DELETE CASCADE` |
  | `access_key_id` | TEXT | AWS Access Key ID |
  | `encrypted_secret_access_key` | TEXT | Encrypted AWS Secret Access Key (format: `iv:tag:ciphertext`) |
  | `region` | TEXT | AWS Bedrock deployment region (e.g. `us-east-1`) |
  | `created_at` | TIMESTAMPTZ | Creation timestamp |
- **Constraints:**
  - Primary Key.
  - Foreign Key to `proxy_routes(id) ON DELETE CASCADE`.
  - Unique constraint: `UNIQUE (proxy_route_id)`.
- **Confirmed working:** Yes.

---

## Row Level Security (RLS) Policies
Row Level Security is enabled across all organization-scoped tables to enforce multi-tenant isolation. To prevent policy recursion, the checks use `SECURITY DEFINER` database functions that query user membership bypassing policies.

#### RLS Helper Functions
* `check_membership(org_uuid UUID, user_uuid UUID)`: Returns `true` if `user_uuid` is associated with `org_uuid` in `team_members`.
* `check_membership_role(org_uuid UUID, user_uuid UUID, allowed_roles VARCHAR[])`: Returns `true` if `user_uuid` is associated with `org_uuid` and holds one of the `allowed_roles`.

#### Configured Policies
| Table | Operation | Allowed Roles | Policy Logic |
|---|---|---|---|
| `organizations` | `SELECT` | Authenticated | `check_membership(id, auth.uid())` |
| | `INSERT` | Authenticated | `owner_id = auth.uid()` (Sets creator as owner) |
| | `UPDATE` | Owner, Admin | `check_membership_role(id, auth.uid(), ARRAY['owner', 'admin'])` |
| | `DELETE` | Owner | `check_membership_role(id, auth.uid(), ARRAY['owner'])` |
| `team_members` | `SELECT` | Authenticated | `check_membership(org_id, auth.uid())` |
| | `ALL` | Owner, Admin | `check_membership_role(org_id, auth.uid(), ARRAY['owner', 'admin'])` |
| `integrations` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `provider_usage` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `infra_usage` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `manual_spend` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `developer_keys` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `prompt_logs` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |
| `loop_resolutions` | `ALL` | Authenticated | `check_membership(org_id, auth.uid())` |

---

## Change log
| Date | Change | Confirmed by |
|---|---|---|
| 2026-07-11 | Initial schema setup: created tables `organizations`, `integrations`, and `provider_usage` | Antigravity |
| 2026-07-11 | Created table `infra_usage` and altered `provider_enum` to support `vercel` | Antigravity |
| 2026-07-11 | Altered `provider_enum` to support `github` for infrastructure logs | Antigravity |
| 2026-07-11 | Created table `team_members`, added `owner_id` to `organizations`, enabled RLS policies, and verified tenant isolation via test suite | Antigravity |
| 2026-07-12 | Altered `provider_enum` to support `twilio`, `datadog`, and `mistral` in standalone migrations, implemented connectors and registered E2E verification test suites | Antigravity |
| 2026-07-12 | Recreated table `manual_spend` to support manual spend entry tracking for Tier 3 manual-entry connectors | Antigravity |
