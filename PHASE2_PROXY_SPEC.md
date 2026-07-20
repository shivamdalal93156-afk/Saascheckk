# PHASE 2: Proxy Gateway Specification (PHASE2_PROXY_SPEC.md)

This specification defines the lightweight, high-performance proxy gateway (Plane 2) designed to intercept developer-side LLM traffic from AI coding agents (Claude Code, OpenCode, Cline, etc.) to capture prompts and completions asynchronously, while enforcing strict fail-open resilience.

---

## 1. Request & Response Schema Handling

The gateway exposes endpoints mirroring the two dominant LLM formats, performing lightweight request sniffing and response interception.

### A. Anthropic Messages API (`/v1/messages`)
Used primarily by Claude Code and Claude-based extensions.

* **Request Handling**:
  - **Headers**: Exposes endpoint at `/v1/messages` and captures the API key from the `x-api-key` header.
  - **Body Structure**: Reads standard Anthropic payload:
    ```json
    {
      "model": "claude-3-5-sonnet-20241022",
      "messages": [
        { "role": "user", "content": "How do I fix this leak?" }
      ],
      "max_tokens": 1024,
      "system": "You are an expert developer...",
      "stream": true
    }
    ```
* **Response Handling**:
  - **Non-Streaming**: Captures the final response block to extract token counts (`usage.input_tokens` and `usage.output_tokens`) and generated text content.
  - **Streaming (SSE)**: Parses the Server-Sent Events stream. Listens for `message_start` to read input usage, `content_block_delta` for text stream, and `message_delta` to capture output token counts.

---

### B. OpenAI-Compatible API (`/v1/chat/completions`)
Used by OpenCode, Cline, Roo Code, Aider, and Zed.

* **Request Handling**:
  - **Headers**: Exposes endpoint at `/v1/chat/completions` and captures the API key from the `Authorization: Bearer <key>` header.
  - **Body Structure**: Reads standard Chat Completions payload:
    ```json
    {
      "model": "gpt-4o",
      "messages": [
        { "role": "user", "content": "Write a regex matching emails." }
      ],
      "stream": false
    }
    ```
* **Response Handling**:
  - **Non-Streaming**: Captures `usage.prompt_tokens`, `usage.completion_tokens`, and the text completion block.
  - **Streaming (SSE)**: Listens for `data: ` chunks. Aggregates the `choices[0].delta.content` segments, and sniffs the final chunk containing `usage` statistics (exposed by modern providers like OpenAI, Anthropic, and DeepSeek via `stream_options: {"include_usage": true}`).

---

## 2. Fail-Open Logging Architecture

To ensure 100% uptime and zero latency penalties, the proxy operates under a strict **Fail-Open** paradigm. The critical path must only consist of forwarding the HTTP request to the upstream provider.

```mermaid
graph TD
    Client[Coding Agent Client] -->|HTTP Request| Proxy[SaaSCheck Gateway]
    Proxy -->|1. Forward Request Async| Upstream[Upstream LLM Provider]
    Proxy -->|2. Try Parse & Log| LogPipe[Async Processing Pipeline]
    LogPipe -->|Capture Payload| DB[(Database / Redis)]
    
    click Upstream "https://api.anthropic.com"
    
    style Proxy fill:#1E1B4B,stroke:#4F46E5,stroke-width:2px;
    style Upstream fill:#064E3B,stroke:#10B981,stroke-width:2px;
    style LogPipe fill:#7C2D12,stroke:#F97316,stroke-dasharray: 5 5;
```

### Implementation Safeguards:
1. **Timeout Separation**: Database logging and metadata parsing run completely out-of-band (via `process.nextTick` or post-response events).
2. **Stream Direct-Pipe**: For streaming responses, the proxy immediately pipes the upstream response stream back to the client (`response.pipe(res)`). Simultaneously, a separate passive collector stream clones the chunks for prompt/token aggregation.
3. **Global Exception Handling**: If the database is down, Redis is full, or our backend errors out during parsing, the exception is caught silently, a warning log is printed to stderr, and the client receives the clean, unmodified response directly from the LLM provider.

---

## 3. Session-Grouping Strategy for Loop Resolution

To enable **Loop Resolution** (Plane 2's primary USP), we cannot treat prompts as isolated inputs. We group developer actions into cohesive development sessions.

### A. Session Grouping
* **Session Identifier**: A session is defined by the tuple `(developer_id, project_name)`.
* **Session Inactivity Timeout (Session Window)**: A session remains open until a gap of **30 minutes of inactivity** occurs, after which the next prompt initializes a new session.
* **Loop Evaluation Sub-Window**: Loop detection evaluates the **last 5 consecutive prompts** within the active session (with a minimum requirement of 3 prompts).

### B. Cascading Loop Detection Pipeline
Loop detection is performed on raw, uncompressed text of consecutive prompts within the active session sub-window:
1. **Jaccard Similarity** (Primary local check): If Jaccard similarity is $\ge 0.70$ for all consecutive pairs in the 10-minute sliding window, the loop is confirmed. If it is $< 0.50$, it is discarded.
2. **Cosine Similarity on Embeddings** (Borderline escalation): Escalated if Jaccard similarity is between $0.50$ and $0.70$. Verified on raw text. If cosine similarity is $\ge 0.75$, the loop is confirmed.
3. For the detailed cascading pipeline, delivery paths, and state-graph logic, see [PHASE2_LOOP_RESOLUTION_SPEC.md](file:///c:/Users/SHIVAM/Desktop/new_saascheck/PHASE2_LOOP_RESOLUTION_SPEC.md).

---

## 4. Copy-Paste Config Steps for Development

### A. Claude Code Configuration
To route the official Anthropic Claude CLI tool through SaaSCheck:

1. Export the custom base URL variable pointing to the local proxy:
   ```bash
   export ANTHROPIC_BASE_URL="http://localhost:5000/api/proxy/anthropic"
   ```
2. Start Claude Code:
   ```bash
   claude
   ```

---

### B. OpenCode Configuration
OpenCode uses a project-local or global JSON configuration file (`opencode.json` located at the project root or `~/.config/opencode/opencode.json`). 

To route OpenCode requests through SaaSCheck, configure the proxy settings in the JSON file and restart OpenCode to load the changes:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "saascheck": {
      "npm": "@ai-sdk/openai-compatible",
      "name": "SaaSCheck Proxy",
      "options": {
        "baseURL": "http://localhost:5000/api/proxy/openai/v1",
        "apiKey": "{env:SAASCHECK_API_KEY}"
      },
      "models": {
        "gpt-4o": { "name": "GPT-4o" },
        "claude-3-5-sonnet-20241022": { "name": "Claude 3.5 Sonnet" }
      }
    }
  }
}
```

Ensure the environment variable `SAASCHECK_API_KEY` is set in your environment before starting the agent:
```bash
export SAASCHECK_API_KEY="sk-sc-dev-xxxxxx"
```

---

### C. Cline / Roo Code / Roo Clinic Configuration (Optional Extensions)
To configure GUI-based coding extensions (e.g., Cline, Roo Code) to run through SaaSCheck:

1. Open the Extension settings panel.
2. Select **OpenAI Compatible** as the Provider.
3. Set the **Base URL** (API URL) to:
   ```text
   http://localhost:5000/api/proxy/openai/v1
   ```
4. Enter your custom virtual Developer API key generated from the SaaSCheck dashboard as the **API Key** (e.g., `sk-sc-dev-xxxxxx`).
5. Choose your target model (e.g., `gpt-4o` or `claude-3-5-sonnet-20241022`).

