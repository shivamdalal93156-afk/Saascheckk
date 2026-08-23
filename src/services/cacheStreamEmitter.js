import { Readable } from 'stream';

/**
 * Splits text into natural token/word chunks (~3-5 words per chunk).
 * Provides natural streaming pacing for LLM client SDKs and markdown renderers.
 * 
 * @param {string} fullText
 * @param {number} wordsPerChunk Default 4 words per chunk
 * @returns {Array<string>} chunks
 */
export function chunkTextByWords(fullText, wordsPerChunk = 4) {
  if (!fullText || typeof fullText !== 'string') return [fullText || ''];

  const regex = new RegExp(`(?:(?:\\S+\\s+){1,${wordsPerChunk - 1}}\\S+|\\S+)`, 'g');
  const chunks = fullText.match(regex);
  return (chunks && chunks.length > 0) ? chunks : [fullText];
}

/**
 * Extracts complete text content and original usage numbers from stored response_body.
 * Works across Anthropic, OpenAI, and Gemini response formats.
 * 
 * @param {Object} responseBody
 * @param {string} fallbackModel
 * @returns {Object} { id, model, text, inputTokens, outputTokens, totalTokens }
 */
export function parseStoredResponseBody(responseBody, fallbackModel = null) {
  if (!responseBody || typeof responseBody !== 'object') {
    return {
      id: `resp-cache-${Date.now()}`,
      model: fallbackModel || 'unknown',
      text: '',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0
    };
  }

  const id = responseBody.id || responseBody.responseId || `resp-cache-${Date.now()}`;
  const model = responseBody.model || responseBody.modelVersion || fallbackModel || 'unknown';

  let text = '';
  // Anthropic style: content[0].text
  if (Array.isArray(responseBody.content)) {
    text = responseBody.content
      .map(c => (typeof c === 'string' ? c : c.text || ''))
      .join('\n');
  }
  // OpenAI style: choices[0].message.content
  else if (Array.isArray(responseBody.choices) && responseBody.choices[0]?.message?.content) {
    const content = responseBody.choices[0].message.content;
    text = typeof content === 'string' ? content : JSON.stringify(content);
  }
  // Gemini style: candidates[0].content.parts[0].text
  else if (Array.isArray(responseBody.candidates) && responseBody.candidates[0]?.content?.parts) {
    text = responseBody.candidates[0].content.parts
      .map(p => p.text || '')
      .join('\n');
  }

  // Token usage extraction
  const usage = responseBody.usage || {};
  const usageMeta = responseBody.usageMetadata || {};

  const inputTokens = usage.prompt_tokens ?? usage.input_tokens ?? usageMeta.promptTokenCount ?? 0;
  const outputTokens = usage.completion_tokens ?? usage.output_tokens ?? usageMeta.candidatesTokenCount ?? 0;
  const totalTokens = usage.total_tokens ?? usageMeta.totalTokenCount ?? (inputTokens + outputTokens);

  return {
    id,
    model,
    text,
    inputTokens,
    outputTokens,
    totalTokens
  };
}

/**
 * Helper to pause execution for a small artificial delay (default 15ms per chunk).
 */
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Streams a stored non-streaming cache hit response as real provider-specific SSE events.
 * 
 * Strategy:
 * - Chunking: Word-boundary chunking (~4 words / ~20 chars per chunk) matching LLM tokenizer output pacing.
 * - Pacing Delay: 15ms artificial delay between chunks (~150-250 tokens/sec pacing) providing a smooth, responsive SSE stream.
 * - Header: Sets text/event-stream, no-cache, keep-alive headers.
 * 
 * @param {Object} res Express response object (or mock response stream)
 * @param {Object} cachedResponseBody Full stored response body
 * @param {string} provider 'anthropic' | 'openai' | 'google' | 'deepseek'
 * @param {Object} options { delayMs: 15, wordsPerChunk: 4 }
 */
