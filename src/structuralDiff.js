/**
 * Standalone Proof-of-Concept Module for Structural PR Analysis.
 *
 * Supports:
 * 1. Single-file AST parsing & diffing.
 * 2. Multi-file cross-file graph construction & reference resolution.
 * 3. Barrel-file 1-hop re-export resolution (export * from and export { X } from).
 * 4. PR-level diffing across multiple files.
 * 5. Structural scope-creep detection (isolated changes vs connected changes).
 *
 * Scope: TypeScript / JavaScript only (POC).
 * No DB access, no proxy wiring, no deployment dependencies.
 */

import path from 'node:path';
import Parser from 'tree-sitter';
import ts from 'tree-sitter-typescript';

// Shared parser instances
const tsParser = new Parser();
tsParser.setLanguage(ts.typescript);

const tsxParser = new Parser();
tsxParser.setLanguage(ts.tsx);

/**
 * Select appropriate grammar based on file extension.
 * @param {string} filename
 * @returns {Parser}
 */
export function getParserForFile(filename = '') {
  if (filename.endsWith('.tsx') || filename.endsWith('.jsx')) {
    return tsxParser;
  }
  return tsParser;
}

/**
 * Normalizes text content by trimming and standardizing line endings.
 * @param {string} text
 * @returns {string}
 */
export function normalizeText(text) {
  return text ? text.trim().replace(/\r\n/g, '\n') : '';
}

/**
 * Normalizes signature text into a clean single line for robust equality comparison.
 * @param {string} sig
 * @returns {string}
 */
export function normalizeSignature(sig) {
  return sig ? sig.replace(/\s+/g, ' ').trim() : '';
}

/**
 * Safely parses source code with tree-sitter.
 * Uses dynamic bufferSize to prevent the 32KB native buffer overflow.
 * @param {Parser} parser
 * @param {string} sourceCode
 * @returns {import('tree-sitter').Tree}
 */
export function parseSource(parser, sourceCode) {
  const bufferSize = Math.max(sourceCode.length * 2, 65536);
  return parser.parse(sourceCode, null, { bufferSize });
}

/**
 * Normalizes a file path to use POSIX slashes and removes leading ./
 * @param {string} p
 * @returns {string}
 */
