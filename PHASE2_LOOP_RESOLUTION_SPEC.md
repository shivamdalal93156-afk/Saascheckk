# PHASE 2: Loop Resolution Specification (PHASE2_LOOP_RESOLUTION_SPEC.md)

This specification defines the architecture, database tables, and detection algorithms for the **Loop Resolution Suggestion** feature, Plane 2's primary USP.

---

## 1. Cascading Loop Detection Pipeline

To maintain high performance and manage COGS efficiently, loop detection follows a cascading strategy (cheap/local first, expensive/semantic only when needed). Loop detection is run within a defined session scope.

### A. Session Grouping & Window Definition
* **Session Identifier**: A session is defined by the tuple `(developer_id, project_name)`. 
* **Session Inactivity Timeout (Session Window)**: A session remains open until a gap of **30 minutes of inactivity** occurs, after which the next prompt initializes a new session.
* **Loop Evaluation Sub-Window**: Instead of a time clock, loop detection evaluates the **last 5 consecutive prompts** within the active session. If there are fewer than 5 prompts in the active session, it evaluates all prompts in the session (requiring a minimum of 3 prompts).

### B. Cascading Detection Pipeline with Suppression
Loop detection is purely mathematical (rule-based), never using LLM judgment for confirmation. The LLM runs only *post-confirmation* to generate suggestions.

To prevent duplicate suggestion generator calls (paid DeepSeek requests) on subsequent prompts while a developer remains stuck in the same loop, a **Suppression & Continuation check** is executed before running loop detection.

```mermaid
graph TD
    Start[New Prompt Logged in Session] --> CheckPending{Pending loop exists in session?}
    CheckPending -->|Yes| CalcContinuationJaccard[Calculate Jaccard with last prompt of loop]
    
    CalcContinuationJaccard --> CheckContJaccard{Continuation Jaccard J(A,B) >= 0.70?}
    CheckContJaccard -->|Yes| UpdateLoop[Update loop_details JSONB, update last_evaluated_prompt_index, suppress LLM call]
    CheckContJaccard -->|Borderline 0.50 <= J < 0.70| CalcContEmbeddings[Escalate to Cosine Similarity on Embeddings]
    CheckContJaccard -->|No < 0.50| Breakout[Topic changed: Mark existing loop resolved/dismissed]
    
    CalcContEmbeddings --> CheckContEmbeddings{Continuation Cosine Sim >= 0.75?}
    CheckContEmbeddings -->|Yes| UpdateLoop
    CheckContEmbeddings -->|No| Breakout
    
    CheckPending -->|No| GetWindow[Fetch up to last 5 prompts in active session]
    Breakout --> GetWindow
    GetWindow --> CheckCount{Prompt Count >= 3?}
    CheckCount -->|No| Exit[No Loop flagged]
    CheckCount -->|Yes| CalcJaccard[Calculate Jaccard on Consecutive Pairs]
    
    CalcJaccard --> CheckJaccard{All J(A,B) >= 0.70?}
    CheckJaccard -->|Yes| TriggerLoop[Flag Loop - Confirm Loop]
    CheckJaccard -->|Borderline 0.50 <= J < 0.70| CalcEmbeddings[Escalate to Cosine Similarity on Embeddings]
    CheckJaccard -->|No < 0.50| Exit
    
    CalcEmbeddings --> CheckEmbeddings{All Cosine Sim >= 0.75?}
    CheckEmbeddings -->|Yes| TriggerLoop
    CheckEmbeddings -->|No| Exit
    
    TriggerLoop --> PostConfirm[Create loop_resolutions row & Trigger Suggestion Pipeline Async]
```

1. **Step 1: Jaccard Similarity (Primary Gate - Free & Instant)**:
   - Normalize text: lowercase, strip punctuation, split into whitespace-delimited tokens.
   - Filter: Keep unique tokens with length $\ge 3$ characters (ignoring trivial terms like `the`, `and`, `yes`, `etc.`).
   - Compute Jaccard coefficient:
     $$J(A, B) = \frac{|A \cap B|}{|A \cup B|}$$
   - If Jaccard similarity between all consecutive prompt pairs in the sliding window is $\ge 0.70$, the loop is **confirmed** immediately.
   - If Jaccard similarity is $< 0.50$ for any pair, it is discarded (not a loop).

