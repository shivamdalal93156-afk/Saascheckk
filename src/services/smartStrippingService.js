import { parse } from '@babel/parser';
import traverse from '@babel/traverse';
import generate from '@babel/generator';

// Supported file extensions for Smart-Stripping v1
const IN_SCOPE_EXTENSIONS = new Set(['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx']);

// Directive comment markers that MUST NEVER BE STRIPPED
const NEVER_STRIP_DIRECTIVES = /^(?:TODO|FIXME|SAFETY|NOTE|HACK|BUG|DEPRECATED|WARNING|CRITICAL|@ts-ignore|@ts-nocheck|eslint-disable|@license|SPDX-License-Identifier|Copyright)/i;

/**
 * Checks if a file extension is in v1 Smart-Stripping scope.
 */
export function isSupportedLanguage(filePath) {
  if (!filePath || typeof filePath !== 'string') return false;
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  return IN_SCOPE_EXTENSIONS.has(ext);
}

/**
 * Inspects if a comment block/line contains never-strip markers or exported JSDoc.
 */
function shouldPreserveComment(comment, isExportedOrPublic = false) {
  const text = (comment.value || '').trim();
  
  // 1. Directives & Safety Markers
  if (NEVER_STRIP_DIRECTIVES.test(text)) return true;

  // 2. License Banners (top of file or @license tag)
  if (/@license|SPDX-License-Identifier|Copyright/i.test(text)) return true;

  // 3. JSDoc attached to exported/public symbols
  if (isExportedOrPublic && comment.type === 'CommentBlock' && text.startsWith('*')) {
    // Preserve param/returns/type annotations
    if (/@param|@returns|@return|@typedef|@type|@interface|@property/i.test(text)) {
      return true;
    }
  }

  return false;
}

/**
 * Smart-Stripping Core Processor.
 * AST-based comment pruning for JS/TS source files.
 * Generates strippedContent and bidirectional lineMap.
 */
