/**
 * SaaSCheck OpenAI-Hub Bidirectional Schema Translation Engine
 * 
 * Implements an OpenAI-Centered Hub-and-Spoke Architecture for bidirectional
 * request, response, and real-time chunk-by-chunk SSE stream translation across:
 * - OpenAI-compatible Hub (internal canonical format)
 * - Anthropic Messages API format
 * - Google Gemini REST format
 */

import { Transform } from 'stream';

// ============================================================================
// 1. REQUEST TRANSLATION ENGINE (OpenAI Hub <-> Anthropic & Gemini)
// ============================================================================

/**
 * Normalizes cross-provider reasoning and thinking parameters into a canonical Hub representation.
 * 
 * Supports:
 * - OpenAI: `reasoning_effort` ('low' | 'medium' | 'high' | 'xhigh' | 'max') or `reasoning.effort`
 * - Anthropic: `thinking` { type: 'enabled', budget_tokens: N } or { type: 'adaptive', effort?: '...' } / output_config.effort
 * - Google Gemini: `generationConfig.thinkingConfig` { thinkingBudget: N } (-1 for dynamic, 0 for disabled)
 */
export function extractCanonicalReasoning(body) {
  if (!body || typeof body !== 'object') return null;

  // 1. OpenAI shape: reasoning_effort ('low' | 'medium' | 'high' | 'xhigh' | 'max') or reasoning: { effort: '...' }
  const reasoningObj = (body.reasoning && typeof body.reasoning === 'object') ? body.reasoning : null;
  const reasoningEffort = body.reasoning_effort || body.reasoningEffort || reasoningObj?.effort;
  if (reasoningEffort && typeof reasoningEffort === 'string') {
    const effortLower = reasoningEffort.toLowerCase();
    const model = (body.model || '').toLowerCase();
    const budgetMap = { low: 2048, medium: 4096, high: 16384, xhigh: 32768, max: 65536 };
    const isRestrictedOpenAIModel = /^(?:openai\/)?(?:o1|o3)(?:-|\b)/i.test(model);
    let validEffort = 'medium';

    if (isRestrictedOpenAIModel) {
      // Legacy OpenAI models (o1, o3, etc.) only accept low, medium, high.
      // If client requested xhigh or max on o1/o3, safely clamp to 'high' rather than breaking or degrading to medium.
      if (['xhigh', 'max', 'high'].includes(effortLower)) {
        validEffort = 'high';
      } else if (['low', 'medium'].includes(effortLower)) {
        validEffort = effortLower;
      } else {
        validEffort = 'medium';
      }
    } else {
      // Modern models: GPT-6 Astra, GPT-5.6 Sol, Claude Opus 5.5 support full enum: low, medium, high, xhigh, max
      const validEfforts = ['low', 'medium', 'high', 'xhigh', 'max'];
      validEffort = validEfforts.includes(effortLower) ? effortLower : 'medium';
    }

    return {
      effort: validEffort,
      budgetTokens: budgetMap[validEffort] || 4096,
      isDynamic: false,
      sourceProvider: 'openai'
    };
  }

  // 2. Anthropic shape:
  // - thinking: { type: 'adaptive', effort?: '...' } (Opus 5.5 / Claude 5.5 series adaptive reasoning)
  // - thinking: { type: 'enabled', budget_tokens: N }
  const thinking = body.thinking;
  if (thinking && typeof thinking === 'object') {
    if (thinking.type === 'adaptive') {
      const rawEffort = thinking.effort || body.output_config?.effort;
      const validEfforts = ['low', 'medium', 'high', 'xhigh', 'max'];
      const effort = (typeof rawEffort === 'string' && validEfforts.includes(rawEffort.toLowerCase()))
        ? rawEffort.toLowerCase()
        : 'high';
      const budgetMap = { low: 2048, medium: 4096, high: 16384, xhigh: 32768, max: 65536 };
      return {
        effort,
        budgetTokens: budgetMap[effort] || 16384,
        isDynamic: true,
        adaptive: true,
        sourceProvider: 'anthropic'
      };
    } else if (thinking.type === 'enabled' || thinking.budget_tokens > 0 || thinking === true) {
      const rawBudget = Number(thinking.budget_tokens);
      const budgetTokens = Number.isFinite(rawBudget) && rawBudget >= 1024 ? rawBudget : 4096;

      let effort = 'medium';
      if (budgetTokens <= 2048) {
        effort = 'low';
      } else if (budgetTokens >= 32768) {
        effort = 'xhigh';
      } else if (budgetTokens >= 16384) {
        effort = 'high';
      }

      return {
        effort,
        budgetTokens,
        isDynamic: false,
        sourceProvider: 'anthropic'
      };
    }
  } else if (thinking === true) {
    return {
      effort: 'medium',
      budgetTokens: 4096,
      isDynamic: false,
      sourceProvider: 'anthropic'
    };
  }

  // 3. Gemini shape: generationConfig.thinkingConfig { thinkingBudget: N } (-1 = dynamic, 0 = disabled)
  const geminiThinking = body.generationConfig?.thinkingConfig || body.thinkingConfig || body.thinking_config;
  if (geminiThinking && typeof geminiThinking === 'object') {
    const budget = Number(geminiThinking.thinkingBudget !== undefined ? geminiThinking.thinkingBudget : geminiThinking.thinking_budget);

    // Explicit 0 means thinking disabled
    if (budget === 0) {
      return null;
    }

    // Dynamic thinking mode (thinkingBudget: -1):
    // Gemini's dynamic mode lets the model decide reasoning tokens dynamically.
    // When translating to providers without a dynamic mode (OpenAI/Anthropic),
    // we map to the "high" tier (16,384 tokens) as the safer default (more reasoning
    // budget, not less) rather than truncating thinking intent to "medium".
    if (budget === -1) {
      return {
        effort: 'high',
        budgetTokens: 16384,
        isDynamic: true,
        sourceProvider: 'google'
      };
    }

    if (Number.isFinite(budget) && budget > 0) {
      const validBudget = Math.max(1024, budget);
      // APPROXIMATION — not from official provider docs. OpenAI's
      // reasoning_effort has no published token-budget equivalent; these
      // values are a working estimate and should be revisited once we have
      // real production data on output quality per bucket. See
      // [project notes / ticket ref] for tracking.
      let effort = 'medium';
      if (validBudget <= 2048) {
        effort = 'low';
      } else if (validBudget >= 16384) {
        effort = 'high';
      }

      return {
        effort,
        budgetTokens: validBudget,
        isDynamic: false,
        sourceProvider: 'google'
      };
    }
  }

  return null;
}