export function normalizeFilePath(p = '') {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Resolves a module specifier from currentFile against availableFiles.
 * Supports:
 * - Relative imports (./foo, ../bar)
 * - TypeScript ESM .js to .ts/.tsx mapping
 * - Index files (/index.ts, /index.js)
 * - Path aliases (@/ or ~/)
 * - External module classification (node_modules)
 *
 * @param {string} currentFile
 * @param {string} importPath
 * @param {string[]} availableFiles
 * @returns {string|null} Resolved file path or null if external package
 */
export function resolveImportPath(currentFile, importPath, availableFiles = []) {
  if (!importPath.startsWith('.') && !importPath.startsWith('/')) {
    if (importPath.startsWith('@/') || importPath.startsWith('~/')) {
      const dealiased = 'src/' + importPath.slice(2);
      return matchFileWithExtensions(dealiased, availableFiles) || dealiased;
    }
    return null; // External package
  }

  const currentDir = path.posix.dirname(normalizeFilePath(currentFile));
  const normalized = path.posix.normalize(path.posix.join(currentDir, importPath.replace(/\\/g, '/')));

  return matchFileWithExtensions(normalized, availableFiles) || normalized;
}

function matchFileWithExtensions(resolvedPath, availableFiles) {
  const cleanAvailable = availableFiles.map(normalizeFilePath);

  if (cleanAvailable.includes(resolvedPath)) return resolvedPath;

  // TypeScript ESM emission pattern: import from './foo.js' refers to './foo.ts'
  if (resolvedPath.endsWith('.js')) {
    const tsPath = resolvedPath.slice(0, -3) + '.ts';
    if (cleanAvailable.includes(tsPath)) return tsPath;
    const tsxPath = resolvedPath.slice(0, -3) + '.tsx';
    if (cleanAvailable.includes(tsxPath)) return tsxPath;
  }

  // Extensions
  const exts = ['.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js'];
  for (const ext of exts) {
    const candidate = resolvedPath + ext;
    if (cleanAvailable.includes(candidate)) return candidate;
  }

  return null;
}

/**
 * Inspects a barrel file (index.ts / index.js / etc.) and resolves 1 additional hop
 * to the true source file for a re-exported symbol.
 *
 * Handles:
 * - export { Foo } from './submodule'
 * - export { default as Foo } from './submodule'
 * - export * from './submodule'
 *
 * @param {string} barrelFilePath
 * @param {string} importedSymbol
 * @param {string[]} availableFiles
 * @param {Map<string, string>} fileSourceMap
 * @returns {{ targetFile: string, targetSymbol: string } | null}
 */
export function resolveBarrelHop(barrelFilePath, importedSymbol, availableFiles, fileSourceMap) {
  const normalizedBarrel = normalizeFilePath(barrelFilePath);
  const barrelSource = fileSourceMap.get(normalizedBarrel);
  if (!barrelSource) return null;

  const parser = getParserForFile(normalizedBarrel);
  const tree = parseSource(parser, barrelSource);

  for (let i = 0; i < tree.rootNode.namedChildCount; i++) {
    const node = tree.rootNode.namedChild(i);
    if (node.type !== 'export_statement') continue;

    const sourceNode = node.childForFieldName('source');
    if (!sourceNode) continue;
    const reexportModule = sourceNode.text.replace(/['"]/g, '');

    // Pattern A: Named re-export -> export { Card, Modal as CustomModal } from './sub'
    const clause = node.children.find(c => c.type === 'export_clause');
    if (clause) {
      for (const spec of clause.namedChildren) {
        if (spec.type === 'export_specifier') {
          const nameNode = spec.childForFieldName('name');
          const aliasNode = spec.childForFieldName('alias');
          const exportedName = aliasNode ? aliasNode.text : (nameNode ? nameNode.text : spec.text);
          const localName = nameNode ? nameNode.text : exportedName;

          if (exportedName === importedSymbol) {
            const hopTarget = resolveImportPath(barrelFilePath, reexportModule, availableFiles);
            if (hopTarget) {
              return { targetFile: hopTarget, targetSymbol: localName };
            }
          }
        }
      }
    }

    // Pattern B: Wildcard re-export -> export * from './sub'
    const hasNamespace = node.children.some(c => c.type === 'namespace_export');
    if (!hasNamespace && !clause) {
      // It's a wildcard export: export * from '...'
      const hopTarget = resolveImportPath(barrelFilePath, reexportModule, availableFiles);
      if (hopTarget) {
        const hopSource = fileSourceMap.get(normalizeFilePath(hopTarget));
        // If hop target source is present and defines the symbol, or if hop target matches
        if (!hopSource || hopSource.includes(importedSymbol)) {
          return { targetFile: hopTarget, targetSymbol: importedSymbol };
        }
      }
    }
  }

  return null;
}

/**
 * Extracts the callee identifier or member expression name from a call_expression node.
 * @param {import('tree-sitter').SyntaxNode} callNode
 * @returns {string}
 */
export function extractCalleeName(callNode) {
  const fnNode = callNode.childForFieldName('function');
  if (!fnNode) return '<unknown>';

  if (fnNode.type === 'identifier') {
    return fnNode.text;
  }

  if (fnNode.type === 'member_expression') {
    const prop = fnNode.childForFieldName('property');
    const obj = fnNode.childForFieldName('object');
    if (obj && prop) {
      if (obj.type === 'call_expression') {
        return prop.text;
      }
      return `${obj.text}.${prop.text}`.replace(/\s+/g, '');
    }
    return fnNode.text.replace(/\s+/g, ' ');
  }

  return fnNode.text.replace(/\s+/g, ' ');
}

/**
 * Extracts a unified multi-file cross-file AST graph for multiple files in a project/PR.
 *
 * @param {Array<{ filename: string, source: string }>} fileEntries
 * @param {object} options - Options including enableBarrelHop (default: true)
 * @returns {{ nodes: Array, edges: Array }}
 */
export function extractMultiFileGraph(fileEntries, options = {}) {
  const { enableBarrelHop = true } = options;
  const availableFiles = fileEntries.map(f => normalizeFilePath(f.filename));
  const fileSourceMap = new Map(fileEntries.map(f => [normalizeFilePath(f.filename), f.source]));

  const allNodes = [];
  const allEdges = [];
  const nodeMap = new Map();
  const edgeSet = new Set();

  function addNode(node) {
    if (!nodeMap.has(node.id)) {
      nodeMap.set(node.id, node);
      allNodes.push(node);
    }
    return node;
  }

  function addEdge(edge) {
    const key = `${edge.from}->${edge.to}[${edge.type}]`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      allEdges.push(edge);
    }
  }

  // Per-file import tables: filename -> Map(localName -> { importedName, sourceModule, resolvedFile, isExternal })
  const fileImportTables = new Map();

  // PASS 1: Extract all definitions and imports for each file
  for (const { filename: rawFilename, source } of fileEntries) {
    const filename = normalizeFilePath(rawFilename);
    const parser = getParserForFile(filename);
    let tree = parseSource(parser, source);

    if (tree.rootNode.hasError && parser === tsParser) {
      const tsxTree = parseSource(tsxParser, source);
      if (!tsxTree.rootNode.hasError) tree = tsxTree;
    }

    const importTable = new Map();
    fileImportTables.set(filename, importTable);

    // 1. Process imports
    function processImport(importNode) {
      const sourceNode = importNode.childForFieldName('source');
      const sourceModule = sourceNode ? sourceNode.text.replace(/['"]/g, '') : '';
      let resolvedFile = resolveImportPath(filename, sourceModule, availableFiles);
      const isExternal = !resolvedFile;

      const clause = importNode.children.find(c => c.type === 'import_clause');
      if (!clause) {
        // Side-effect import
        const targetId = isExternal ? `external:${sourceModule}` : `${resolvedFile}::module`;
        addEdge({
          from: `${filename}::module`,
          to: targetId,
          type: 'imports',
          isCrossFile: !isExternal,
          isExternal,
          fromFile: filename,
          toFile: resolvedFile || null,
          sourceModule,
        });
        return;
      }

      for (const child of clause.namedChildren) {
        if (child.type === 'identifier') {
          // Default import
          const localName = child.text;
          let importedName = 'default';
          let finalTargetFile = resolvedFile;

          // Barrel-hop resolution if enabled and target is a barrel file
          if (enableBarrelHop && resolvedFile && (resolvedFile.endsWith('index.ts') || resolvedFile.endsWith('index.tsx') || resolvedFile.endsWith('index.js') || resolvedFile.endsWith('index.jsx'))) {
            const hop = resolveBarrelHop(resolvedFile, localName, availableFiles, fileSourceMap);
            if (hop) {
              finalTargetFile = hop.targetFile;
              importedName = hop.targetSymbol;
            }
          }

          importTable.set(localName, { importedName, sourceModule, resolvedFile: finalTargetFile, isExternal });
          const targetId = isExternal
            ? `external:${sourceModule}::default`
            : `${finalTargetFile}::function:${importedName}`;
          addEdge({
            from: `${filename}::module`,
            to: targetId,
            type: 'imports',
            isCrossFile: !isExternal,
            isExternal,
            fromFile: filename,
            toFile: finalTargetFile || null,
            sourceModule,
          });
        } else if (child.type === 'namespace_import') {
          const idNode = child.namedChildren.find(n => n.type === 'identifier');
          const localName = idNode ? idNode.text : '*';
          importTable.set(localName, { importedName: '*', sourceModule, resolvedFile, isExternal, isNamespace: true });
          const targetId = isExternal ? `external:${sourceModule}::*` : `${resolvedFile}::module`;
          addEdge({
            from: `${filename}::module`,
            to: targetId,
            type: 'imports',
            isCrossFile: !isExternal,
            isExternal,
            fromFile: filename,
            toFile: resolvedFile || null,
            sourceModule,
          });
        } else if (child.type === 'named_imports') {
          for (const spec of child.namedChildren) {
            if (spec.type === 'import_specifier') {
              const nameNode = spec.childForFieldName('name');
              const aliasNode = spec.childForFieldName('alias');
              const localName = aliasNode ? aliasNode.text : (nameNode ? nameNode.text : spec.text);
              let importedName = nameNode ? nameNode.text : localName;
              let finalTargetFile = resolvedFile;

              // Barrel-hop resolution: if target is a barrel file, follow the re-export to the real source
              if (enableBarrelHop && resolvedFile && (resolvedFile.endsWith('index.ts') || resolvedFile.endsWith('index.tsx') || resolvedFile.endsWith('index.js') || resolvedFile.endsWith('index.jsx'))) {
                const hop = resolveBarrelHop(resolvedFile, importedName, availableFiles, fileSourceMap);
                if (hop) {
                  finalTargetFile = hop.targetFile;
                  importedName = hop.targetSymbol;
                }
              }

              importTable.set(localName, { importedName, sourceModule, resolvedFile: finalTargetFile, isExternal });

              const targetId = isExternal
                ? `external:${sourceModule}::${importedName}`
                : `${finalTargetFile}::function:${importedName}`;
              addEdge({
                from: `${filename}::module`,
                to: targetId,
                type: 'imports',
                isCrossFile: !isExternal,
                isExternal,
                fromFile: filename,
                toFile: finalTargetFile || null,
                sourceModule,
              });
            }
          }
        }
      }
    }

    // Traverse root for definitions & imports
    function visitDefs(node, currentClass = null) {
      let target = node;
      let isExportDefault = false;

      if (node.type === 'export_statement') {
        const decl = node.childForFieldName('declaration');
        if (decl) {
          target = decl;
        } else {
          const defaultNode = node.children.find(c => c.type === 'default');
          if (defaultNode) {
            isExportDefault = true;
            const fnChild = node.children.find(c =>
              c.type === 'arrow_function' ||
              c.type === 'function_expression' ||
              c.type === 'function_declaration' ||
              c.type === 'generator_function' ||
              c.type === 'class_declaration'
            );
            if (fnChild) target = fnChild;
          }
        }
      }

      // Function or generator function declaration
      if (target.type === 'function_declaration' || target.type === 'generator_function_declaration') {
        const nameNode = target.childForFieldName('name');
        const name = nameNode ? nameNode.text : (isExportDefault ? 'default' : '<anonymous>');
        const bodyNode = target.childForFieldName('body');
        const signature = bodyNode
          ? normalizeSignature(source.slice(target.startIndex, bodyNode.startIndex))
          : normalizeSignature(target.text);
        const body = bodyNode ? normalizeText(bodyNode.text) : '';
        const id = currentClass ? `${filename}::method:${currentClass}.${name}` : `${filename}::function:${name}`;

        addNode({
          id,
          file: filename,
          type: currentClass ? 'method' : 'function',
          name,
          signature,
          body,
          startLine: target.startPosition.row + 1,
          endLine: target.endPosition.row + 1,
          bodyNode,
        });
        return;
      }

      // Class declaration
      if (target.type === 'class_declaration') {
        const nameNode = target.childForFieldName('name');
        const className = nameNode ? nameNode.text : (isExportDefault ? 'default' : '<anonymous>');
        const id = `${filename}::class:${className}`;

        addNode({
          id,
          file: filename,
          type: 'class',
          name: className,
          startLine: target.startPosition.row + 1,
          endLine: target.endPosition.row + 1,
        });

        const bodyNode = target.childForFieldName('body');
        if (bodyNode) {
          for (let i = 0; i < bodyNode.namedChildCount; i++) {
            const member = bodyNode.namedChild(i);
            if (member.type === 'method_definition' || member.type === 'generator_method_definition') {
              const mNameNode = member.childForFieldName('name');
              const mName = mNameNode ? mNameNode.text : '<anonymous>';
              const mBodyNode = member.childForFieldName('body');
              const mSig = mBodyNode
                ? normalizeSignature(source.slice(member.startIndex, mBodyNode.startIndex))
                : normalizeSignature(member.text);
              const mBody = mBodyNode ? normalizeText(mBodyNode.text) : '';
              const mId = `${filename}::method:${className}.${mName}`;

              addNode({
                id: mId,
                file: filename,
                type: 'method',
                name: mName,
                className,
                signature: mSig,
                body: mBody,
                startLine: member.startPosition.row + 1,
                endLine: member.endPosition.row + 1,
                bodyNode: mBodyNode,
              });
            } else if (
              member.type === 'public_field_definition' ||
              member.type === 'field_definition' ||
              member.type === 'property_definition'
            ) {
              const fNameNode = member.childForFieldName('name');
              const fValNode = member.childForFieldName('value');
              if (fValNode && (fValNode.type === 'arrow_function' || fValNode.type === 'function_expression')) {
                const fName = fNameNode ? fNameNode.text : '<anonymous>';
                const fBodyNode = fValNode.childForFieldName('body');
                const fSig = fBodyNode
                  ? normalizeSignature(source.slice(member.startIndex, fBodyNode.startIndex))
                  : normalizeSignature(member.text);
                const fBody = fBodyNode ? normalizeText(fBodyNode.text) : '';
                const mId = `${filename}::method:${className}.${fName}`;

                addNode({
                  id: mId,
                  file: filename,
                  type: 'method',
                  name: fName,
                  className,
                  signature: fSig,
                  body: fBody,
                  startLine: member.startPosition.row + 1,
                  endLine: member.endPosition.row + 1,
                  bodyNode: fBodyNode,
                });
              }
            }
          }
        }
        return;
      }

      // Variable declarator containing arrow_function or function_expression
      if (target.type === 'lexical_declaration' || target.type === 'variable_declaration') {
        for (let i = 0; i < target.namedChildCount; i++) {
          const declarator = target.namedChild(i);
          if (declarator.type === 'variable_declarator') {
            const val = declarator.childForFieldName('value');
            if (val && (val.type === 'arrow_function' || val.type === 'function_expression')) {
              const nameNode = declarator.childForFieldName('name');
              const name = nameNode ? nameNode.text : '<anonymous>';
              const bodyNode = val.childForFieldName('body');
              const sig = bodyNode
                ? normalizeSignature(source.slice(declarator.startIndex, bodyNode.startIndex))
                : normalizeSignature(declarator.text);
              const body = bodyNode ? normalizeText(bodyNode.text) : '';
              const id = `${filename}::function:${name}`;

              addNode({
                id,
                file: filename,
                type: 'function',
                name,
                signature: sig,
                body,
                startLine: declarator.startPosition.row + 1,
                endLine: declarator.endPosition.row + 1,
                bodyNode,
              });
            }
          }
        }
        return;
      }

      // Route handler pattern: router.get('/path', handler) or app.post(...)
      if (target.type === 'expression_statement') {
        const expr = target.child(0);
        if (expr && expr.type === 'call_expression') {
          const fn = expr.childForFieldName('function');
          const args = expr.childForFieldName('arguments');
          if (fn && (fn.text.startsWith('router.') || fn.text.startsWith('app.'))) {
            const routePath = args?.namedChildren[0]?.text?.replace(/['"]/g, '') || '<path>';
            const routeName = `${fn.text}(${routePath})`;
            const cb = args?.namedChildren.find(c => c.type === 'arrow_function' || c.type === 'function_expression');
            if (cb) {
              const cbBody = cb.childForFieldName('body');
              const id = `${filename}::function:${routeName}`;
              addNode({
                id,
                file: filename,
                type: 'function',
                name: routeName,
                signature: routeName,
                body: cbBody ? normalizeText(cbBody.text) : '',
                startLine: target.startPosition.row + 1,
                endLine: target.endPosition.row + 1,
                bodyNode: cbBody,
              });
            }
          } else if (fn && (fn.text === 'it' || fn.text === 'test' || fn.text === 'describe')) {
            // Test block pattern
            const testTitle = args?.namedChildren[0]?.text?.replace(/['"]/g, '') || '<test>';
            const testName = `${fn.text}:${testTitle}`;
            const cb = args?.namedChildren.find(c => c.type === 'arrow_function' || c.type === 'function_expression');
            if (cb) {
              const cbBody = cb.childForFieldName('body');
              const id = `${filename}::function:${testName}`;
              addNode({
                id,
                file: filename,
                type: 'function',
                name: testName,
                signature: testName,
                body: cbBody ? normalizeText(cbBody.text) : '',
                startLine: target.startPosition.row + 1,
                endLine: target.endPosition.row + 1,
                bodyNode: cbBody,
              });
            }
          }
        }
      }

      // Import statement
      if (target.type === 'import_statement') {
        processImport(target);
        return;
      }

      for (let i = 0; i < target.namedChildCount; i++) {
        visitDefs(target.namedChild(i), currentClass);
      }
    }

    for (let i = 0; i < tree.rootNode.namedChildCount; i++) {
      visitDefs(tree.rootNode.namedChild(i));
    }
  }

  // PASS 2: Resolve calls inside each function/method body to:
  // - Cross-file node (if imported from another project file, through barrel hop if applicable)
  // - Local node (if defined in the same file)
  // - External node (if imported from an external package)
  for (const node of allNodes) {
    if (!node.bodyNode) continue;
    const filename = node.file;
    const importTable = fileImportTables.get(filename) || new Map();

    function walkCalls(n) {
      if (n.type === 'call_expression') {
        const callee = extractCalleeName(n);
        if (callee) {
          const baseName = callee.split('.')[0];
          if (importTable.has(baseName)) {
            const imp = importTable.get(baseName);
            if (imp.isExternal) {
              addEdge({
                from: node.id,
                to: `external:${imp.sourceModule}::${callee}`,
                type: 'calls',
                isCrossFile: false,
                isExternal: true,
                fromFile: filename,
                toFile: null,
              });
            } else if (imp.resolvedFile) {
              // CROSS-FILE CALL (points to final target file, even through barrel hops)
              const targetNodeId = `${imp.resolvedFile}::function:${imp.importedName}`;
              addEdge({
                from: node.id,
                to: targetNodeId,
                type: 'calls',
                isCrossFile: true,
                isExternal: false,
                fromFile: filename,
                toFile: imp.resolvedFile,
              });
            }
          } else {
            // Local call
            const localTargetId = `${filename}::function:${callee}`;
            addEdge({
              from: node.id,
              to: localTargetId,
              type: 'calls',
              isCrossFile: false,
              isExternal: false,
              fromFile: filename,
              toFile: filename,
            });
          }
        }
      }

      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i);
        if (child.type === 'function_declaration' || child.type === 'generator_function_declaration') {
          continue;
        }
        walkCalls(child);
      }
    }

    walkCalls(node.bodyNode);
  }

  // Strip temporary AST pointers
  const cleanedNodes = allNodes.map(({ bodyNode, ...rest }) => rest);

  return { nodes: cleanedNodes, edges: allEdges };
}

/**
 * Computes PR-level structural diff between beforeGraph and afterGraph.
 *
 * @param {{ nodes: Array, edges: Array }} beforeGraph
 * @param {{ nodes: Array, edges: Array }} afterGraph
 * @param {object} options
 * @returns {object} Merged PR diff
 */
export function diffPRGraphs(beforeGraph, afterGraph, options = {}) {
  const { changedFiles = [] } = options;

  const beforeNodeMap = new Map(beforeGraph.nodes.map(n => [n.id, n]));
  const afterNodeMap = new Map(afterGraph.nodes.map(n => [n.id, n]));

  // 1. Nodes added & removed
  const nodesAdded = [];
  const nodesRemoved = [];

  for (const [id, node] of afterNodeMap.entries()) {
    if (!beforeNodeMap.has(id)) {
      nodesAdded.push({
        id: node.id,
        file: node.file,
        type: node.type,
        name: node.name,
      });
    }
  }

  for (const [id, node] of beforeNodeMap.entries()) {
    if (!afterNodeMap.has(id)) {
      nodesRemoved.push({
        id: node.id,
        file: node.file,
        type: node.type,
        name: node.name,
      });
    }
  }

  // 2. Edges added & removed
  const edgeKey = (e) => `${e.from}->${e.to}[${e.type}]`;
  const beforeEdgeSet = new Set(beforeGraph.edges.map(edgeKey));
  const afterEdgeSet = new Set(afterGraph.edges.map(edgeKey));

  const allEdgesAdded = afterGraph.edges.filter(e => !beforeEdgeSet.has(edgeKey(e)));
  const allEdgesRemoved = beforeGraph.edges.filter(e => !afterEdgeSet.has(edgeKey(e)));

  const crossFileEdgesAdded = allEdgesAdded.filter(e => e.isCrossFile);
  const crossFileEdgesRemoved = allEdgesRemoved.filter(e => e.isCrossFile);

  // 3. Modified functions & signatureModified
  const modified = [];
  const signatureModified = [];

  for (const [id, afterNode] of afterNodeMap.entries()) {
    if (beforeNodeMap.has(id)) {
      const beforeNode = beforeNodeMap.get(id);
      if (afterNode.type === 'function' || afterNode.type === 'method') {
        const sigUnchanged =
          normalizeSignature(beforeNode.signature) === normalizeSignature(afterNode.signature);
        const bodyDiffers =
          normalizeText(beforeNode.body) !== normalizeText(afterNode.body);

        if (sigUnchanged && bodyDiffers) {
          modified.push({
            id: afterNode.id,
            file: afterNode.file,
            name: afterNode.name,
            type: afterNode.type,
            status: 'modified',
            signature: afterNode.signature,
            signatureUnchanged: true,
            bodyChanged: true,
            lineBefore: beforeNode.startLine,
            lineAfter: afterNode.startLine,
          });
        } else if (!sigUnchanged) {
          signatureModified.push({
            id: afterNode.id,
            file: afterNode.file,
            name: afterNode.name,
            type: afterNode.type,
            status: 'signature_modified',
            beforeSignature: beforeNode.signature,
            afterSignature: afterNode.signature,
            bodyChanged: bodyDiffers,
            lineBefore: beforeNode.startLine,
            lineAfter: afterNode.startLine,
          });
        }
      }
    }
  }

  // 4. Scope-Creep Analysis
  const scopeCreepAnalysis = analyzeScopeCreep({
    nodesAdded,
    nodesRemoved,
    modified,
    signatureModified,
    edgesAdded: allEdgesAdded,
    edgesRemoved: allEdgesRemoved,
    allEdges: [...beforeGraph.edges, ...afterGraph.edges],
  }, changedFiles);

  return {
    nodesAdded,
    nodesRemoved,
    edgesAdded: allEdgesAdded,
    edgesRemoved: allEdgesRemoved,
    crossFileEdgesAdded,
    crossFileEdgesRemoved,
    modified,
    signatureModified,
    scopeCreepAnalysis,
    summary: {
      nodesAddedCount: nodesAdded.length,
      nodesRemovedCount: nodesRemoved.length,
      edgesAddedCount: allEdgesAdded.length,
      edgesRemovedCount: allEdgesRemoved.length,
      crossFileEdgesAddedCount: crossFileEdgesAdded.length,
      crossFileEdgesRemovedCount: crossFileEdgesRemoved.length,
      modifiedCount: modified.length,
      signatureModifiedCount: signatureModified.length,
      isolatedFilesCount: scopeCreepAnalysis.isolatedFiles.length,
    },
  };
}

/**
 * Analyzes connectivity between changed files to detect structural scope creep.
 *
 * @param {object} diffData
 * @param {string[]} changedFiles
 * @returns {object} Scope-creep analysis result
 */
export function analyzeScopeCreep(diffData, changedFiles = []) {
  const normalizedFiles = changedFiles.map(normalizeFilePath);

  if (normalizedFiles.length <= 1) {
    return {
      scopeCreepDetected: false,
      reason: 'Single file or empty PR; scope creep analysis requires 2+ files.',
      connectedClusters: normalizedFiles.map(f => [f]),
      isolatedFiles: [],
    };
  }

  // Build adjacency graph among changed files
  const adj = new Map(normalizedFiles.map(f => [f, new Set()]));

  const edgesToCheck = [
    ...(diffData.edgesAdded || []),
    ...(diffData.edgesRemoved || []),
    ...(diffData.allEdges || [])
  ];

  for (const edge of edgesToCheck) {
    if (edge.fromFile && edge.toFile && edge.fromFile !== edge.toFile) {
      if (adj.has(edge.fromFile) && adj.has(edge.toFile)) {
        adj.get(edge.fromFile).add(edge.toFile);
        adj.get(edge.toFile).add(edge.fromFile);
      }
    }
  }

  // Find connected components using BFS
  const visited = new Set();
  const clusters = [];

  for (const file of normalizedFiles) {
    if (!visited.has(file)) {
      const cluster = [];
      const queue = [file];
      visited.add(file);

      while (queue.length > 0) {
        const curr = queue.shift();
        cluster.push(curr);
        for (const neighbor of adj.get(curr)) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            queue.push(neighbor);
          }
        }
      }
      clusters.push(cluster);
    }
  }

  // Sort clusters descending by size
  clusters.sort((a, b) => b.length - a.length);

  // Files in clusters of size 1 (when larger clusters exist) are structurally isolated
  const isolatedFiles = [];
  if (clusters.length > 1) {
    for (const cluster of clusters) {
      if (cluster.length === 1 && clusters[0].length > 1) {
        isolatedFiles.push(cluster[0]);
      }
    }
  }

  const scopeCreepDetected = isolatedFiles.length > 0;

  return {
    scopeCreepDetected,
    clustersCount: clusters.length,
    connectedClusters: clusters,
    isolatedFiles,
    isolatedRatio: isolatedFiles.length / normalizedFiles.length,
    details: scopeCreepDetected
      ? `Scope creep detected: ${isolatedFiles.length} file(s) have 0 graph connections to the PR's primary cluster.`
      : 'All changed files are structurally interconnected.',
  };
}

/**
 * End-to-end multi-file diff runner.
 *
 * @param {Array<{ filename: string, source: string }>} beforeFiles
 * @param {Array<{ filename: string, source: string }>} afterFiles
 * @param {object} options
 * @returns {{ diff: object, beforeGraph: object, afterGraph: object }}
 */
export function diffPR(beforeFiles, afterFiles, options = {}) {
  const changedFiles = options.changedFiles || afterFiles.map(f => f.filename);
  const beforeGraph = extractMultiFileGraph(beforeFiles, options);
  const afterGraph = extractMultiFileGraph(afterFiles, options);
  const diff = diffPRGraphs(beforeGraph, afterGraph, { ...options, changedFiles });

  return {
    diff,
    beforeGraph,
    afterGraph,
  };
}

// Single-file backward compatibility wrappers
export function extractGraph(sourceCode, options = {}) {
  const filename = options.filename || 'file.ts';
  return extractMultiFileGraph([{ filename, source: sourceCode }], options);
}

export function diffGraphs(beforeGraph, afterGraph, options = {}) {
  return diffPRGraphs(beforeGraph, afterGraph, options);
}

export function diffFileSource(beforeSource, afterSource, options = {}) {
  const filename = options.filename || 'file.ts';
  return diffPR([{ filename, source: beforeSource }], [{ filename, source: afterSource }], options);
}

export default {
  resolveImportPath,
  resolveBarrelHop,
  extractMultiFileGraph,
  diffPRGraphs,
  diffPR,
  analyzeScopeCreep,
  extractGraph,
  diffGraphs,
  diffFileSource,
};
