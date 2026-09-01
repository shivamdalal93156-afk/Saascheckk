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

  const regex = new RegExp(`(?:(?:\\S+\\s*){1,${wordsPerChunk}})`, 'g');
  const chunks = fullText.match(regex);
  return (chunks && chunks.length > 0) ? chunks : [fullText];
}

/**
 * Extracts complete text content, original usage numbers, and terminal metadata from stored response_body.
 * Works across Anthropic, OpenAI, and Gemini response formats.
 * 
 * @param {Object} responseBody
 * @param {string} fallbackModel
 * @returns {Object} { id, model, text, inputTokens, outputTokens, totalTokens, finishReason, stopReason, stopSequence, created, systemFingerprint }
 */
export function parseStoredResponseBody(responseBody, fallbackModel = null) {
  if (!responseBody || typeof responseBody !== 'object') {
    return {
      id: `resp-cache-${Date.now()}`,
      model: fallbackModel || 'unknown',
      text: '',
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      finishReason: 'stop',
      stopReason: 'end_turn',
      stopSequence: null,
      toolCalls: [],
      toolUseBlocks: [],
      rawChunks: null,
      created: Math.floor(Date.now() / 1000),
      systemFingerprint: null
    };
  }

  const rawChunks = Array.isArray(responseBody.rawChunks)
    ? responseBody.rawChunks
    : (Array.isArray(responseBody._rawStreamChunks) ? responseBody._rawStreamChunks : null);

  const id = responseBody.id || responseBody.responseId || `resp-cache-${Date.now()}`;
  const model = responseBody.model || responseBody.modelVersion || fallbackModel || 'unknown';
  const created = responseBody.created || Math.floor(Date.now() / 1000);
  const systemFingerprint = responseBody.system_fingerprint || null;

  let text = '';
  let finishReason = 'stop';
  let stopReason = 'end_turn';
  let stopSequence = null;
  let toolCalls = [];
  let toolUseBlocks = [];

  // Anthropic style: content array
  if (Array.isArray(responseBody.content)) {
    const textParts = [];
    for (const block of responseBody.content) {
      if (typeof block === 'string') {
        textParts.push(block);
      } else if (block?.type === 'text') {
        textParts.push(block.text || '');
      } else if (block?.type === 'tool_use') {
        toolUseBlocks.push(block);
      }
    }
    text = textParts.join('\n');

    if (responseBody.stop_reason) {
      stopReason = responseBody.stop_reason;
      finishReason = responseBody.stop_reason === 'end_turn' ? 'stop' : (responseBody.stop_reason === 'tool_use' ? 'tool_calls' : responseBody.stop_reason);
    } else if (toolUseBlocks.length > 0) {
      stopReason = 'tool_use';
      finishReason = 'tool_calls';
    }

    if (responseBody.stop_sequence !== undefined) {
      stopSequence = responseBody.stop_sequence;
    }
  }
  // OpenAI style: choices[0].message
  else if (Array.isArray(responseBody.choices) && responseBody.choices[0]) {
    const choice = responseBody.choices[0];
    const msg = choice.message || choice.delta || {};
    const content = msg.content ?? choice.text;
    text = typeof content === 'string' ? content : (content ? JSON.stringify(content) : '');

    if (Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0) {
      toolCalls = msg.tool_calls;
    } else if (Array.isArray(responseBody.tool_calls) && responseBody.tool_calls.length > 0) {
      toolCalls = responseBody.tool_calls;
    }

    if (choice.finish_reason) {
      finishReason = choice.finish_reason;
      stopReason = choice.finish_reason === 'stop' ? 'end_turn' : (choice.finish_reason === 'tool_calls' ? 'tool_use' : choice.finish_reason);
    } else if (toolCalls.length > 0) {
      finishReason = 'tool_calls';
      stopReason = 'tool_use';
    }

    if (choice.stop_sequence !== undefined) {
      stopSequence = choice.stop_sequence;
    }
  }
  // Gemini style: candidates[0].content.parts
  else if (Array.isArray(responseBody.candidates) && responseBody.candidates[0]?.content?.parts) {
    const candidate = responseBody.candidates[0];
    text = candidate.content.parts
      .map(p => p.text || '')
      .join('\n');
    if (candidate.finishReason) {
      finishReason = candidate.finishReason.toLowerCase();
      stopReason = finishReason === 'stop' ? 'end_turn' : finishReason;
    }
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
    totalTokens,
    finishReason,
    stopReason,
    stopSequence,
    toolCalls,
    toolUseBlocks,
    rawChunks,
    created,
    systemFingerprint
  };
}