/**
 * Converts Anthropic Messages API request body into OpenAI Hub request body.
 */
export function anthropicRequestToHub(anthropicBody) {
  if (!anthropicBody || typeof anthropicBody !== 'object') return anthropicBody;

  const messages = [];

  // Extract top-level system parameter into Hub system message
  if (anthropicBody.system) {
    let systemContent = '';
    if (typeof anthropicBody.system === 'string') {
      systemContent = anthropicBody.system;
    } else if (Array.isArray(anthropicBody.system)) {
      systemContent = anthropicBody.system
        .map(block => (block.type === 'text' ? block.text : ''))
        .filter(Boolean)
        .join('\n\n');
    }
    if (systemContent) {
      messages.push({ role: 'system', content: systemContent });
    }
  }

  // Convert Anthropic messages array
  if (Array.isArray(anthropicBody.messages)) {
    for (const msg of anthropicBody.messages) {
      const role = msg.role === 'assistant' ? 'assistant' : 'user';

      if (typeof msg.content === 'string') {
        messages.push({ role, content: msg.content });
      } else if (Array.isArray(msg.content)) {
        let textParts = [];
        const toolCalls = [];

        for (const block of msg.content) {
          if (block.type === 'text') {
            textParts.push(block.text || '');
          } else if (block.type === 'tool_use') {
            toolCalls.push({
              id: block.id,
              type: 'function',
              function: {
                name: block.name,
                arguments: typeof block.input === 'string' ? block.input : JSON.stringify(block.input || {})
              }
            });
          } else if (block.type === 'tool_result') {
            // Anthropic tool_result block in user turn converts to OpenAI role: 'tool'
            let resultText = '';
            if (typeof block.content === 'string') {
              resultText = block.content;
            } else if (Array.isArray(block.content)) {
              resultText = block.content.map(b => (b.type === 'text' ? b.text : '')).join('\n');
            }
            messages.push({
              role: 'tool',
              tool_call_id: block.tool_use_id,
              content: resultText
            });
          }
        }

        if (textParts.length > 0 || toolCalls.length > 0) {
          const hubMsg = { role };
          if (textParts.length > 0) hubMsg.content = textParts.join('\n');
          if (toolCalls.length > 0) hubMsg.tool_calls = toolCalls;
          messages.push(hubMsg);
        }
      }
    }
  }

  // Convert tools array
  let tools = undefined;
  if (Array.isArray(anthropicBody.tools)) {
    tools = anthropicBody.tools.map(tool => ({
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description || '',
        parameters: tool.input_schema || { type: 'object', properties: {} }
      }
    }));
  }

  const reasoning = extractCanonicalReasoning(anthropicBody);

  return {
    model: anthropicBody.model,
    messages,
    ...(tools ? { tools } : {}),
    ...(anthropicBody.max_tokens ? { max_tokens: anthropicBody.max_tokens } : {}),
    ...(anthropicBody.temperature !== undefined ? { temperature: anthropicBody.temperature } : {}),
    ...(anthropicBody.top_p !== undefined ? { top_p: anthropicBody.top_p } : {}),
    ...(anthropicBody.stop_sequences ? { stop: anthropicBody.stop_sequences } : {}),
    ...(anthropicBody.stream !== undefined ? { stream: anthropicBody.stream } : {}),
    ...(reasoning ? {
      reasoning_effort: reasoning.effort,
      _canonical_reasoning: reasoning
    } : {})
  };
}

/**
 * Converts OpenAI Hub request body into Anthropic Messages API request body.
 */
