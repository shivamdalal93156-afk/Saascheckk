# PHASE 2: Loop Resolution Specification (PHASE2_LOOP_RESOLUTION_SPEC.md)

This specification defines the architecture, database tables, and detection algorithms for the **Loop Resolution Suggestion** feature, Plane 2's primary USP.

---

## 1. Zero-Cost Local Loop Detection

To avoid introducing external API dependencies (such as OpenAI Embeddings) into the critical path, loop detection is executed using a lightweight local text-similarity algorithm on incoming session prompts.

### A. Jaccard Similarity Algorithm
For any two prompts $A$ and $B$:
1. Normalize text: convert to lowercase, strip punctuation, split into whitespace-delimited tokens.
2. Filter: keep unique tokens with length $\ge 3$ characters (ignoring trivial terms like `the`, `and`, `yes`, `etc`).
3. Compute Jaccard coefficient:
   $$J(A, B) = \frac{|A \cap B|}{|A \cup B|}$$

### B. Loop Trigger Criteria
A session is flagged as a **Stuck Loop** if it meets the following criteria:
* **Prompt count**: At least **3 prompts** recorded in the session.
* **Time window**: The 3 prompts occur within a **10-minute sliding window**.
* **Similarity threshold**: Consecutive prompt pairs in the sequence have a Jaccard similarity score **$J(A, B) \ge 0.70$**.

```mermaid
graph LR
    P1[Prompt 1] -->|J=0.78| P2[Prompt 2]
    P2 -->|J=0.82| P3[Prompt 3]
    subgraph 10-Minute Window
        P1
        P2
        P3
    end
    P3 -->|Trigger Loop| Flag[Flag Loop & Trigger Suggestion Async]
    
    style Flag fill:#7C2D12,stroke:#F97316,stroke-width:2px;
```

---

## 2. Suggestion Generation Architecture

Once a loop is flagged, SaaSCheck schedules an asynchronous out-of-band task (using the organization's high-reasoning model integration, such as Claude Sonnet or DeepSeek Pro) to compile the conversation history and generate the prescriptive resolution suggestion.

### A. Context Payload Compilation
The proxy gathers:
* The full chronological sequence of messages in the flagged session.
* The local Jaccard scores.
* The project name and developer name.

### B. System Prompt for Loop Analyst
```text
You are a Senior Agent Debugger. Your task is to analyze a failed development session where a developer/agent got stuck in a repetitive loop trying to accomplish a coding task.

Input: The sequence of prompts and responses from the session.

Output Requirements:
You must output a JSON object containing:
1. "resolved_prompt": A single, high-quality, comprehensive prompt that would have achieved the correct result in the first turn, eliminating the loop.
2. "failed_reason": A concise (one-sentence) explanation of why the original attempts failed (e.g., "The model lacked context on the routing table setup, causing repeated attempts to bind the wrong middleware").
3. "estimated_tokens_saved": An estimate of the total tokens wasted in the redundant attempts.
4. "estimated_cost_saved": The estimated cost wasted in the loop.

Format: Output ONLY raw JSON matching this schema, no markdown wrappers:
{
  "resolved_prompt": "...",
  "failed_reason": "...",
  "estimated_tokens_saved": 12000,
  "estimated_cost_saved": 0.05
}
```

---

## 3. Database Schema: `loop_resolutions`

Flagged loops and generated suggestions are stored in a new, tenant-isolated table.

```sql
CREATE TABLE IF NOT EXISTS loop_resolutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  developer_key_id UUID NOT NULL REFERENCES developer_keys(id) ON DELETE CASCADE,
  project_name TEXT NOT NULL,
  flagged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  -- Details of the loop sequence (Jaccard scores, prompt counts, timestamps)
  loop_details JSONB NOT NULL,
  
  -- Suggestion card output
  resolved_prompt TEXT,
  failed_reason TEXT,
  estimated_tokens_saved BIGINT DEFAULT 0,
  estimated_cost_saved NUMERIC(10,6) DEFAULT 0.0,
  
  -- Resolution workflow state
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed')),
  resolved_at TIMESTAMPTZ,
  
  CONSTRAINT unique_session_loop UNIQUE (session_id)
);

-- Enable RLS
ALTER TABLE loop_resolutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY loop_resolutions_policy ON loop_resolutions
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
```

---

## 4. Verification & Testing Strategy

Tests will be implemented under `scripts/verify-loop-resolution.js` checking:
1. **Local Loop Detection (Zero-Cost)**:
   - Feeds a fixture of 3 highly repetitive prompt text logs within 5 minutes. Confirms the Jaccard parser correctly flags the loop.
   - Feeds a fixture of 3 completely different prompts (low Jaccard scores) or prompts spread over 40 minutes. Confirms it does NOT flag the loop.
2. **Suggestion Pipeline (Mocked LLM Call)**:
   - Mocks the fetch call to the upstream high-reasoning model.
   - Verifies the prompt assembler constructs the correct context and saves the parsed JSON card into the `loop_resolutions` table.
3. **Verification State**:
   - **LIVE_VERIFIED: false** — The suggestion generation depends on the presence of a connected and funded organization integration key (OpenAI or Anthropic). Real-world loop resolution stays unverified until a live account key is set up.

---

## 5. UI Surface Integration (Dashboard Mapping)

Flagged loops and suggestions will surface on the manager dashboard under:
1. **Loop Alerts Panel**: Displays a count of active stuck loops and alerts managers of developers currently hitting loops.
2. **Before / After Suggestion Cards**:
   * **Left Card (Before)**: Chronological list of loop attempts with cost/token waste highlights.
   * **Right Card (After)**: The one-sentence "Failed Reason" and the copy-pasteable "Suggested Resolved Prompt".