2. **Step 2: Cosine Similarity on Embeddings (Borderline Escalation)**:
   - If Jaccard similarity is borderline (between $0.50$ and $0.70$), escalate to cosine similarity on embeddings (e.g. OpenAI Embeddings).
   - Embeddings are computed on the **raw, uncompressed text** of the prompts. We never run embeddings on LLMLingua-compressed text.
   - If the cosine similarity between consecutive prompt pairs is $\ge 0.75$, the loop is **confirmed**. Otherwise, it is discarded.

### C. Loop Suppression & Breakout Logic
To ensure that continuation and breakout logic align perfectly with the detection pipeline and leave no undefined "dead zones," the suppression check follows the identical cascading structure:

1. **Calculate similarity between the new prompt and the last prompt of the confirmed loop**:
   - **Continuation Confirmed (Step 1)**: If the Jaccard similarity is $\ge 0.70$, the prompt is immediately confirmed as a continuation. The LLM call is **suppressed**, the prompt is appended to `loop_details` JSONB, and `last_evaluated_prompt_index` is updated.
   - **Breakout Confirmed (Step 1)**: If the Jaccard similarity is $< 0.50$, the developer has broken out of the loop (topic changed). The existing pending loop is transitioned to a non-pending status (`resolved` or `dismissed`). The new prompt is then evaluated as the start of a potential new loop sequence.
   - **Borderline Escalation (Step 2)**: If the Jaccard similarity is between $0.50$ and $0.70$, escalate to cosine similarity on the raw prompt embeddings.
     - **Continuation Confirmed (Step 2)**: If the cosine similarity is $\ge 0.75$, it is confirmed as a continuation (suppressed, row updated).
     - **Breakout Confirmed (Step 2)**: If the cosine similarity is $< 0.75$, a breakout is confirmed (existing loop closed, current prompt evaluated for a new loop).

If a breakout occurred and the developer subsequently loops again on a new topic in the same session, a new loop sequence is confirmed, creating a new `loop_resolutions` record with an incremented `loop_sequence_number`.

---

## 2. Suggestion Generation & Delivery Architecture

Once a loop is confirmed (or an on-demand button is clicked), SaaSCheck schedules an asynchronous out-of-band task using the platform-owned `SAASCHECK_ANALYSIS_API_KEY` (DeepSeek chat completions endpoint) to generate a resolution suggestion.

### A. Context Payload Compilation (State-Graph + Raw Text)
To prevent the LLM from misjudging the timeline or confusing superseded decisions with current ones, the model is fed both signals:
1. **Raw Session Text**: Full detail/reference (still the ground truth).
2. **Session State-Graph**: Explicitly tracks current vs superseded timeline states to reduce LLM guesswork.

#### Session State-Graph Structure:
- Incremental updates are performed as each prompt/response comes in:
  - **Rule-Based Check First (Cheap)**: Detect supersession phrases like `"instead"`, `"no wait"`, `"scrap that"`, `"actually do X"`.
  - **Classifier Call Escalation (Expensive)**: If the rule-based check is ambiguous, run a small, cheap classifier call (e.g. GPT-4o-mini or Claude Haiku) to judge if the new message supersedes a prior one.
- **Node definition**:
  ```json
  {
    "node_id": "UUID/Index",
    "prompt_text_summary": "Attempting to bind middleware to '/api' route",
    "status": "superseded", 
    "replaced_by": "node_4"
  }
  ```

### B. Two Delivery Paths with Different Gating Logic

#### 1. Daily/Weekly Batch Path (Manager / Reporter Facing)
- **Gating**: Requires autonomous detection. The Jaccard/embeddings cascading pipeline must fully confirm the loop before calling the LLM.
- **LLM Call**: Single LLM call to summarize the loop and suggest **one** better next prompt.
- **Output Requirements**:
  ```json
  {
    "resolved_prompt": "...",
    "failed_reason": "...",
    "estimated_tokens_saved": 12000,
    "estimated_cost_saved": 0.05
  }
  ```