export function hubRequestToAnthropic(hubBody) {
  if (!hubBody || typeof hubBody !== 'object') return hubBody;

  let systemPrompt = undefined;
  const anthropicMessages = [];

  const rawMessages = hubBody.messages || [];

  for (const msg of rawMessages) {
    if (msg.role === 'system') {
      const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      if (systemPrompt) {
        systemPrompt += '\n\n' + text;
      } else {
        systemPrompt = text;
      }
    } else if (msg.role === 'user') {
      const text = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      anthropicMessages.push({ role: 'user', content: text });
    } else if (msg.role === 'assistant') {
      const contentBlocks = [];
      if (msg.content) {
        contentBlocks.push({ type: 'text', text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) });
      }
      if (Array.isArray(msg.tool_calls)) {
        for (const tc of msg.tool_calls) {
          let inputObj = {};
          try {
            inputObj = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
          } catch (e) {
            inputObj = { raw: tc.function.arguments };
          }
          contentBlocks.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input: inputObj
          });
        }
      }
      anthropicMessages.push({
        role: 'assistant',
        content: contentBlocks.length === 1 && contentBlocks[0].type === 'text' ? contentBlocks[0].text : contentBlocks
      });
    } else if (msg.role === 'tool') {
      // Hub role:'tool' maps to Anthropic user turn containing tool_result content block
      const resultText = typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      anthropicMessages.push({
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.tool_call_id,
            content: resultText
          }
        ]
      });
    }
  }

  // Convert tools array
  let tools = undefined;
  if (Array.isArray(hubBody.tools)) {
    tools = hubBody.tools.map(t => {
      const fn = t.function || t;
      return {
        name: fn.name,
        description: fn.description || '',
        input_schema: fn.parameters || { type: 'object', properties: {} }
      };
    });
  }

  const reasoning = extractCanonicalReasoning(hubBody) || hubBody._canonical_reasoning;
  let maxTokens = hubBody.max_tokens || hubBody.max_completion_tokens || 4096;
  let thinkingConfig = undefined;
  let temperature = hubBody.temperature;

  if (reasoning) {
    if (reasoning.adaptive || (hubBody.model && hubBody.model.includes('opus-5-5'))) {
      thinkingConfig = {
        type: 'adaptive',
        ...(reasoning.effort ? { effort: reasoning.effort } : {})
      };
    } else {
      const budgetTokens = Math.max(1024, reasoning.budgetTokens || 4096);
      thinkingConfig = {
        type: 'enabled',
        budget_tokens: budgetTokens
      };
      // Anthropic requires max_tokens > budget_tokens
      if (maxTokens <= budgetTokens) {
        maxTokens = budgetTokens + 2048;
      }
    }
    // Anthropic API requirement: temperature must be 1.0 when thinking is enabled
    temperature = 1.0;
  }

  return {
    model: hubBody.model,
    messages: anthropicMessages,
    max_tokens: maxTokens,
    ...(systemPrompt ? { system: systemPrompt } : {}),
    ...(tools ? { tools } : {}),
    ...(temperature !== undefined ? { temperature } : {}),
    ...(hubBody.top_p !== undefined ? { top_p: hubBody.top_p } : {}),
    ...(hubBody.stop ? { stop_sequences: Array.isArray(hubBody.stop) ? hubBody.stop : [hubBody.stop] } : {}),
    ...(hubBody.stream !== undefined ? { stream: hubBody.stream } : {}),
    ...(thinkingConfig ? { thinking: thinkingConfig } : {}),
    ...(hubBody.speed !== undefined ? { speed: hubBody.speed } : {})
  };
}

/**
 * Converts Gemini generateContent request body into OpenAI Hub request body.
 */
export function geminiRequestToHub(geminiBody) {
  if (!geminiBody || typeof geminiBody !== 'object') return geminiBody;

  const messages = [];

  // System instruction
  if (geminiBody.systemInstruction && geminiBody.systemInstruction.parts) {
    const sysText = geminiBody.systemInstruction.parts.map(p => p.text || '').join('\n');
    if (sysText) {
      messages.push({ role: 'system', content: sysText });
    }
  }

  if (Array.isArray(geminiBody.contents)) {
    for (const item of geminiBody.contents) {
      const role = item.role === 'model' ? 'assistant' : 'user';
      let text = '';
      const toolCalls = [];

      if (Array.isArray(item.parts)) {
        for (const part of item.parts) {
          if (part.text) {
            text += (text ? '\n' : '') + part.text;
          } else if (part.functionCall) {
            toolCalls.push({
              id: part.functionCall.id || `call_${Math.random().toString(36).substring(2, 9)}`,
              type: 'function',
              function: {
                name: part.functionCall.name,
                arguments: typeof part.functionCall.args === 'string' ? part.functionCall.args : JSON.stringify(part.functionCall.args || {})
              }
            });
          } else if (part.functionResponse) {
            messages.push({
              role: 'tool',
              tool_call_id: part.functionResponse.id || `call_${part.functionResponse.name}`,
              content: typeof part.functionResponse.response === 'string' ? part.functionResponse.response : JSON.stringify(part.functionResponse.response || {})
            });
          }
        }
      }

      if (text || toolCalls.length > 0) {
        const msg = { role };
        if (text) msg.content = text;
        if (toolCalls.length > 0) msg.tool_calls = toolCalls;
        messages.push(msg);
      }
    }
  }

  const reasoning = extractCanonicalReasoning(geminiBody);

  return {
    model: geminiBody.model,
    messages,
    ...(geminiBody.generationConfig?.temperature !== undefined ? { temperature: geminiBody.generationConfig.temperature } : {}),
    ...(geminiBody.generationConfig?.topP !== undefined ? { top_p: geminiBody.generationConfig.topP } : {}),
    ...(geminiBody.generationConfig?.maxOutputTokens !== undefined ? { max_tokens: geminiBody.generationConfig.maxOutputTokens } : {}),
    ...(reasoning ? {
      reasoning_effort: reasoning.effort,
      _canonical_reasoning: reasoning
    } : {})
  };
}