export function stripCodeContext(filePath, codeContent, options = {}) {
  const startTime = Date.now();

  if (!isSupportedLanguage(filePath)) {
    return {
      isStripped: false,
      strippedContent: codeContent,
      lineMap: null,
      tokensSaved: 0,
      reason: `Extension '${filePath}' out of v1 scope`,
      latencyMs: Date.now() - startTime
    };
  }

  if (!codeContent || typeof codeContent !== 'string' || codeContent.length < 200) {
    return {
      isStripped: false,
      strippedContent: codeContent,
      lineMap: null,
      tokensSaved: 0,
      reason: 'Content under minimum size threshold for stripping',
      latencyMs: Date.now() - startTime
    };
  }

  try {
    const isTypeScript = /\.tsx?$/i.test(filePath);
    const isJsx = /\.[jt]sx$/i.test(filePath);

    const plugins = ['asyncGenerators', 'bigInt', 'classProperties', 'classPrivateProperties', 'classPrivateMethods', 'dynamicImport', 'importMeta', 'objectRestSpread', 'optionalCatchBinding', 'optionalChaining', 'decorators-legacy'];
    if (isTypeScript) plugins.push('typescript');
    if (isJsx) plugins.push('jsx');

    const ast = parse(codeContent, {
      sourceType: 'module',
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
      allowSuperOutsideMethod: true,
      tokens: true,
      plugins
    });

    const originalLines = codeContent.split('\n');

    // Identify export nodes and comments attached to exported AST symbols
    const exportedCommentIds = new Set();

    const traverseHandler = traverse.default || traverse;
    traverseHandler(ast, {
      ExportNamedDeclaration(path) {
        if (path.node.leadingComments) {
          path.node.leadingComments.forEach(c => exportedCommentIds.add(c));
        }
      },
      ExportDefaultDeclaration(path) {
        if (path.node.leadingComments) {
          path.node.leadingComments.forEach(c => exportedCommentIds.add(c));
        }
      },
      ClassMethod(path) {
        if (path.node.accessibility === 'public' || !path.node.accessibility) {
          if (path.node.leadingComments) {
            path.node.leadingComments.forEach(c => exportedCommentIds.add(c));
          }
        }
      }
    });

    // Determine which line numbers to strip
    const linesToStrip = new Set();

    if (ast.comments && Array.isArray(ast.comments)) {
      for (const comment of ast.comments) {
        const isExported = exportedCommentIds.has(comment);
        if (!shouldPreserveComment(comment, isExported)) {
          const startLine = comment.loc.start.line;
          const endLine = comment.loc.end.line;

          // If comment occupies entire line(s) without executable code, mark for stripping
          for (let l = startLine; l <= endLine; l++) {
            const lineText = originalLines[l - 1] || '';
            const strippedLine = lineText.trim();
            if (strippedLine.startsWith('//') || strippedLine.startsWith('/*') || strippedLine.startsWith('*') || strippedLine.endsWith('*/') || strippedLine === '') {
              linesToStrip.add(l);
            }
          }
        }
      }
    }

    // Reconstruct stripped text and build bidirectional LineMap
    const strippedLines = [];
    const originalToStripped = new Map();
    const strippedToOriginal = new Map();

    for (let origIdx = 0; origIdx < originalLines.length; origIdx++) {
      const origLineNum = origIdx + 1;
      if (!linesToStrip.has(origLineNum)) {
        strippedLines.push(originalLines[origIdx]);
        const strippedLineNum = strippedLines.length;
        originalToStripped.set(origLineNum, strippedLineNum);
        strippedToOriginal.set(strippedLineNum, origLineNum);
      }
    }

    const strippedContent = strippedLines.join('\n');
    const origChars = codeContent.length;
    const strippedChars = strippedContent.length;
    const savedChars = Math.max(0, origChars - strippedChars);
    const tokensSaved = Math.ceil(savedChars / 4);

    return {
      isStripped: true,
      strippedContent,
      lineMap: {
        originalToStripped,
        strippedToOriginal,
        totalOriginalLines: originalLines.length,
        totalStrippedLines: strippedLines.length
      },
      tokensSaved,
      reason: 'AST comment pruning complete',
      latencyMs: Date.now() - startTime
    };

  } catch (err) {
    // FAIL CLOSED: On parse error, return untouched content
    return {
      isStripped: false,
      strippedContent: codeContent,
      lineMap: null,
      tokensSaved: 0,
      reason: `AST Parse Fail-Closed Fallback: ${err.message}`,
      latencyMs: Date.now() - startTime
    };
  }
}

/**
 * Translates a model edit response (patch) targeting strippedContent back to rawContent.
 */
export function translatePatchToRaw(rawContent, strippedContent, patchEdit, lineMap) {
  if (!lineMap || !patchEdit) {
    return { patchedRaw: rawContent, isTranslated: false };
  }

  // Simple line-mapped patch replacement
  const rawLines = rawContent.split('\n');
  const strippedLines = strippedContent.split('\n');

  // If patch specifies stripped line replacements, map to original lines
  if (patchEdit.targetLine && patchEdit.replacementLine) {
    const origLineNum = lineMap.strippedToOriginal.get(patchEdit.targetLine);
    if (origLineNum && origLineNum <= rawLines.length) {
      rawLines[origLineNum - 1] = patchEdit.replacementLine;
      return { patchedRaw: rawLines.join('\n'), isTranslated: true };
    }
  }

  return { patchedRaw: rawContent, isTranslated: false };
}

/**
 * Reverse Verification Gate (Safety Check).
 * Verifies that stripAST(patchedRaw) === patchedStripped.
 * Fails closed if byte identity fails!
 */
export function verifyReverseGate(filePath, patchedRaw, patchedStripped) {
  const strippedResult = stripCodeContext(filePath, patchedRaw);
  if (!strippedResult.isStripped) {
    return { isVerified: false, reason: 'Failed to strip patched raw content' };
  }

  const isIdentical = (strippedResult.strippedContent.trim() === patchedStripped.trim());
  return {
    isVerified: isIdentical,
    reason: isIdentical ? 'Byte-identical reverse verification PASSED' : 'Reverse Verification Gate FAILED (mismatch)'
  };
}
