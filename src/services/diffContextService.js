import crypto from 'crypto';
import * as Diff from 'diff';
import { query } from '../config/db.js';
import { stripCodeContext, isSupportedLanguage } from './smartStrippingService.js';

// Per-session transient shadow state store (30-minute inactivity TTL)
const SESSION_SHADOW_STORE = new Map();
const SESSION_INACTIVITY_TTL_MS = 30 * 60 * 1000;
const MAX_SESSIONS = 5000;

// In-memory cache for workspace eval gate & flag eligibility (5-minute TTL)
const DIFF_ELIGIBILITY_CACHE = new Map();
const ELIGIBILITY_TTL_MS = 5 * 60 * 1000;

// Minimum threshold: only diff files > 100 lines or > 2000 characters
const MIN_DIFF_LINES = 100;
const MIN_DIFF_CHARS = 2000;

/**
 * Calculates SHA256 hash of file content for fast equality checks.
 */
export function hashContent(content) {
  if (!content) return '';
  return crypto.createHash('sha256').update(content).digest('hex');
}

/**
 * Periodic shadow state cleanup for inactive sessions.
 */
function cleanupExpiredSessions() {
  const now = Date.now();
  for (const [sessionId, sessionData] of SESSION_SHADOW_STORE.entries()) {
    if (now - sessionData.lastActivity > SESSION_INACTIVITY_TTL_MS) {
      SESSION_SHADOW_STORE.delete(sessionId);
    }
  }
}

/**
 * Retrieves or creates shadow state for a session.
 */
export function getSessionShadowState(sessionId) {
  if (!sessionId) return null;
  cleanupExpiredSessions();

  let sessionData = SESSION_SHADOW_STORE.get(sessionId);
  if (!sessionData) {
    if (SESSION_SHADOW_STORE.size >= MAX_SESSIONS) {
      // Evict oldest session
      const oldestKey = SESSION_SHADOW_STORE.keys().next().value;
      if (oldestKey) SESSION_SHADOW_STORE.delete(oldestKey);
    }
    sessionData = {
      files: new Map(),
      lastActivity: Date.now()
    };
    SESSION_SHADOW_STORE.set(sessionId, sessionData);
  } else {
    sessionData.lastActivity = Date.now();
  }

  return sessionData;
}

/**
 * Clears shadow state for a session (useful for test assertions and reset).
 */
export function clearSessionShadowState(sessionId) {
  if (sessionId) {
    SESSION_SHADOW_STORE.delete(sessionId);
  } else {
    SESSION_SHADOW_STORE.clear();
  }
}

/**
 * Fast token estimator (1 token ~= 4 characters).
 */
export function estimateTokens(content) {
  if (!content) return 0;
  if (typeof content === 'string') {
    return Math.max(1, Math.ceil(content.length / 4));
  }
  return Math.max(1, Math.ceil(JSON.stringify(content).length / 4));
}

/**
 * Core Diff-Based Context Reconstruction processor.
 * Transforms repeat file attachments into verified unified diffs.
 * 
 * Strict Fail-Open: If any error occurs or reconstructibility fails, returns original untouched request body.
 * 
 * @param {string} sessionId
 * @param {Object} requestBody
 * @param {Object} options { turnNumber, forceCorruptGateForTesting }
 * @returns {Object} { transformedBody, telemetryEvents, tokensSaved }
 */