/**
 * Converts OpenAI Hub request body into Gemini generateContent request body.
 * Implements exact consecutive same-role message merging (LiteLLM pattern).
 */
export function hubRequestToGemini(hubBody) {
  if (!hubBody || typeof hubBody !== 'object') return hubBody;

  const rawMessages = hubBody.messages || [];
  let systemInstruction = undefined;
  const userMessageTypes = new Set(['user', 'system']);

  const contents = [];
  let msgIdx = 0;

  while (msgIdx < rawMessages.length) {
    const currentRole = rawMessages[msgIdx].role;

    if (currentRole === 'system') {
      const sysText = typeof rawMessages[msgIdx].content === 'string' ? rawMessages[msgIdx].content : JSON.stringify(rawMessages[msgIdx].content);
      if (!systemInstruction) {
        systemInstruction = { parts: [{ text: sysText }] };
      } else {
        systemInstruction.parts[0].text += '\n\n' + sysText;
      }
      msgIdx++;
      continue;
    }

    if (currentRole === 'user') {
      const userParts = [];
      while (msgIdx < rawMessages.length && userMessageTypes.has(rawMessages[msgIdx].role)) {
        const msg = rawMessages[msgIdx];
        if (msg.role === 'system') {
          msgIdx++;
          continue;
        }
        if (msg.content) {
          userParts.push({ text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) });
        }
        msgIdx++;
      }
      if (userParts.length > 0) {
        contents.push({ role: 'user', parts: userParts });
      }
      continue;
    }

    if (currentRole === 'assistant') {
      const modelParts = [];
      while (msgIdx < rawMessages.length && rawMessages[msgIdx].role === 'assistant') {
        const msg = rawMessages[msgIdx];
        if (msg.content) {
          modelParts.push({ text: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content) });
        }
        if (Array.isArray(msg.tool_calls)) {
          for (const tc of msg.tool_calls) {
            let args = {};
            try {
              args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
            } catch (e) {
              args = { raw: tc.function.arguments };
            }
            modelParts.push({
              functionCall: {
                name: tc.function.name,
                args
              }
            });
          }
        }
        msgIdx++;
      }
      if (modelParts.length > 0) {
        contents.push({ role: 'model', parts: modelParts });
      }
      continue;
    }

    if (currentRole === 'tool') {
      const toolParts = [];
      while (msgIdx < rawMessages.length && rawMessages[msgIdx].role === 'tool') {
        const msg = rawMessages[msgIdx];
        let respObj = {};
        try {
          respObj = typeof msg.content === 'string' ? JSON.parse(msg.content) : msg.content;
        } catch (e) {
          respObj = { result: msg.content };
        }
        toolParts.push({
          functionResponse: {
            name: msg.tool_call_id ? msg.tool_call_id.replace(/^call_/, '') : 'tool',
            response: respObj
          }
        });
        msgIdx++;
      }
      if (toolParts.length > 0) {
        contents.push({ role: 'user', parts: toolParts });
      }
      continue;
    }

    msgIdx++;
  }

  // Gemini requires generationConfig object
  const generationConfig = {};
  if (hubBody.temperature !== undefined) generationConfig.temperature = hubBody.temperature;
  if (hubBody.top_p !== undefined) generationConfig.topP = hubBody.top_p;
  if (hubBody.max_tokens || hubBody.max_completion_tokens) generationConfig.maxOutputTokens = hubBody.max_tokens || hubBody.max_completion_tokens;

  const reasoning = extractCanonicalReasoning(hubBody) || hubBody._canonical_reasoning;
  if (reasoning) {
    if (reasoning.isDynamic) {
      generationConfig.thinkingConfig = { thinkingBudget: -1 };
    } else {
      generationConfig.thinkingConfig = { thinkingBudget: reasoning.budgetTokens || 4096 };
    }
  }

  // Convert tools array
  let tools = undefined;
  if (Array.isArray(hubBody.tools)) {
    const functionDeclarations = hubBody.tools.map(t => {
      const fn = t.function || t;
      return {
        name: fn.name,
        description: fn.description || '',
        parameters: fn.parameters || { type: 'object', properties: {} }
      };
    });
    tools = [{ functionDeclarations }];
  }

  return {
    contents,
    ...(systemInstruction ? { systemInstruction } : {}),
    ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
    ...(tools ? { tools } : {})
  };
}

// ============================================================================
// 2. NON-STREAMING RESPONSE TRANSLATION ENGINE
// ============================================================================

/**
 * Converts Anthropic non-streaming response object into OpenAI Hub response format.
 */