export async function emitCachedResponseAsStream(res, cachedResponseBody, provider = 'openai', options = {}) {
  const {
    delayMs = 15,
    wordsPerChunk = 4
  } = options;

  const prov = (provider || 'openai').toLowerCase();
  const parsed = parseStoredResponseBody(cachedResponseBody, options.model);
  const chunks = chunkTextByWords(parsed.text, wordsPerChunk);

  // Set standard SSE response headers
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('x-saascheck-cache', 'HIT');
  }

  const writeChunk = (str) => {
    if (typeof res.write === 'function') {
      res.write(str);
    }
  };

  const endStream = () => {
    if (typeof res.end === 'function') {
      res.end();
    }
  };

  // --- 1. ANTHROPIC SSE STREAMING FORMAT ---
  if (prov === 'anthropic') {
    const startEvent = {
      type: 'message_start',
      message: {
        id: parsed.id,
        type: 'message',
        role: 'assistant',
        content: [],
        model: parsed.model,
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: parsed.inputTokens, output_tokens: 0 }
      }
    };

    const blockStartEvent = {
      type: 'content_block_start',
      index: 0,
      content_block: { type: 'text', text: '' }
    };

    writeChunk(`event: message_start\ndata: ${JSON.stringify(startEvent)}\n\n`);
    writeChunk(`event: content_block_start\ndata: ${JSON.stringify(blockStartEvent)}\n\n`);

    for (const textDelta of chunks) {
      if (delayMs > 0) await sleep(delayMs);

      const deltaEvent = {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: textDelta }
      };
      writeChunk(`event: content_block_delta\ndata: ${JSON.stringify(deltaEvent)}\n\n`);
    }

    const blockStopEvent = { type: 'content_block_stop', index: 0 };
    const messageDeltaEvent = {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: parsed.outputTokens }
    };
    const messageStopEvent = { type: 'message_stop' };

    writeChunk(`event: content_block_stop\ndata: ${JSON.stringify(blockStopEvent)}\n\n`);
    writeChunk(`event: message_delta\ndata: ${JSON.stringify(messageDeltaEvent)}\n\n`);
    writeChunk(`event: message_stop\ndata: ${JSON.stringify(messageStopEvent)}\n\n`);
    endStream();
    return;
  }

  // --- 2. GOOGLE GEMINI SSE STREAMING FORMAT ---
  if (prov === 'google') {
    for (let i = 0; i < chunks.length; i++) {
      if (delayMs > 0 && i > 0) await sleep(delayMs);

      const textDelta = chunks[i];
      const isLast = i === chunks.length - 1;

      const candidateObj = {
        content: {
          parts: [{ text: textDelta }],
          role: 'model'
        },
        index: 0
      };

      if (isLast) {
        candidateObj.finishReason = 'STOP';
      }

      const geminiChunk = {
        candidates: [candidateObj],
        usageMetadata: {
          promptTokenCount: parsed.inputTokens,
          candidatesTokenCount: parsed.outputTokens,
          totalTokenCount: parsed.totalTokens
        },
        modelVersion: parsed.model || 'gemini-3.6-flash',
        responseId: parsed.id
      };

      writeChunk(`data: ${JSON.stringify(geminiChunk)}\n\n`);
    }
    endStream();
    return;
  }

  // --- 3. OPENAI / OPENAI-COMPATIBLE SSE STREAMING FORMAT (DEFAULT) ---
  // Initial Role Announcement Chunk
  const initChunk = {
    id: parsed.id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: parsed.model,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: '' },
        finish_reason: null
      }
    ]
  };
  writeChunk(`data: ${JSON.stringify(initChunk)}\n\n`);

  for (let i = 0; i < chunks.length; i++) {
    if (delayMs > 0) await sleep(delayMs);

    const deltaChunk = {
      id: parsed.id,
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model: parsed.model,
      choices: [
        {
          index: 0,
          delta: { content: chunks[i] },
          finish_reason: null
        }
      ]
    };
    writeChunk(`data: ${JSON.stringify(deltaChunk)}\n\n`);
  }

  // Final Chunk with Finish Reason & Real Cached Usage Object
  const finalChunk = {
    id: parsed.id,
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model: parsed.model,
    choices: [
      {
        index: 0,
        delta: {},
        finish_reason: 'stop'
      }
    ],
    usage: {
      prompt_tokens: parsed.inputTokens,
      completion_tokens: parsed.outputTokens,
      total_tokens: parsed.totalTokens
    }
  };
  writeChunk(`data: ${JSON.stringify(finalChunk)}\n\n`);
  writeChunk(`data: [DONE]\n\n`);
  endStream();
}

/**
 * Returns a stored non-streaming cache hit response as a single JSON response.
 * 
 * @param {Object} res Express response object
 * @param {Object} cachedResponseBody Full stored response body
 */
export function emitCachedResponseAsJson(res, cachedResponseBody) {
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('x-saascheck-cache', 'HIT');
  }

  if (typeof res.json === 'function') {
    return res.json(cachedResponseBody);
  }

  if (typeof res.write === 'function') {
    res.write(JSON.stringify(cachedResponseBody));
  }
  if (typeof res.end === 'function') {
    res.end();
  }
}

/**
 * Unified helper: Emits a cached response row to Express res stream, handling both streaming (SSE) and JSON formats.
 * 
 * @param {Object} res Express response object
 * @param {Object} cacheRow The DB row from response_cache (or response_body object)
 * @param {Object} options { stream: boolean, delayMs: number }
 */
export async function emitCachedResponse(res, cacheRow, options = {}) {
  if (!cacheRow) return;
  const responseBody = cacheRow.response_body || cacheRow;
  const isStream = Boolean(options.stream);

  if (isStream) {
    return emitCachedResponseAsStream(res, responseBody, cacheRow.provider || 'openai', {
      model: cacheRow.model,
      delayMs: options.delayMs !== undefined ? options.delayMs : 0
    });
  } else {
    return emitCachedResponseAsJson(res, responseBody);
  }
}