export function reconstructDiffContext(sessionId, requestBody, options = {}) {
  if (!requestBody || typeof requestBody !== 'object') {
    return { transformedBody: requestBody, telemetryEvents: [], tokensSaved: 0 };
  }

  const {
    turnNumber = 1,
    forceCorruptGateForTesting = false
  } = options;

  const sessionData = getSessionShadowState(sessionId);
  if (!sessionData) {
    return { transformedBody: requestBody, telemetryEvents: [], tokensSaved: 0 };
  }

  const clone = JSON.parse(JSON.stringify(requestBody));
  const messages = Array.isArray(clone.messages) ? clone.messages : [];
  const telemetryEvents = [];
  let totalTokensSaved = 0;

  // File tag regex matching <file path="...">...</file> or <file_content path="...">...</file_content>
  const fileTagRegex = /<(file|file_content|attached_file)\s+(?:path|name)="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/gi;

  for (let msgIdx = 0; msgIdx < messages.length; msgIdx++) {
    const msg = messages[msgIdx];
    if (!msg.content) continue;

    if (typeof msg.content === 'string') {
      let modifiedText = msg.content;
      let match;
      const replacements = [];

      // Reset regex index
      fileTagRegex.lastIndex = 0;
      while ((match = fileTagRegex.exec(msg.content)) !== null) {
        const fullMatch = match[0];
        const tagName = match[1];
        const filePath = match[2];
        const fileContent = match[3];

        const processResult = processFileContent({
          sessionData,
          filePath,
          fileContent,
          tagName,
          turnNumber,
          forceCorruptGateForTesting
        });

        if (processResult.replacement !== null) {
          replacements.push({
            original: fullMatch,
            replacement: processResult.replacement
          });
        }

        telemetryEvents.push(processResult.telemetry);
        totalTokensSaved += processResult.tokensSaved;
      }

      for (const rep of replacements) {
        modifiedText = modifiedText.replace(rep.original, rep.replacement);
      }

      msg.content = modifiedText;
    } else if (Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (block.type === 'text' && typeof block.text === 'string') {
          let modifiedText = block.text;
          let match;
          const replacements = [];

          fileTagRegex.lastIndex = 0;
          while ((match = fileTagRegex.exec(block.text)) !== null) {
            const fullMatch = match[0];
            const tagName = match[1];
            const filePath = match[2];
            const fileContent = match[3];

            const processResult = processFileContent({
              sessionData,
              filePath,
              fileContent,
              tagName,
              turnNumber,
              forceCorruptGateForTesting
            });

            if (processResult.replacement !== null) {
              replacements.push({
                original: fullMatch,
                replacement: processResult.replacement
              });
            }

            telemetryEvents.push(processResult.telemetry);
            totalTokensSaved += processResult.tokensSaved;
          }

          for (const rep of replacements) {
            modifiedText = modifiedText.replace(rep.original, rep.replacement);
          }

          block.text = modifiedText;
        }
      }
    }
  }

  return {
    transformedBody: clone,
    telemetryEvents,
    tokensSaved: totalTokensSaved
  };
}

/**
 * Internal helper to process a single file tag against shadow state with Reconstructibility Gate.
 */