export function anthropicResponseToHub(anthropicResp, requestedModel = 'anthropic-model') {
  if (!anthropicResp || typeof anthropicResp !== 'object') return anthropicResp;

  let textContent = '';
  const toolCalls = [];

  if (Array.isArray(anthropicResp.content)) {
    for (const block of anthropicResp.content) {
      if (block.type === 'text') {
        textContent += block.text || '';
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          type: 'function',
          function: {
            name: block.name,
            arguments: JSON.stringify(block.input || {})
          }
        });
      }
    }
  }

  const mapFinishReason = (reason) => {
    if (reason === 'end_turn') return 'stop';
    if (reason === 'max_tokens') return 'length';
    if (reason === 'tool_use') return 'tool_calls';
    return 'stop';
  };

  const message = {
    role: 'assistant',
    content: textContent || null
  };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;

  return {
    id: anthropicResp.id || `chatcmpl-${Math.random().toString(36).substring(2, 10)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: requestedModel,
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapFinishReason(anthropicResp.stop_reason)
      }
    ],
    usage: {
      prompt_tokens: anthropicResp.usage?.input_tokens || 0,
      completion_tokens: anthropicResp.usage?.output_tokens || 0,
      total_tokens: (anthropicResp.usage?.input_tokens || 0) + (anthropicResp.usage?.output_tokens || 0),
      cache_read_input_tokens: anthropicResp.usage?.cache_read_input_tokens || 0,
      cache_creation_input_tokens: anthropicResp.usage?.cache_creation_input_tokens || 0,
      cache_creation: anthropicResp.usage?.cache_creation || {
        ephemeral_5m_input_tokens: anthropicResp.usage?.cache_creation_input_tokens || 0,
        ephemeral_1h_input_tokens: 0
      },
      prompt_tokens_details: { cached_tokens: anthropicResp.usage?.cache_read_input_tokens || 0 },
      ...(anthropicResp.usage?.speed ? { speed: anthropicResp.usage.speed } : {})
    }
  };
}

/**
 * Converts OpenAI Hub non-streaming response object into Anthropic format.
 */
export function hubResponseToAnthropic(hubResp, requestedModel = 'openai-model') {
  if (!hubResp || typeof hubResp !== 'object') return hubResp;

  const choice = hubResp.choices?.[0] || {};
  const msg = choice.message || {};
  const contentBlocks = [];

  if (msg.content) {
    contentBlocks.push({ type: 'text', text: msg.content });
  }

  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      let inputObj = {};
      try {
        inputObj = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
      } catch (e) {
        inputObj = { raw: tc.function.arguments };
      }
      contentBlocks.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.function.name,
        input: inputObj
      });
    }
  }

  const mapStopReason = (reason) => {
    if (reason === 'stop') return 'end_turn';
    if (reason === 'length') return 'max_tokens';
    if (reason === 'tool_calls') return 'tool_use';
    return 'end_turn';
  };

  return {
    id: hubResp.id || `msg_${Math.random().toString(36).substring(2, 10)}`,
    type: 'message',
    role: 'assistant',
    model: requestedModel,
    content: contentBlocks,
    stop_reason: mapStopReason(choice.finish_reason),
    stop_sequence: null,
    usage: {
      input_tokens: hubResp.usage?.prompt_tokens || 0,
      output_tokens: hubResp.usage?.completion_tokens || 0,
      cache_read_input_tokens: hubResp.usage?.prompt_tokens_details?.cached_tokens || hubResp.usage?.cache_read_input_tokens || 0,
      cache_creation_input_tokens: hubResp.usage?.cache_creation_input_tokens || 0
    }
  };
}

/**
 * Converts Gemini generateContent response object into OpenAI Hub response format.
 */
export function geminiResponseToHub(geminiResp, requestedModel = 'gemini-model') {
  if (!geminiResp || typeof geminiResp !== 'object') return geminiResp;

  const candidate = geminiResp.candidates?.[0] || {};
  let textContent = '';
  const toolCalls = [];

  if (candidate.content && Array.isArray(candidate.content.parts)) {
    for (const part of candidate.content.parts) {
      if (part.text) {
        textContent += part.text;
      } else if (part.functionCall) {
        toolCalls.push({
          id: part.functionCall.id || `call_${Math.random().toString(36).substring(2, 9)}`,
          type: 'function',
          function: {
            name: part.functionCall.name,
            arguments: typeof part.functionCall.args === 'string' ? part.functionCall.args : JSON.stringify(part.functionCall.args || {})
          }
        });
      }
    }
  }

  const mapFinishReason = (reason) => {
    if (reason === 'STOP') return 'stop';
    if (reason === 'MAX_TOKENS') return 'length';
    if (reason === 'SAFETY') return 'content_filter';
    return 'stop';
  };

  const message = {
    role: 'assistant',
    content: textContent || null
  };
  if (toolCalls.length > 0) message.tool_calls = toolCalls;

  return {
    id: geminiResp.responseId || `chatcmpl-${Math.random().toString(36).substring(2, 10)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: requestedModel,
    choices: [
      {
        index: 0,
        message,
        finish_reason: mapFinishReason(candidate.finishReason)
      }
    ],
    usage: {
      prompt_tokens: geminiResp.usageMetadata?.promptTokenCount || 0,
      completion_tokens: geminiResp.usageMetadata?.candidatesTokenCount || 0,
      total_tokens: geminiResp.usageMetadata?.totalTokenCount || 0,
      cachedContentTokenCount: geminiResp.usageMetadata?.cachedContentTokenCount || 0,
      prompt_tokens_details: { cached_tokens: geminiResp.usageMetadata?.cachedContentTokenCount || 0 }
    }
  };
}

/**
 * Converts OpenAI Hub non-streaming response object into Gemini generateContent response format.
 */
