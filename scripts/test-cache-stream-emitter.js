import dotenv from 'dotenv';
import {
  emitCachedResponseAsStream,
  emitCachedResponseAsJson,
  parseStoredResponseBody,
  validateSSEStream
} from '../src/services/cacheStreamEmitter.js';

dotenv.config();

/**
 * Mock Response Stream buffer to capture headers and emitted SSE output string chunks.
 */
class MockResponse {
  constructor() {
    this.headers = {};
    this.output = '';
    this.ended = false;
    this.jsonPayload = null;
  }

  setHeader(key, val) {
    this.headers[key.toLowerCase()] = val;
  }

  write(chunk) {
    this.output += chunk.toString('utf-8');
  }

  json(obj) {
    this.jsonPayload = obj;
    this.output = JSON.stringify(obj);
    this.ended = true;
  }

  end() {
    this.ended = true;
  }
}

async function runStreamEmitterTestSuite() {
  console.log('================================================================');
  console.log('STREAM EMITTER ALIGNMENT & VALIDATION SUITE (OPENAI/ANTHROPIC/GEMINI/TOOLS)');
  console.log('================================================================\n');

  // Real cached completion payload for OpenAI with custom stop sequence & finish_reason
  const openaiCachedResponse = {
    id: 'chatcmpl-cache-hit-openai-999',
    object: 'chat.completion',
    created: 1787452500,
    model: 'gpt-4o',
    system_fingerprint: 'fp_44709d6fcb',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: 'Database indexing significantly accelerates row retrieval by maintaining structured lookup B-trees.'
        },
        finish_reason: 'stop',
        stop_sequence: null
      }
    ],
    usage: {
      prompt_tokens: 42,
      completion_tokens: 18,
      total_tokens: 60
    }
  };

  // Real cached completion payload for Anthropic with custom stop sequence
  const anthropicCachedResponse = {
    id: 'msg_cache_hit_anthropic_777',
    type: 'message',
    role: 'assistant',
    model: 'claude-3-5-sonnet-20241022',
    content: [
      {
        type: 'text',
        text: 'Anthropic Claude supports high-throughput prompt caching for repetitive context blocks.'
      }
    ],
    stop_reason: 'end_turn',
    stop_sequence: '```',
    usage: {
      input_tokens: 58,
      output_tokens: 16
    }
  };

  // Real cached completion payload for Gemini
  const geminiCachedResponse = {
    responseId: 'SPSKarCGKMa8qfkPqJzcsAo',
    modelVersion: 'gemini-3.6-flash',
    candidates: [
      {
        content: {
          role: 'model',
          parts: [
            { text: 'Database normalization is the process of organizing data in a relational database to minimize data redundancy.' }
          ]
        },
        finishReason: 'STOP',
        index: 0
      }
    ],
    usageMetadata: {
      promptTokenCount: 12,
      candidatesTokenCount: 20,
      totalTokenCount: 32
    }
  };

  // Structured Tool Call Payload for OpenAI
  const openaiToolCallResponse = {
    id: 'chatcmpl-tool-call-123',
    object: 'chat.completion',
    created: 1787452600,
    model: 'gpt-4o',
    choices: [
      {
        index: 0,
        message: {
          role: 'assistant',
          content: null,
          tool_calls: [
            {
              id: 'call_lookup_schema_99',
              type: 'function',
              function: {
                name: 'lookup_table_schema',
                arguments: JSON.stringify({ table_name: 'organizations', include_indexes: true })
              }
            }
          ]
        },
        finish_reason: 'tool_calls'
      }
    ],
    usage: { prompt_tokens: 30, completion_tokens: 25, total_tokens: 55 }
  };

  // Structured Tool Call Payload for Anthropic
  const anthropicToolCallResponse = {
    id: 'msg_tool_call_456',
    type: 'message',
    role: 'assistant',
    model: 'claude-3-5-sonnet-20241022',
    content: [
      {
        type: 'tool_use',
        id: 'toolu_01A09q90tc1q09',
        name: 'execute_sql_query',
        input: { query: 'SELECT * FROM organizations WHERE billing_review_required = TRUE' }
      }
    ],
    stop_reason: 'tool_use',
    usage: { input_tokens: 40, output_tokens: 30 }
  };

  // Raw vendor native chunks payload
  const rawChunksResponse = {
    id: 'resp-raw-vendor-001',
    model: 'gpt-4o',
    rawChunks: [
      'data: {"id":"chatcmpl-raw-1","choices":[{"index":0,"delta":{"role":"assistant","content":"First chunk"}}]}\n\n',
      'data: {"id":"chatcmpl-raw-1","choices":[{"index":0,"delta":{"content":" second chunk"}}]}\n\n',
      'data: {"id":"chatcmpl-raw-1","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"total_tokens":20}}\n\n',
      'data: [DONE]\n\n'
    ]
  };

  // ----------------------------------------------------------------
  // TEST 1: OpenAI SSE Streaming Schema & Zero JSON Parse Error Assertion
  // ----------------------------------------------------------------
  console.log('[TEST 1: OpenAI SSE Stream Validation]');
  const mockResOpenAI = new MockResponse();
  await emitCachedResponseAsStream(mockResOpenAI, openaiCachedResponse, 'openai', { delayMs: 0, wordsPerChunk: 3 });

  console.log('OpenAI Headers:', mockResOpenAI.headers);
  const openAiValidation = validateSSEStream(mockResOpenAI.output, 'openai');
  console.log(`Parsed ${openAiValidation.eventCount} OpenAI SSE chunks without error.`);
  console.log(`Reconstructed Text: "${openAiValidation.reconstructedText}"`);

  // Assert metadata preservation
  const finalChunk = openAiValidation.parsedEvents[openAiValidation.parsedEvents.length - 1].data;
  if (finalChunk.choices[0].finish_reason !== 'stop') {
    throw new Error(`OpenAI finish_reason mismatch: expected 'stop', got ${finalChunk.choices[0].finish_reason}`);
  }
  if (finalChunk.usage.total_tokens !== 60) {
    throw new Error(`OpenAI total_tokens mismatch: expected 60, got ${finalChunk.usage.total_tokens}`);
  }
  if (openAiValidation.reconstructedText !== openaiCachedResponse.choices[0].message.content) {
    throw new Error('OpenAI stream text reconstruction mismatch!');
  }
  console.log('✅ TEST 1 PASSED: OpenAI SSE stream matches provider specification 100% with zero JSON parsing errors.\n');

  // ----------------------------------------------------------------
  // TEST 2: Anthropic SSE Streaming Schema & Metadata Preservation
  // ----------------------------------------------------------------
  console.log('[TEST 2: Anthropic SSE Stream Validation]');
  const mockResAnthropic = new MockResponse();
  await emitCachedResponseAsStream(mockResAnthropic, anthropicCachedResponse, 'anthropic', { delayMs: 0, wordsPerChunk: 3 });

  console.log('Anthropic Headers:', mockResAnthropic.headers);
  const anthropicValidation = validateSSEStream(mockResAnthropic.output, 'anthropic');
  console.log(`Parsed ${anthropicValidation.eventCount} Anthropic SSE chunks without error.`);
  console.log(`Reconstructed Text: "${anthropicValidation.reconstructedText}"`);

  // Assert metadata preservation in message_delta event
  const messageDeltaEvent = anthropicValidation.parsedEvents.find(e => e.eventType === 'message_delta');
  if (!messageDeltaEvent) {
    throw new Error('Anthropic stream missing message_delta event');
  }
  if (messageDeltaEvent.data.delta?.stop_reason !== 'end_turn') {
    throw new Error(`Anthropic stop_reason mismatch: expected 'end_turn', got ${messageDeltaEvent.data.delta?.stop_reason}`);
  }
  if (messageDeltaEvent.data.delta?.stop_sequence !== '```') {
    throw new Error(`Anthropic stop_sequence mismatch: expected '\`\`\`', got ${messageDeltaEvent.data.delta?.stop_sequence}`);
  }
  if (anthropicValidation.reconstructedText !== anthropicCachedResponse.content[0].text) {
    throw new Error('Anthropic stream text reconstruction mismatch!');
  }
  console.log('✅ TEST 2 PASSED: Anthropic SSE stream accurately preserved stop_reason & stop_sequence.\n');

  // ----------------------------------------------------------------
  // TEST 3: Google Gemini SSE Streaming Schema
  // ----------------------------------------------------------------
  console.log('[TEST 3: Google Gemini SSE Stream Validation]');
  const mockResGemini = new MockResponse();
  await emitCachedResponseAsStream(mockResGemini, geminiCachedResponse, 'google', { delayMs: 0, wordsPerChunk: 3 });

  console.log('Gemini Headers:', mockResGemini.headers);
  const geminiValidation = validateSSEStream(mockResGemini.output, 'google');
  console.log(`Parsed ${geminiValidation.eventCount} Gemini SSE chunks without error.`);
  console.log(`Reconstructed Text: "${geminiValidation.reconstructedText}"`);

  const lastGeminiChunk = geminiValidation.parsedEvents[geminiValidation.parsedEvents.length - 1].data;
  if (lastGeminiChunk.candidates[0].finishReason !== 'STOP') {
    throw new Error(`Gemini finishReason mismatch: expected 'STOP', got ${lastGeminiChunk.candidates[0].finishReason}`);
  }
  if (geminiValidation.reconstructedText !== geminiCachedResponse.candidates[0].content.parts[0].text) {
    throw new Error('Gemini stream text reconstruction mismatch!');
  }
  console.log('✅ TEST 3 PASSED: Gemini SSE stream matches candidates schema with 0 JSON errors.\n');

  // ----------------------------------------------------------------
  // TEST 4: OpenAI Structured Tool Calling Stream Playback
  // ----------------------------------------------------------------
  console.log('[TEST 4: OpenAI Structured Tool Calling SSE Stream Playback]');
  const mockResOpenAITool = new MockResponse();
  await emitCachedResponseAsStream(mockResOpenAITool, openaiToolCallResponse, 'openai', { delayMs: 0, wordsPerChunk: 3 });

  const openAiToolValidation = validateSSEStream(mockResOpenAITool.output, 'openai');
  console.log(`Parsed ${openAiToolValidation.eventCount} OpenAI Tool Call chunks without error.`);

  const toolCallChunks = openAiToolValidation.parsedEvents.filter(e => e.data?.choices?.[0]?.delta?.tool_calls);
  if (toolCallChunks.length === 0) {
    throw new Error('OpenAI Tool Call stream did not emit delta.tool_calls chunks!');
  }
  const toolName = toolCallChunks[0].data.choices[0].delta.tool_calls[0].function.name;
  console.log(`Emitted Tool Function Name: "${toolName}"`);
  if (toolName !== 'lookup_table_schema') {
    throw new Error(`Expected tool name 'lookup_table_schema', got '${toolName}'`);
  }
  const lastToolChunk = openAiToolValidation.parsedEvents[openAiToolValidation.parsedEvents.length - 1].data;
  if (lastToolChunk.choices[0].finish_reason !== 'tool_calls') {
    throw new Error(`Expected finish_reason 'tool_calls', got '${lastToolChunk.choices[0].finish_reason}'`);
  }
  console.log('✅ TEST 4 PASSED: OpenAI structured tool_calls streamed cleanly without corruption.\n');

  // ----------------------------------------------------------------
  // TEST 5: Anthropic Structured Tool Calling Stream Playback
  // ----------------------------------------------------------------
  console.log('[TEST 5: Anthropic Structured Tool Calling SSE Stream Playback]');
  const mockResAnthropicTool = new MockResponse();
  await emitCachedResponseAsStream(mockResAnthropicTool, anthropicToolCallResponse, 'anthropic', { delayMs: 0, wordsPerChunk: 3 });

  const anthropicToolValidation = validateSSEStream(mockResAnthropicTool.output, 'anthropic');
  console.log(`Parsed ${anthropicToolValidation.eventCount} Anthropic Tool Call chunks without error.`);

  const toolBlockStart = anthropicToolValidation.parsedEvents.find(e => e.eventType === 'content_block_start' && e.data?.content_block?.type === 'tool_use');
  if (!toolBlockStart) {
    throw new Error('Anthropic Tool Call stream missing tool_use content_block_start event!');
  }
  console.log(`Emitted Anthropic Tool Use Name: "${toolBlockStart.data.content_block.name}"`);
  if (toolBlockStart.data.content_block.name !== 'execute_sql_query') {
    throw new Error(`Expected tool name 'execute_sql_query', got '${toolBlockStart.data.content_block.name}'`);
  }
  const jsonDeltaChunks = anthropicToolValidation.parsedEvents.filter(e => e.eventType === 'content_block_delta' && e.data?.delta?.type === 'input_json_delta');
  if (jsonDeltaChunks.length === 0) {
    throw new Error('Anthropic Tool Call stream missing input_json_delta chunks!');
  }
  console.log('✅ TEST 5 PASSED: Anthropic tool_use and input_json_delta streamed cleanly.\n');

  // ----------------------------------------------------------------
  // TEST 6: Raw Vendor Native Chunk Stream Playback
  // ----------------------------------------------------------------
  console.log('[TEST 6: Raw Vendor Native Chunk Stream Playback]');
  const mockResRaw = new MockResponse();
  await emitCachedResponseAsStream(mockResRaw, rawChunksResponse, 'openai', { delayMs: 0 });

  if (mockResRaw.output !== rawChunksResponse.rawChunks.join('')) {
    throw new Error('Raw chunk playback output did not match source chunk array exactly!');
  }
  console.log('✅ TEST 6 PASSED: Raw vendor chunks replayed directly with 100% fidelity.\n');

  console.log('================================================================');
  console.log('ALL STREAM EMITTER VALIDATION TESTS PASSED (100%)!');
  console.log('================================================================\n');
}

runStreamEmitterTestSuite()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ STREAM EMITTER TEST FAILED:', err.message);
    process.exit(1);
  });