function processFileContent({
  sessionData,
  filePath,
  fileContent,
  tagName,
  turnNumber,
  enableSmartStripping = true,
  forceCorruptGateForTesting = false
}) {
  let effectiveContent = fileContent;
  let lineMap = null;

  if (enableSmartStripping && isSupportedLanguage(filePath)) {
    const stripRes = stripCodeContext(filePath, fileContent);
    if (stripRes.isStripped) {
      effectiveContent = stripRes.strippedContent;
      lineMap = stripRes.lineMap;
    }
  }

  const currentHash = hashContent(effectiveContent);
  const currentTokens = estimateTokens(effectiveContent);
  const lineCount = effectiveContent.split('\n').length;
  const isLargeFile = lineCount >= MIN_DIFF_LINES || effectiveContent.length >= MIN_DIFF_CHARS;

  const shadowFile = sessionData.files.get(filePath);

  // CASE 1: File not seen before in this session -> Pass through content, record baseline
  if (!shadowFile) {
    sessionData.files.set(filePath, {
      rawContent: fileContent,
      lastSentContent: effectiveContent,
      lastSentHash: currentHash,
      lastSentTurn: turnNumber,
      lineMap,
      updatedAt: Date.now()
    });

    return {
      replacement: null,
      tokensSaved: 0,
      telemetry: {
        filePath,
        wasDiffed: false,
        reconstructionVerified: true,
        originalTokens: currentTokens,
        diffedTokens: currentTokens,
        tokensSaved: 0,
        reason: 'First time seen in session (baseline established)'
      }
    };
  }

  // CASE 2: Byte-identical to previous send -> Redundant file send
  if (shadowFile.lastSentHash === currentHash) {
    const unchangedTag = `<${tagName} path="${filePath}" status="unchanged">\n[Note: This file is identical to the version previously provided in this session.]\n</${tagName}>`;
    const unchangedTokens = estimateTokens(unchangedTag);
    const saved = Math.max(0, currentTokens - unchangedTokens);

    return {
      replacement: unchangedTag,
      tokensSaved: saved,
      telemetry: {
        filePath,
        wasDiffed: false,
        reconstructionVerified: true,
        originalTokens: currentTokens,
        diffedTokens: unchangedTokens,
        tokensSaved: saved,
        reason: 'Byte-identical repeat send (referenced earlier turn)'
      }
    };
  }

  // CASE 3: File modified but under size threshold -> Send full content, update shadow state
  if (!isLargeFile) {
    sessionData.files.set(filePath, {
      lastSentContent: fileContent,
      lastSentHash: currentHash,
      lastSentTurn: turnNumber,
      updatedAt: Date.now()
    });

    return {
      replacement: null,
      tokensSaved: 0,
      telemetry: {
        filePath,
        wasDiffed: false,
        reconstructionVerified: true,
        originalTokens: currentTokens,
        diffedTokens: currentTokens,
        tokensSaved: 0,
        reason: `File under size threshold (${lineCount} lines, ${fileContent.length} chars)`
      }
    };
  }

  // CASE 4: File modified and over size threshold -> Compute unified diff + Reconstructibility Gate
  try {
    let patch = Diff.createPatch(filePath, shadowFile.lastSentContent, effectiveContent, '', '', { context: 3 });

    if (forceCorruptGateForTesting) {
      // Deliberately corrupt patch header to test safety gate
      patch = patch.replace(/@@ -[\d,]+ \+[\d,]+ @@/, '@@ -999,999 +0,0 @@ INVALID_PATCH');
    }

    // --- HARD RECONSTRUCTIBILITY GATE ---
    // Apply patch in-process against lastSentContent and verify byte-for-byte identity
    const reconstructed = Diff.applyPatch(shadowFile.lastSentContent, patch);

    if (reconstructed === false || reconstructed !== effectiveContent) {
      console.warn(`[Diff Reconstructibility Gate FAILED] File ${filePath} diff failed verification. Falling back to full content.`);
      
      // Update baseline with full content
      sessionData.files.set(filePath, {
        rawContent: fileContent,
        lastSentContent: effectiveContent,
        lastSentHash: currentHash,
        lastSentTurn: turnNumber,
        lineMap,
        updatedAt: Date.now()
      });

      return {
        replacement: null,
        tokensSaved: 0,
        telemetry: {
          filePath,
          wasDiffed: false,
          reconstructionVerified: false,
          originalTokens: currentTokens,
          diffedTokens: currentTokens,
          tokensSaved: 0,
          reason: 'Diff Reconstructibility Gate failed byte-for-byte check (fell back to full content)'
        }
      };
    }

    // --- GATE PASSED: Format diff block with explicit model instruction ---
    const diffTag = `<${tagName} path="${filePath}" diff="true">\n[Note: This file was previously provided in full. Below is a unified diff showing what changed since the previous turn:]\n${patch}\n</${tagName}>`;
    const diffTokens = estimateTokens(diffTag);
    const saved = Math.max(0, currentTokens - diffTokens);

    // Update shadow state with current content and raw content
    sessionData.files.set(filePath, {
      rawContent: fileContent,
      lastSentContent: effectiveContent,
      lastSentHash: currentHash,
      lastSentTurn: turnNumber,
      lineMap,
      updatedAt: Date.now()
    });

    return {
      replacement: diffTag,
      tokensSaved: saved,
      telemetry: {
        filePath,
        wasDiffed: true,
        reconstructionVerified: true,
        originalTokens: currentTokens,
        diffedTokens: diffTokens,
        tokensSaved: saved,
        reason: 'Diff generated and byte-for-byte reconstruction verified'
      }
    };

  } catch (err) {
    console.error(`[Diff Context Error] ${filePath}: ${err.message}. Falling back to full content.`);
    return {
      replacement: null,
      tokensSaved: 0,
      telemetry: {
        filePath,
        wasDiffed: false,
        reconstructionVerified: false,
        originalTokens: currentTokens,
        diffedTokens: currentTokens,
        tokensSaved: 0,
        reason: `Error during diff computation: ${err.message}`
      }
    };
  }
}