export function hubResponseToGemini(hubResp, requestedModel = 'openai-model') {
  if (!hubResp || typeof hubResp !== 'object') return hubResp;

  const choice = hubResp.choices?.[0] || {};
  const msg = choice.message || {};
  const parts = [];

  if (msg.content) {
    parts.push({ text: msg.content });
  }

  if (Array.isArray(msg.tool_calls)) {
    for (const tc of msg.tool_calls) {
      let args = {};
      try {
        args = typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
      } catch (e) {
        args = { raw: tc.function.arguments };
      }
      parts.push({
        functionCall: {
          name: tc.function.name,
          args
        }
      });
    }
  }

  const mapFinishReason = (reason) => {
    if (reason === 'stop') return 'STOP';
    if (reason === 'length') return 'MAX_TOKENS';
    if (reason === 'content_filter') return 'SAFETY';
    return 'STOP';
  };

  return {
    responseId: hubResp.id || `resp-${Math.random().toString(36).substring(2, 10)}`,
    candidates: [
      {
        content: {
          role: 'model',
          parts
        },
        finishReason: mapFinishReason(choice.finish_reason),
        index: 0
      }
    ],
    usageMetadata: {
      promptTokenCount: hubResp.usage?.prompt_tokens || 0,
      candidatesTokenCount: hubResp.usage?.completion_tokens || 0,
      totalTokenCount: hubResp.usage?.total_tokens || 0
    }
  };
}

// ============================================================================
// 3. REAL-TIME CHUNK-BY-CHUNK SSE STREAM TRANSLATORS (No Full Buffering)
// ============================================================================

/**
 * Real-time Transform Stream converting Anthropic SSE events into OpenAI Hub SSE chunks.
 * Processes line-by-line incrementally as bytes arrive on the socket.
 */
export class AnthropicToHubSseTransform extends Transform {
  constructor(options = {}) {
    super({ ...options, decodeStrings: false });
    this.buffer = '';
    this.id = `chatcmpl-${Math.random().toString(36).substring(2, 10)}`;
    this.firstChunk = null;
    this.firstChunkResolver = null;
    this.cacheCreation = null;
    this.firstChunkPromise = new Promise(resolve => {
      this.firstChunkResolver = resolve;
    });
  }

  getFirstChunk() {
    return this.firstChunkPromise;
  }

  _transform(chunk, encoding, callback) {
    this.buffer += chunk.toString('utf-8');
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop(); // Keep uncompleted line fragment

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const dataStr = line.slice(6).trim();
        if (dataStr === '[DONE]') continue;

        try {
          const event = JSON.parse(dataStr);
          this._processEvent(event);
        } catch (err) {
          // Ignore invalid JSON chunks
        }
      }
    }
    callback();
  }

  _flush(callback) {
    if (this.buffer.trim().startsWith('data: ')) {
      const dataStr = this.buffer.trim().slice(6).trim();
      if (dataStr !== '[DONE]') {
        try {
          const event = JSON.parse(dataStr);
          this._processEvent(event);
        } catch (e) {}
      }
    }
    if (this.firstChunkResolver && !this.firstChunk) {
      this.firstChunkResolver(null);
    }
    this.push('data: [DONE]\n\n');
    callback();
  }

  _processEvent(event) {
    let hubChunk = null;

    if (event.type === 'message_start') {
      this.id = event.message?.id || this.id;
      if (event.message?.usage?.input_tokens) {
        this.promptTokens = event.message.usage.input_tokens;
      }
      if (event.message?.usage?.cache_read_input_tokens) {
        this.cacheReadTokens = event.message.usage.cache_read_input_tokens;
      }
      if (event.message?.usage?.cache_creation_input_tokens) {
        this.cacheCreationTokens = event.message.usage.cache_creation_input_tokens;
      }
      if (event.message?.usage?.cache_creation) {
        this.cacheCreation = event.message.usage.cache_creation;
      }
      if (event.message?.usage?.speed) {
        this.speed = event.message.usage.speed;
      }
      hubChunk = {
        id: this.id,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: '' },
            finish_reason: null
          }
        ]
      };
    } else if (event.type === 'content_block_delta') {
      if (event.delta?.type === 'text_delta') {
        this.fullText = (this.fullText || '') + (event.delta.text || '');
        hubChunk = {
          id: this.id,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          choices: [
            {
              index: 0,
              delta: { content: event.delta.text },
              finish_reason: null
            }
          ]
        };
      } else if (event.delta?.type === 'input_json_delta') {
        hubChunk = {
          id: this.id,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: { arguments: event.delta.partial_json }
                  }
                ]
              },
              finish_reason: null
            }
          ]
        };
      }
    } else if (event.type === 'message_delta') {
      if (event.usage?.output_tokens) {
        this.completionTokens = event.usage.output_tokens;
      }
      if (event.usage?.speed) {
        this.speed = event.usage.speed;
      }
      const mapFinishReason = (reason) => {
        if (reason === 'end_turn') return 'stop';
        if (reason === 'max_tokens') return 'length';
        if (reason === 'tool_use') return 'tool_calls';
        return 'stop';
      };
      hubChunk = {
        id: this.id,
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        choices: [
          {
            index: 0,
            delta: {},
            finish_reason: mapFinishReason(event.delta?.stop_reason)
          }
        ]
      };
    }

    if (hubChunk) {
      if (!this.firstChunk) {
        this.firstChunk = hubChunk;
        if (this.firstChunkResolver) this.firstChunkResolver(hubChunk);
      }
      this.push(`data: ${JSON.stringify(hubChunk)}\n\n`);
    }
  }

  getFullText() {
    return this.fullText || '';
  }

  getAggregatedUsage() {
    return {
      prompt_tokens: this.promptTokens || 0,
      completion_tokens: this.completionTokens || 0,
      total_tokens: (this.promptTokens || 0) + (this.completionTokens || 0),
      cache_read_input_tokens: this.cacheReadTokens || 0,
      cache_creation_input_tokens: this.cacheCreationTokens || 0,
      cache_creation: this.cacheCreation || {
        ephemeral_5m_input_tokens: this.cacheCreationTokens || 0,
        ephemeral_1h_input_tokens: 0
      },
      prompt_tokens_details: { cached_tokens: this.cacheReadTokens || 0 },
      ...(this.speed ? { speed: this.speed } : {})
    };
  }
}

