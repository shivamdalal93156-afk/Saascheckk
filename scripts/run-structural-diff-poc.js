/**
 * Verification & Runner Script for Structural Diff POC.
 *
 * Fetches real before/after file content from real GitHub PRs
 * and executes src/structuralDiff.js to generate actual graph and diff outputs.
 */

import { extractGraph, diffGraphs, diffFileSource } from '../src/structuralDiff.js';

async function fetchFileContent(repo, sha, path) {
  const url = `https://raw.githubusercontent.com/${repo}/${sha}/${path}`;
  const headers = { 'User-Agent': 'StructuralDiffPOC/1.0' };
  if (process.env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return await res.text();
}

async function runRealPROnFile(repo, prNum, title, baseSha, headSha, filePath) {
  console.log('='.repeat(75));
  console.log(`REAL PR TEST: ${repo} #${prNum}`);
  console.log(`Title:    "${title}"`);
  console.log(`Base SHA: ${baseSha}`);
  console.log(`Head SHA: ${headSha}`);
  console.log(`File:     ${filePath}`);
  console.log('='.repeat(75));

  console.log(`[1/3] Fetching real before & after file content via GitHub API...`);
  const beforeSource = await fetchFileContent(repo, baseSha, filePath);
  const afterSource = await fetchFileContent(repo, headSha, filePath);

  console.log(`      Before size: ${beforeSource.length.toLocaleString()} bytes`);
  console.log(`      After size:  ${afterSource.length.toLocaleString()} bytes`);

  console.log(`[2/3] Parsing AST & extracting graphs using tree-sitter...`);
  const startTime = performance.now();
  const { diff, beforeGraph, afterGraph } = diffFileSource(beforeSource, afterSource, { filename: filePath });
  const duration = (performance.now() - startTime).toFixed(2);

  console.log(`      Parsed and diffed in ${duration}ms`);
  console.log(`      Before Graph: ${beforeGraph.nodes.length} nodes, ${beforeGraph.edges.length} edges`);
  console.log(`      After Graph:  ${afterGraph.nodes.length} nodes, ${afterGraph.edges.length} edges`);

  console.log(`[3/3] Structural Diff Results:`);
  console.log(JSON.stringify(diff, null, 2));

  return { diff, beforeGraph, afterGraph };
}

async function main() {
  console.log('STARTING STRUCTURAL PR ANALYSIS PROOF-OF-CONCEPT\n');

  // Test 1: Real PR on colinhacks/zod #6587 (Complex Compiler TypeScript - Function Added & Call Graph Modification)
  await runRealPROnFile(
    'colinhacks/zod',
    6587,
    'Fix undefined prefault outputs and object keys',
    '0c483c58849fdb6445aea4f54b1bac6b57ab3d22',
    '557e24b6c89030e8046cae080262348317ee0aff',
    'packages/zod/src/v4/core/compile.ts'
  );

  console.log('\n\n');

  // Test 2: Real PR on colinhacks/zod #6587 (Signature Modification)
  await runRealPROnFile(
    'colinhacks/zod',
    6587,
    'Fix undefined prefault outputs and object keys',
    '0c483c58849fdb6445aea4f54b1bac6b57ab3d22',
    '557e24b6c89030e8046cae080262348317ee0aff',
    'packages/zod/src/v4/mini/schemas.ts'
  );

  console.log('\n\n');

  // Test 3: Real PR on honojs/hono #5426 (Lambda adapter TypeScript - Call Expression Modification)
  await runRealPROnFile(
    'honojs/hono',
    5426,
    'fix(lambda-edge): sync content type detection with aws-lambda',
    '28e8572cd265b4da1160ce6cd51919bb70516e2c',
    '262fb539c06c5421b2da03bc0ce6bb7ef64299e4',
    'src/adapter/lambda-edge/handler.ts'
  );
}

main().catch(err => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
