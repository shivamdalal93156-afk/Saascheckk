/**
 * Runner Script for Cross-File Structural PR Analysis POC.
 *
 * Verifies:
 * 1. Real multi-file commit from our own repository (commit 429c286e).
 * 2. Real multi-file PR from public repository (honojs/hono PR #5426).
 * 3. Direct Scope-Creep Experiment (connected multi-file changes vs isolated unrelated change).
 * 4. Runtime cost & neighbor resolution benchmark.
 */

import { execSync } from 'node:child_process';
import { diffPR, extractMultiFileGraph, diffPRGraphs, analyzeScopeCreep } from '../src/structuralDiff.js';

function getGitFileAtCommit(commit, filePath) {
  return execSync(`git show ${commit}:${filePath}`, {
    encoding: 'utf-8',
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function fetchPublicFile(repo, sha, filePath) {
  const url = `https://raw.githubusercontent.com/${repo}/${sha}/${filePath}`;
  const res = await fetch(url, { headers: { 'User-Agent': 'CrossFilePOC/1.0' } });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  return await res.text();
}

async function runTest1_OurRepo() {
  console.log('='.repeat(75));
  console.log('TEST 1: REAL MULTI-FILE PR/COMMIT IN OUR REPO (Commit 429c286e)');
  console.log('Commit: 429c286e "feat(digest): replace legacy waste_ledger report with real prompt_logs weekly spend summary"');
  console.log('Boundary: src/routes/orgs.js <---> src/services/weeklyDigestService.js');
  console.log('='.repeat(75));

  const commit = '429c286e';
  const parent = `${commit}~1`;
  const files = ['src/routes/orgs.js', 'src/services/weeklyDigestService.js'];

  const beforeFiles = files.map(f => ({
    filename: f,
    source: getGitFileAtCommit(parent, f),
  }));

  const afterFiles = files.map(f => ({
    filename: f,
    source: getGitFileAtCommit(commit, f),
  }));

  const t0 = performance.now();
  const { diff, beforeGraph, afterGraph } = diffPR(beforeFiles, afterFiles, { changedFiles: files });
  const t1 = performance.now();

  console.log(`Execution time: ${(t1 - t0).toFixed(2)}ms`);
  console.log(`Before Graph: ${beforeGraph.nodes.length} nodes, ${beforeGraph.edges.length} edges`);
  console.log(`After Graph:  ${afterGraph.nodes.length} nodes, ${afterGraph.edges.length} edges`);

  console.log('\n--- CROSS-FILE EDGES ADDED ---');
  console.log(JSON.stringify(diff.crossFileEdgesAdded, null, 2));

  console.log('\n--- CROSS-FILE EDGES REMOVED ---');
  console.log(JSON.stringify(diff.crossFileEdgesRemoved, null, 2));

  console.log('\n--- NODES ADDED / REMOVED ACROSS PR ---');
  console.log('Nodes Added:', JSON.stringify(diff.nodesAdded, null, 2));
  console.log('Nodes Removed:', JSON.stringify(diff.nodesRemoved, null, 2));

  console.log('\n--- SCOPE CREEP ANALYSIS ---');
  console.log(JSON.stringify(diff.scopeCreepAnalysis, null, 2));

  return diff;
}

async function runTest2_PublicRepo() {
  console.log('\n\n' + '='.repeat(75));
  console.log('TEST 2: REAL PUBLIC MULTI-FILE TS PR (honojs/hono PR #5426)');
  console.log('PR: "fix(lambda-edge): sync content type detection with aws-lambda"');
  console.log('Boundary: src/adapter/lambda-edge/handler.test.ts <---> src/adapter/lambda-edge/handler.ts');
  console.log('='.repeat(75));

  const repo = 'honojs/hono';
  const baseSha = '28e8572cd265b4da1160ce6cd51919bb70516e2c';
  const headSha = '262fb539c06c5421b2da03bc0ce6bb7ef64299e4';
  const files = [
    'src/adapter/lambda-edge/handler.ts',
    'src/adapter/lambda-edge/handler.test.ts',
  ];

  const beforeFiles = await Promise.all(files.map(async f => ({
    filename: f,
    source: await fetchPublicFile(repo, baseSha, f),
  })));

  const afterFiles = await Promise.all(files.map(async f => ({
    filename: f,
    source: await fetchPublicFile(repo, headSha, f),
  })));

  const t0 = performance.now();
  const { diff, beforeGraph, afterGraph } = diffPR(beforeFiles, afterFiles, { changedFiles: files });
  const t1 = performance.now();

  console.log(`Execution time: ${(t1 - t0).toFixed(2)}ms`);
  console.log(`Before Graph: ${beforeGraph.nodes.length} nodes, ${beforeGraph.edges.length} edges`);
  console.log(`After Graph:  ${afterGraph.nodes.length} nodes, ${afterGraph.edges.length} edges`);

  console.log('\n--- CROSS-FILE EDGES (TEST CALLING IMPLEMENTATION) ---');
  const crossCalls = afterGraph.edges.filter(e => e.isCrossFile && e.type === 'calls');
  console.log(JSON.stringify(crossCalls.slice(0, 4), null, 2));

  console.log('\n--- MODIFIED FUNCTIONS ---');
  console.log(JSON.stringify(diff.modified, null, 2));

  console.log('\n--- SCOPE CREEP ANALYSIS ---');
  console.log(JSON.stringify(diff.scopeCreepAnalysis, null, 2));

  return diff;
}

async function runTest3_ScopeCreepExperiment() {
  console.log('\n\n' + '='.repeat(75));
  console.log('TEST 3: SCOPE-CREEP DETECTION EXPERIMENT');
  console.log('Scenario: 3 changed files in one PR:');
  console.log('  1. src/routes/checkout.ts (adds /checkout route -> calls processPayment)');
  console.log('  2. src/services/paymentService.ts (adds processPayment)');
  console.log('  3. src/theme/unrelatedColors.ts (modifies theme color palette - 0 connections)');
  console.log('='.repeat(75));

  const beforeFiles = [
    {
      filename: 'src/routes/checkout.ts',
      source: `
import express from 'express';
export const checkoutRouter = express.Router();
checkoutRouter.get('/cart', (req, res) => res.json({ items: [] }));
`
    },
    {
      filename: 'src/services/paymentService.ts',
      source: `
export function validateCard(card: string): boolean {
  return card.length === 16;
}
`
    },
    {
      filename: 'src/theme/unrelatedColors.ts',
      source: `
export const themeColors = {
  primary: '#0055ff',
  background: '#ffffff'
};
`
    }
  ];

  const afterFiles = [
    {
      filename: 'src/routes/checkout.ts',
      source: `
import express from 'express';
import { processPayment } from '../services/paymentService';

export const checkoutRouter = express.Router();
checkoutRouter.get('/cart', (req, res) => res.json({ items: [] }));

checkoutRouter.post('/checkout', async (req, res) => {
  const result = await processPayment(req.body.amount);
  return res.json(result);
});
`
    },
    {
      filename: 'src/services/paymentService.ts',
      source: `
export function validateCard(card: string): boolean {
  return card.length === 16;
}

export async function processPayment(amount: number): Promise<{ success: boolean }> {
  console.log('Processing charge:', amount);
  return { success: true };
}
`
    },
    {
      filename: 'src/theme/unrelatedColors.ts',
      source: `
export const themeColors = {
  primary: '#0066cc',
  background: '#0a0a0a',
  accent: '#ff007f'
};

export function getBorderColor(): string {
  return '#333333';
}
`
    }
  ];

  const changedFiles = afterFiles.map(f => f.filename);

  const t0 = performance.now();
  const { diff, beforeGraph, afterGraph } = diffPR(beforeFiles, afterFiles, { changedFiles });
  const t1 = performance.now();

  console.log(`Execution time: ${(t1 - t0).toFixed(2)}ms`);

  console.log('\n--- CROSS-FILE EDGES ADDED ---');
  console.log(JSON.stringify(diff.crossFileEdgesAdded, null, 2));

  console.log('\n--- SCOPE CREEP ANALYSIS OUTPUT ---');
  console.log(JSON.stringify(diff.scopeCreepAnalysis, null, 2));

  console.log('\n--- DETECTED COMPONENTS BREAKDOWN ---');
  diff.scopeCreepAnalysis.connectedClusters.forEach((cluster, idx) => {
    const isIsolated = cluster.length === 1 && diff.scopeCreepAnalysis.isolatedFiles.includes(cluster[0]);
    console.log(`  Cluster ${idx + 1} (${cluster.length} file${cluster.length > 1 ? 's' : ''}): [${cluster.join(', ')}] -> ${isIsolated ? '⚠️ STRUCTURALLY ISOLATED (SCOPE CREEP)' : '✅ CONNECTED PR CHANGE'}`);
  });

  return diff;
}

async function main() {
  console.log('STARTING EXTENDED CROSS-FILE STRUCTURAL PR ANALYSIS POC\n');
  await runTest1_OurRepo();
  await runTest2_PublicRepo();
  await runTest3_ScopeCreepExperiment();
  console.log('\n' + '='.repeat(75));
  console.log('ALL TESTS COMPLETED SUCCESSFULLY');
  console.log('='.repeat(75));
}

main().catch(err => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