/**
 * Checks if workspace is eligible to activate Diff-Based Context Reconstruction.
 * Strict gating requirement: Feature flag enabled AND passing Eval Harness verification.
 * 
 * @param {string} orgId
 * @param {string} developerKeyId
 * @returns {Promise<boolean>}
 */
export async function isDiffOptimizerEligible(orgId, developerKeyId = null) {
  if (!orgId) return false;

  const cacheKey = `${orgId}:${developerKeyId || 'org'}:diff_optimizer_eligible`;
  const cached = DIFF_ELIGIBILITY_CACHE.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < ELIGIBILITY_TTL_MS) {
    return cached.eligible;
  }

  try {
    // 1. Check workspace / key feature flag
    const flagRes = await query(
      `SELECT o.diff_context_reconstruction as org_flag, 
              dk.diff_context_reconstruction as key_flag
       FROM public.organizations o
       LEFT JOIN public.developer_keys dk ON dk.id = $2
       WHERE o.id = $1`,
      [orgId, developerKeyId]
    );

    if (flagRes.rows.length === 0) {
      DIFF_ELIGIBILITY_CACHE.set(cacheKey, { eligible: false, timestamp: Date.now() });
      return false;
    }

    const { org_flag, key_flag } = flagRes.rows[0];
    const flagEnabled = key_flag === true || (key_flag !== false && org_flag === true);

    if (!flagEnabled) {
      DIFF_ELIGIBILITY_CACHE.set(cacheKey, { eligible: false, timestamp: Date.now() });
      return false;
    }

    // 2. Strict Eval Harness Gate: Must have a passing eval suite run for this workspace
    const evalRes = await query(
      `SELECT suite_run_id, 
              COUNT(*) FILTER (WHERE success = true)::float / GREATEST(COUNT(*), 1) as success_rate
       FROM public.eval_runs
       WHERE org_id = $1
         AND is_invalid = false 
         AND (status IS NULL OR status = 'COMPLETED')
         AND (optimization_flags->>'diffContextReconstruction') = 'true'
       GROUP BY suite_run_id, created_at
       HAVING COUNT(*) FILTER (WHERE success = true)::float / GREATEST(COUNT(*), 1) >= 0.95
       ORDER BY created_at DESC 
       LIMIT 1`,
      [orgId]
    );

    const hasPassingEval = evalRes.rows.length > 0;
    DIFF_ELIGIBILITY_CACHE.set(cacheKey, { eligible: hasPassingEval, timestamp: Date.now() });

    if (!hasPassingEval) {
      console.warn(`[Diff Optimizer Gate] Org ${orgId} flag is ON but blocked: No verified passing Eval Harness run found.`);
    }

    return hasPassingEval;
  } catch (err) {
    console.error('[Diff Optimizer Eligibility Check Error]:', err.message);
    return false; // Strict fail-open
  }
}

/**
 * Invalidates the in-memory eligibility cache for an org.
 */
export function invalidateDiffEligibilityCache(orgId) {
  for (const key of DIFF_ELIGIBILITY_CACHE.keys()) {
    if (key.startsWith(orgId)) {
      DIFF_ELIGIBILITY_CACHE.delete(key);
    }
  }
}

/**
 * Out-of-band telemetry logger for Diff Context Reconstruction.
 */
export async function logDiffContextTelemetry({
  orgId,
  developerKeyId,
  sessionId,
  telemetryEvents = []
}) {
  if (!Array.isArray(telemetryEvents) || telemetryEvents.length === 0) return;

  try {
    for (const evt of telemetryEvents) {
      await query(
        `INSERT INTO public.diff_context_telemetry (
          org_id, developer_key_id, session_id, file_path,
          was_diffed, reconstruction_verified,
          original_tokens, diffed_tokens, tokens_saved
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          orgId,
          developerKeyId,
          sessionId,
          evt.filePath,
          evt.wasDiffed || false,
          evt.reconstructionVerified !== false,
          evt.originalTokens || 0,
          evt.diffedTokens || 0,
          evt.tokensSaved || 0
        ]
      );
    }
  } catch (err) {
    console.error('[Diff Context Telemetry Log Error]:', err.message);
  }
}