/**
 * Real-time Transform Stream converting Gemini streaming chunks into OpenAI Hub SSE chunks.
 */
export class GeminiToHubSseTransform extends Transform {
  constructor(options = {}) {
    super({ ...options, decodeStrings: false });
    this.buffer = '';
    this.id = `chatcmpl-${Math.random().toString(36).substring(2, 10)}`;
    this.promptTokens = 0;
    this.completionTokens = 0;
    this.firstChunk = null;
    this.firstChunkResolver = null;
    this.firstChunkPromise = new Promise(resolve => {
      this.firstChunkResolver = resolve;
    });
  }

  getFirstChunk() {
    return this.firstChunkPromise;
  }

  getAggregatedUsage() {
    const pTokens = this.promptTokens || 15;
    const cTokens = this.completionTokens || Math.max(1, Math.ceil((this.fullText || '').length / 4));
    return {
      prompt_tokens: pTokens,
      completion_tokens: cTokens,
      total_tokens: pTokens + cTokens
    };
  }

  _transform(chunk, encoding, callback) {
    this.buffer += chunk.toString('utf-8');
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop();

    for (const line of lines) {
      let clean = line.trim();
      if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
      if (clean.startsWith('[') || clean.startsWith(',')) clean = clean.slice(1).trim();
      if (clean.endsWith(']')) clean = clean.slice(0, -1).trim();
      if (!clean || clean === '[DONE]') continue;

      try {
        const geminiChunk = JSON.parse(clean);
        this._processChunk(geminiChunk);
      } catch (e) {}
    }
    callback();
  }

  _flush(callback) {
    let clean = this.buffer.trim();
    if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
    if (clean && clean !== '[DONE]') {
      try {
        const geminiChunk = JSON.parse(clean);
        this._processChunk(geminiChunk);
      } catch (e) {}
    }
    if (this.firstChunkResolver && !this.firstChunk) {
      this.firstChunkResolver(null);
    }
    this.push('data: [DONE]\n\n');
    callback();
  }

  _processChunk(geminiChunk) {
    if (geminiChunk.usageMetadata) {
      if (geminiChunk.usageMetadata.promptTokenCount) {
        this.promptTokens = geminiChunk.usageMetadata.promptTokenCount;
      }
      if (geminiChunk.usageMetadata.candidatesTokenCount) {
        this.completionTokens = geminiChunk.usageMetadata.candidatesTokenCount;
      }
      if (geminiChunk.usageMetadata.cachedContentTokenCount) {
        this.cachedContentTokenCount = geminiChunk.usageMetadata.cachedContentTokenCount;
      }
    }

    const candidate = geminiChunk.candidates?.[0] || {};
    const parts = candidate.content?.parts || [];

    for (const part of parts) {
      let hubChunk = null;
      if (part.text !== undefined) {
        this.fullText = (this.fullText || '') + part.text;
        hubChunk = {
          id: this.id,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          choices: [
            {
              index: 0,
              delta: { content: part.text },
              finish_reason: candidate.finishReason ? (candidate.finishReason === 'STOP' ? 'stop' : 'length') : null
            }
          ]
        };
      } else if (part.functionCall) {
        hubChunk = {
          id: this.id,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    function: {
                      name: part.functionCall.name,
                      arguments: JSON.stringify(part.functionCall.args || {})
                    }
                  }
                ]
              },
              finish_reason: candidate.finishReason ? 'tool_calls' : null
            }
          ]
        };
      }

      if (hubChunk) {
        if (!this.firstChunk) {
          this.firstChunk = hubChunk;
          if (this.firstChunkResolver) this.firstChunkResolver(hubChunk);
        }
        this.push(`data: ${JSON.stringify(hubChunk)}\n\n`);
      }
    }
  }

  getFullText() {
    return this.fullText || '';
  }

  getAggregatedUsage() {
    const promptTokens = this.promptTokens || Math.max(1, Math.ceil((this.fullText || '').length / 4));
    const completionTokens = this.completionTokens || Math.max(1, Math.ceil((this.fullText || '').length / 4));
    return {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
      cachedContentTokenCount: this.cachedContentTokenCount || 0,
      prompt_tokens_details: { cached_tokens: this.cachedContentTokenCount || 0 }
    };
  }
}

/**
 * Real-time Transform Stream converting OpenAI Hub SSE chunks into Anthropic SSE events.
 */
export class HubToAnthropicSseTransform extends Transform {
  constructor(options = {}) {
    super({ ...options, decodeStrings: false });
    this.buffer = '';
    this.id = `msg_${Math.random().toString(36).substring(2, 10)}`;
    this.hasSentStart = false;
    this.promptTokens = 0;
    this.completionTokens = 0;
    this.firstChunk = null;
    this.firstChunkResolver = null;
    this.firstChunkPromise = new Promise(resolve => {
      this.firstChunkResolver = resolve;
    });
  }