/**
 * Helper to pause execution for a small artificial delay.
 */
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/**
 * Streams a stored non-streaming cache hit response as real provider-specific SSE events.
 * Supports raw chunk arrays, structured tool calls (delta.tool_calls / tool_use), and text deltas.
 * 
 * @param {Object} res Express response object (or mock response stream)
 * @param {Object} cachedResponseBody Full stored response body
 * @param {string} provider 'anthropic' | 'openai' | 'google' | 'deepseek'
 * @param {Object} options { delayMs: number, wordsPerChunk: number, model: string }
 */
export async function emitCachedResponseAsStream(res, cachedResponseBody, provider = 'openai', options = {}) {
  const {
    delayMs = 0,
    wordsPerChunk = 4
  } = options;

  const prov = (provider || 'openai').toLowerCase();
  const parsed = parseStoredResponseBody(cachedResponseBody, options.model);

  // Set standard SSE response headers
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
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

  // --- RAW NATIVE STREAM CHUNK REPLAY PATH ---
  if (Array.isArray(parsed.rawChunks) && parsed.rawChunks.length > 0) {
    for (let i = 0; i < parsed.rawChunks.length; i++) {
      if (delayMs > 0 && i > 0) await sleep(delayMs);
      const chunk = parsed.rawChunks[i];
      const chunkStr = typeof chunk === 'string' ? chunk : `data: ${JSON.stringify(chunk)}\n\n`;
      writeChunk(chunkStr.endsWith('\n\n') ? chunkStr : `${chunkStr}\n\n`);
    }
    endStream();
    return;
  }

  // --- 1. ANTHROPIC SSE STREAMING FORMAT ---
  if (prov === 'anthropic' || prov === 'claude') {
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
        usage: { input_tokens: parsed.inputTokens, output_tokens: 1 }
      }
    };
    writeChunk(`event: message_start\ndata: ${JSON.stringify(startEvent)}\n\n`);

    // A. Text Content Blocks
    if (parsed.text) {
      const blockStartEvent = {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' }
      };
      writeChunk(`event: content_block_start\ndata: ${JSON.stringify(blockStartEvent)}\n\n`);

      const textChunks = chunkTextByWords(parsed.text, wordsPerChunk);
      for (const textDelta of textChunks) {
        if (delayMs > 0) await sleep(delayMs);

        const deltaEvent = {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: textDelta }
        };
        writeChunk(`event: content_block_delta\ndata: ${JSON.stringify(deltaEvent)}\n\n`);
      }

      const blockStopEvent = { type: 'content_block_stop', index: 0 };
      writeChunk(`event: content_block_stop\ndata: ${JSON.stringify(blockStopEvent)}\n\n`);
    }

    // B. Structured Tool Use Blocks
    if (Array.isArray(parsed.toolUseBlocks) && parsed.toolUseBlocks.length > 0) {
      for (let tIdx = 0; tIdx < parsed.toolUseBlocks.length; tIdx++) {
        const tool = parsed.toolUseBlocks[tIdx];
        const blockIndex = parsed.text ? tIdx + 1 : tIdx;

        const toolStartEvent = {
          type: 'content_block_start',
          index: blockIndex,
          content_block: {
            type: 'tool_use',
            id: tool.id || `tool_${Date.now()}_${tIdx}`,
            name: tool.name || 'tool_function',
            input: {}
          }
        };
        writeChunk(`event: content_block_start\ndata: ${JSON.stringify(toolStartEvent)}\n\n`);

        const rawJsonInput = typeof tool.input === 'string' ? tool.input : JSON.stringify(tool.input || {});
        const jsonChunks = chunkTextByWords(rawJsonInput, wordsPerChunk);

        for (const jsonChunk of jsonChunks) {
          if (delayMs > 0) await sleep(delayMs);
          const toolDeltaEvent = {
            type: 'content_block_delta',
            index: blockIndex,
            delta: {
              type: 'input_json_delta',
              partial_json: jsonChunk
            }
          };
          writeChunk(`event: content_block_delta\ndata: ${JSON.stringify(toolDeltaEvent)}\n\n`);
        }

        const toolStopEvent = { type: 'content_block_stop', index: blockIndex };
        writeChunk(`event: content_block_stop\ndata: ${JSON.stringify(toolStopEvent)}\n\n`);
      }
    }

    const messageDeltaEvent = {
      type: 'message_delta',
      delta: {
        stop_reason: parsed.stopReason || (parsed.toolUseBlocks.length > 0 ? 'tool_use' : 'end_turn'),
        stop_sequence: parsed.stopSequence || null
      },
      usage: { output_tokens: parsed.outputTokens }
    };
    const messageStopEvent = { type: 'message_stop' };

    writeChunk(`event: message_delta\ndata: ${JSON.stringify(messageDeltaEvent)}\n\n`);
    writeChunk(`event: message_stop\ndata: ${JSON.stringify(messageStopEvent)}\n\n`);
    endStream();
    return;
  }

  // --- 2. GOOGLE GEMINI SSE STREAMING FORMAT ---
  if (prov === 'google' || prov === 'gemini') {
    const textChunks = chunkTextByWords(parsed.text, wordsPerChunk);
    for (let i = 0; i < textChunks.length; i++) {
      if (delayMs > 0 && i > 0) await sleep(delayMs);

      const textDelta = textChunks[i];
      const isLast = i === textChunks.length - 1;

      const candidateObj = {
        content: {
          parts: [{ text: textDelta }],
          role: 'model'
        },
        index: 0
      };

      if (isLast) {
        candidateObj.finishReason = (parsed.finishReason || 'STOP').toUpperCase();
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

  // --- 3. OPENAI / OPENAI-COMPATIBLE / DEEPSEEK SSE STREAMING FORMAT (DEFAULT) ---
  // Initial Role Announcement Chunk
  const initChunk = {
    id: parsed.id,
    object: 'chat.completion.chunk',
    created: parsed.created,
    model: parsed.model,
    system_fingerprint: parsed.systemFingerprint,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: '' },
        finish_reason: null
      }
    ]
  };
  writeChunk(`data: ${JSON.stringify(initChunk)}\n\n`);

  // A. Text Content Streaming
  if (parsed.text) {
    const textChunks = chunkTextByWords(parsed.text, wordsPerChunk);
    for (let i = 0; i < textChunks.length; i++) {
      if (delayMs > 0) await sleep(delayMs);

      const deltaChunk = {
        id: parsed.id,
        object: 'chat.completion.chunk',
        created: parsed.created,
        model: parsed.model,
        system_fingerprint: parsed.systemFingerprint,
        choices: [
          {
            index: 0,
            delta: { content: textChunks[i] },
            finish_reason: null
          }
        ]
      };
      writeChunk(`data: ${JSON.stringify(deltaChunk)}\n\n`);
    }
  }

  // B. Structured Tool Calls Streaming
  if (Array.isArray(parsed.toolCalls) && parsed.toolCalls.length > 0) {
    for (let tIdx = 0; tIdx < parsed.toolCalls.length; tIdx++) {
      const tool = parsed.toolCalls[tIdx];
      const fnName = tool.function?.name || tool.name || 'tool_function';
      const fnArgs = typeof tool.function?.arguments === 'string'
        ? tool.function.arguments
        : JSON.stringify(tool.function?.arguments || tool.arguments || {});

      // Tool Call Announcement
      const toolHeaderChunk = {
        id: parsed.id,
        object: 'chat.completion.chunk',
        created: parsed.created,
        model: parsed.model,
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: tIdx,
                  id: tool.id || `call_${Date.now()}_${tIdx}`,
                  type: 'function',
                  function: {
                    name: fnName,
                    arguments: ''
                  }
                }
              ]
            },
            finish_reason: null
          }
        ]
      };
      writeChunk(`data: ${JSON.stringify(toolHeaderChunk)}\n\n`);

      // Tool Call Arguments Stream
      const argChunks = chunkTextByWords(fnArgs, wordsPerChunk);
      for (const argDelta of argChunks) {
        if (delayMs > 0) await sleep(delayMs);
        const argChunkObj = {
          id: parsed.id,
          object: 'chat.completion.chunk',
          created: parsed.created,
          model: parsed.model,
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: tIdx,
                    function: {
                      arguments: argDelta
                    }
                  }
                ]
              },
              finish_reason: null
            }
          ]
        };
        writeChunk(`data: ${JSON.stringify(argChunkObj)}\n\n`);
      }
    }
  }

  // Final Terminal Chunk with Preserved Finish Reason & Real Cached Usage Object
  const finalFinishReason = parsed.toolCalls?.length > 0 ? 'tool_calls' : (parsed.finishReason || 'stop');
  const finalChunk = {
    id: parsed.id,
    object: 'chat.completion.chunk',
    created: parsed.created,
    model: parsed.model,
    system_fingerprint: parsed.systemFingerprint,
    choices: [
      {
        index: 0,
        delta: {},
        finish_reason: finalFinishReason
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
 * Validates an SSE stream string against provider schema invariants.
 * Ensures that 100% of event payloads parse cleanly with 0 JSON errors.
 * 
 * @param {string} sseOutput Full raw text stream
 * @param {string} provider 'openai' | 'anthropic' | 'google'
 * @returns {{ isValid: boolean, eventCount: number, parsedEvents: Array<Object>, reconstructedText: string }}
 */
export function validateSSEStream(sseOutput, provider = 'openai') {
  if (!sseOutput || typeof sseOutput !== 'string') {
    throw new Error('SSE output is empty or not a string');
  }

  const prov = (provider || 'openai').toLowerCase();
  const rawBlocks = sseOutput.split('\n\n').map(b => b.trim()).filter(Boolean);

  const parsedEvents = [];
  let reconstructedText = '';
  let seenDone = false;
  let seenMessageStart = false;
  let seenMessageStop = false;

  for (let i = 0; i < rawBlocks.length; i++) {
    const block = rawBlocks[i];
    const lines = block.split('\n');

    let eventType = null;
    let dataStr = null;

    for (const line of lines) {
      if (line.startsWith('event: ')) {
        eventType = line.slice(7).trim();
      } else if (line.startsWith('data: ')) {
        dataStr = line.slice(6).trim();
      }
    }

    if (!dataStr) {
      throw new Error(`SSE block #${i} is missing data line: "${block}"`);
    }

    if (dataStr === '[DONE]') {
      seenDone = true;
      continue;
    }

    let parsedJson;
    try {
      parsedJson = JSON.parse(dataStr);
    } catch (parseErr) {
      throw new Error(`SSE Block #${i} failed JSON parsing: ${parseErr.message}\nRaw Data: ${dataStr}`);
    }

    parsedEvents.push({ eventType, data: parsedJson });

    if (prov === 'openai' || prov === 'deepseek') {
      if (parsedJson.object !== 'chat.completion.chunk') {
        throw new Error(`OpenAI chunk #${i} object is not 'chat.completion.chunk'`);
      }
      if (!Array.isArray(parsedJson.choices) || parsedJson.choices.length === 0) {
        throw new Error(`OpenAI chunk #${i} missing choices array`);
      }
      if (parsedJson.choices[0].delta?.content) {
        reconstructedText += parsedJson.choices[0].delta.content;
      }
    } else if (prov === 'anthropic' || prov === 'claude') {
      if (eventType === 'message_start' || parsedJson.type === 'message_start') {
        seenMessageStart = true;
      } else if (eventType === 'content_block_delta' || parsedJson.type === 'content_block_delta') {
        if (parsedJson.delta?.text) {
          reconstructedText += parsedJson.delta.text;
        }
      } else if (eventType === 'message_stop' || parsedJson.type === 'message_stop') {
        seenMessageStop = true;
      }
    } else if (prov === 'google' || prov === 'gemini') {
      if (Array.isArray(parsedJson.candidates) && parsedJson.candidates[0]?.content?.parts) {
        for (const part of parsedJson.candidates[0].content.parts) {
          if (part.text) reconstructedText += part.text;
        }
      }
    }
  }

  if ((prov === 'openai' || prov === 'deepseek') && !seenDone) {
    throw new Error('OpenAI stream did not terminate with data: [DONE]');
  }

  if ((prov === 'anthropic' || prov === 'claude') && (!seenMessageStart || !seenMessageStop)) {
    throw new Error('Anthropic stream missing message_start or message_stop envelope');
  }

  return {
    isValid: true,
    eventCount: parsedEvents.length,
    parsedEvents,
    reconstructedText
  };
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