#### 2. On-Demand "I'm Stuck" Button Path (Developer Facing)
- **Gating**: The developer click **is** the confirmation. Skip the cascading Jaccard/embedding gate. 
- **Signal**: Jaccard/cosine scores are calculated and passed to the LLM as *contextual hints* (e.g. `"Hint: prompts 2 & 3 have 88% similarity"`), but they do not block execution.
- **LLM Call**: Generates **2 candidate next-prompts** (slight variations) to provide alternatives.
- **UI Copy Constraints**: Never claim "the best prompt". Use humble phrasing like *"suggested next step"* or *"a stronger next prompt based on what's been tried"*.

### C. Mechanical Grounding Check (Hallucination Control)
To control hallucinations without weak self-verification (rubber-stamping), the output is subjected to a strict **non-LLM mechanical grounding check**:
1. Extract all key entities, filenames, and keywords from the LLM-suggested prompts.
2. Verify that every extracted entity appears literally in the raw source session text.
3. If any entity/fact is unverified (not in the source session), discard the suggestion.
4. **Fail-Open Policy**: If grounding fails, fall back to a generic checklist-style suggestion rather than showing ungrounded specifics.

---

## 3. Database Schema

Flagged loops, suggestions, and state-graphs are stored in tenant-isolated tables.

```sql
CREATE TABLE IF NOT EXISTS loop_resolutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  developer_key_id UUID NOT NULL REFERENCES developer_keys(id) ON DELETE CASCADE,
  project_name TEXT NOT NULL,
  flagged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  -- Distinct loop sequence count within the same session
  loop_sequence_number INT NOT NULL DEFAULT 1,
  
  -- The index/ID of the last prompt processed or added to the loop
  last_evaluated_prompt_index INT NOT NULL,
  
  -- Details of the loop sequence (Jaccard scores, prompt counts, timestamps, method used)
  loop_details JSONB NOT NULL,
  
  -- Suggestion card output
  resolved_prompt TEXT,
  failed_reason TEXT,
  estimated_tokens_saved BIGINT DEFAULT 0,
  estimated_cost_saved NUMERIC(10,6) DEFAULT 0.0,
  
  -- Resolution workflow state
  status VARCHAR(25) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'dismissed', 'failed_to_resolve')),
  resolved_at TIMESTAMPTZ,
  
  CONSTRAINT unique_session_loop UNIQUE (org_id, session_id, loop_sequence_number)
);

CREATE TABLE IF NOT EXISTS session_state_graphs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  graph_data JSONB NOT NULL, -- Nodes and edges representing the decision states
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  CONSTRAINT unique_session_graph UNIQUE (org_id, session_id)
);

-- Enable RLS
ALTER TABLE loop_resolutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY loop_resolutions_policy ON loop_resolutions
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));

ALTER TABLE session_state_graphs ENABLE ROW LEVEL SECURITY;
CREATE POLICY session_state_graphs_policy ON session_state_graphs
  FOR ALL TO authenticated USING (check_membership(org_id, auth.uid()));
```

---

## 4. Verification & Testing Strategy

Tests will be implemented under `scripts/verify-loop-resolution.js` checking:
1. **Cascading Loop Detection**:
   - Verify Jaccard flags consecutive repetitive text instantly.
   - Verify borderline cases correctly trigger cosine embedding check.
   - Verify non-repetitive prompts exit without flagging.
2. **Session State-Graph Updates**:
   - Verify rule-based checks identify supersession phrases.
   - Verify state-graph logs current and superseded nodes correctly.
3. **Grounding & Fail-Open Check**:
   - Verify the mechanical check catches hallucinated entities/filenames.
   - Verify fail-open fallback to generic checklist on grounding failure.
4. **Verification State**:
   - **LIVE_VERIFIED**: false. Real-world suggestion requires `SAASCHECK_ANALYSIS_API_KEY`.

---

## 5. UI Surface Integration (Dashboard Mapping)

* **Loop Alerts Panel**: Displays active loop counts on the manager dashboard.
* **Before / After Suggestion Cards**:
  - **Left Card (Before)**: Chronological list of attempts, highlighted timeline, and token/cost waste.
  - **Right Card (After)**: Failed reason and the copy-pasteable suggestion (or options of candidate suggestions for developer's on-demand stuck view).