  getFirstChunk() {
    return this.firstChunkPromise;
  }

  getAggregatedUsage() {
    return {
      input_tokens: this.promptTokens || 0,
      output_tokens: this.completionTokens || 0
    };
  }

  _transform(chunk, encoding, callback) {
    this.buffer += chunk.toString('utf-8');
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop();

    for (const line of lines) {
      let clean = line.trim();
      if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
      if (!clean || clean === '[DONE]') continue;

      try {
        const hubChunk = JSON.parse(clean);
        this._processChunk(hubChunk);
      } catch (e) {}
    }
    callback();
  }

  _flush(callback) {
    let clean = this.buffer.trim();
    if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
    if (clean && clean !== '[DONE]') {
      try {
        const hubChunk = JSON.parse(clean);
        this._processChunk(hubChunk);
      } catch (e) {}
    }

    const stopEvent = {
      type: 'message_delta',
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: this.completionTokens }
    };
    this.push(`event: message_delta\ndata: ${JSON.stringify(stopEvent)}\n\n`);
    this.push(`event: message_stop\ndata: {"type":"message_stop"}\n\n`);
    callback();
  }

  _processChunk(hubChunk) {
    if (hubChunk.usage) {
      if (hubChunk.usage.prompt_tokens) this.promptTokens = hubChunk.usage.prompt_tokens;
      if (hubChunk.usage.completion_tokens) this.completionTokens = hubChunk.usage.completion_tokens;
    }

    if (!this.hasSentStart) {
      this.hasSentStart = true;
      this.id = hubChunk.id || this.id;
      const startEvent = {
        type: 'message_start',
        message: {
          id: this.id,
          type: 'message',
          role: 'assistant',
          content: [],
          model: hubChunk.model || 'openai-model',
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: this.promptTokens, output_tokens: 0 }
        }
      };
      const blockStartEvent = {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' }
      };

      if (!this.firstChunk) {
        this.firstChunk = startEvent;
        if (this.firstChunkResolver) this.firstChunkResolver(startEvent);
      }

      this.push(`event: message_start\ndata: ${JSON.stringify(startEvent)}\n\n`);
      this.push(`event: content_block_start\ndata: ${JSON.stringify(blockStartEvent)}\n\n`);
    }

    const choice = hubChunk.choices?.[0];
    if (choice?.delta?.content) {
      const deltaText = choice.delta.content;
      this.completionTokens += Math.max(1, Math.ceil(deltaText.length / 4));
      const deltaEvent = {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: deltaText }
      };
      this.push(`event: content_block_delta\ndata: ${JSON.stringify(deltaEvent)}\n\n`);
    }
  }
}

/**
 * Real-time Transform Stream converting OpenAI Hub SSE chunks into Gemini streaming chunks.
 */
export class HubToGeminiSseTransform extends Transform {
  constructor(options = {}) {
    super({ ...options, decodeStrings: false });
    this.buffer = '';
    this.id = `resp-${Math.random().toString(36).substring(2, 10)}`;
    this.promptTokens = 0;
    this.completionTokens = 0;
    this.firstChunk = null;
    this.firstChunkResolver = null;
    this.firstChunkPromise = new Promise(resolve => {
      this.firstChunkResolver = resolve;
    });
  }

  getFirstChunk() {
    return this.firstChunkPromise;
  }

  getAggregatedUsage() {
    return {
      prompt_tokens: this.promptTokens || 0,
      completion_tokens: this.completionTokens || 0,
      total_tokens: (this.promptTokens || 0) + (this.completionTokens || 0)
    };
  }

  _transform(chunk, encoding, callback) {
    this.buffer += chunk.toString('utf-8');
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop();

    for (const line of lines) {
      let clean = line.trim();
      if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
      if (!clean || clean === '[DONE]') continue;

      try {
        const hubChunk = JSON.parse(clean);
        this._processChunk(hubChunk);
      } catch (e) {}
    }
    callback();
  }

  _flush(callback) {
    let clean = this.buffer.trim();
    if (clean.startsWith('data: ')) clean = clean.slice(6).trim();
    if (clean && clean !== '[DONE]') {
      try {
        const hubChunk = JSON.parse(clean);
        this._processChunk(hubChunk);
      } catch (e) {}
    }
    this.push('data: [DONE]\n\n');
    callback();
  }

  _processChunk(hubChunk) {
    if (hubChunk.usage) {
      if (hubChunk.usage.prompt_tokens) this.promptTokens = hubChunk.usage.prompt_tokens;
      if (hubChunk.usage.completion_tokens) this.completionTokens = hubChunk.usage.completion_tokens;
    }

    const choice = hubChunk.choices?.[0];
    if (choice?.delta?.content) {
      const deltaText = choice.delta.content;
      this.completionTokens += Math.max(1, Math.ceil(deltaText.length / 4));
      const geminiChunk = {
        responseId: this.id,
        candidates: [
          {
            content: { role: 'model', parts: [{ text: deltaText }] },
            finishReason: choice.finish_reason === 'stop' ? 'STOP' : null,
            index: 0
          }
        ]
      };

      if (!this.firstChunk) {
        this.firstChunk = geminiChunk;
        if (this.firstChunkResolver) this.firstChunkResolver(geminiChunk);
      }

      this.push(`data: ${JSON.stringify(geminiChunk)}\n\n`);
    }
  }
}

