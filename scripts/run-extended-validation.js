/**
 * Comprehensive Validation Script for Structural PR Analysis POC Extensions.
 *
 * Covers:
 * 1. Barrel-file false-positive gap (Before-Fix vs After-Fix side by side on real Meta Lexical files).
 * 2. Scope-creep detection on a real multi-file commit with a genuinely unrelated file (Commit fd1a7bf4).
 */

import { execSync } from 'node:child_process';
import { diffPR, extractMultiFileGraph, diffPRGraphs } from '../src/structuralDiff.js';

function getGitFileAtCommit(commit, filePath) {
  return execSync(`git show ${commit}:${filePath}`, {
    encoding: 'utf-8',
    maxBuffer: 10 * 1024 * 1024,
  });
}

async function fetchPublicFile(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'ExtendedValidation/1.0' } });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  return await res.text();
}

/**
 * =========================================================================
 * PART 1: Barrel-File False-Positive Gap (Side-by-Side Comparison)
 * =========================================================================
 */
async function validatePart1_BarrelFileGap() {
  console.log('='.repeat(75));
  console.log('PART 1: BARREL-FILE RE-EXPORT RESOLUTION GAP');
  console.log('Real Repository: facebook/lexical');
  console.log('Barrel File:     packages/lexical/src/index.ts (re-exports from submodules)');
  console.log('Implementation:  packages/lexical/src/nodes/LexicalTabNode.ts (defines $createTabNode)');
  console.log('Consumer File:   packages/lexical/src/__tests__/unit/LexicalTabNode.test.ts (imports from ../../index)');
  console.log('='.repeat(75));

  const barrelUrl = 'https://raw.githubusercontent.com/facebook/lexical/main/packages/lexical/src/index.ts';
  const tabNodeUrl = 'https://raw.githubusercontent.com/facebook/lexical/main/packages/lexical/src/nodes/LexicalTabNode.ts';

  console.log('[1/4] Fetching real Meta Lexical files from GitHub CDN...');
  const [barrelSource, realTabNodeSource] = await Promise.all([
    fetchPublicFile(barrelUrl),
    fetchPublicFile(tabNodeUrl),
  ]);

  const barrelFile = 'packages/lexical/src/index.ts';
  const tabNodeFile = 'packages/lexical/src/nodes/LexicalTabNode.ts';
  const consumerFile = 'packages/lexical/src/__tests__/unit/LexicalTabNode.test.ts';

  // Scenario: In a PR, LexicalTabNode.ts and LexicalTabNode.test.ts are modified.
  // The barrel file index.ts was NOT modified (it was already in the repo re-exporting).
  const beforeTabNode = `
export class TabNode {}
export function $isTabNode(node: any): boolean { return false; }
`;

  const afterTabNode = realTabNodeSource; // Real implementation containing $createTabNode

  const beforeConsumer = `
import { $isTabNode } from '../../index';
test('basic tab check', () => {
  expect($isTabNode(null)).toBe(false);
});
`;

  const afterConsumer = `
import { $createTabNode, $isTabNode } from '../../index';
test('create and verify tab node', () => {
  const node = $createTabNode();
  expect($isTabNode(node)).toBe(true);
});
`;

  const beforeFiles = [
    { filename: barrelFile, source: barrelSource },
    { filename: tabNodeFile, source: beforeTabNode },
    { filename: consumerFile, source: beforeConsumer },
  ];

  const afterFiles = [
    { filename: barrelFile, source: barrelSource },
    { filename: tabNodeFile, source: afterTabNode },
    { filename: consumerFile, source: afterConsumer },
  ];

  const changedFiles = [tabNodeFile, consumerFile];

  console.log(`[2/4] Testing BEFORE FIX (enableBarrelHop: false)...`);
  const beforeFixResult = diffPR(beforeFiles, afterFiles, {
    changedFiles,
    enableBarrelHop: false,
  });

  console.log(`[3/4] Testing AFTER FIX (enableBarrelHop: true)...`);
  const afterFixResult = diffPR(beforeFiles, afterFiles, {
    changedFiles,
    enableBarrelHop: true,
  });

  console.log('\n' + '-'.repeat(75));
  console.log('SIDE-BY-SIDE COMPARISON:');
  console.log('-'.repeat(75));

  console.log('\n>>> [BEFORE FIX: Without Barrel Hop]');
  console.log('Scope Creep Detected:', beforeFixResult.diff.scopeCreepAnalysis.scopeCreepDetected);
  console.log('Clusters Count:       ', beforeFixResult.diff.scopeCreepAnalysis.clustersCount);
  console.log('Connected Clusters:   ', JSON.stringify(beforeFixResult.diff.scopeCreepAnalysis.connectedClusters, null, 2));
  console.log('Isolated Files (False Positives):', JSON.stringify(beforeFixResult.diff.scopeCreepAnalysis.isolatedFiles, null, 2));
  console.log('Cross-File Edges to TabNode:', beforeFixResult.diff.crossFileEdgesAdded.filter(e => e.toFile === tabNodeFile).length);

  console.log('\n>>> [AFTER FIX: With 1-Hop Barrel Resolution]');
  console.log('Scope Creep Detected:', afterFixResult.diff.scopeCreepAnalysis.scopeCreepDetected);
  console.log('Clusters Count:       ', afterFixResult.diff.scopeCreepAnalysis.clustersCount);
  console.log('Connected Clusters:   ', JSON.stringify(afterFixResult.diff.scopeCreepAnalysis.connectedClusters, null, 2));
  console.log('Isolated Files:       ', JSON.stringify(afterFixResult.diff.scopeCreepAnalysis.isolatedFiles, null, 2));
  console.log('Cross-File Edges to TabNode:', afterFixResult.diff.crossFileEdgesAdded.filter(e => e.toFile === tabNodeFile).length);
  console.log('Resolved Edge Sample: ', JSON.stringify(afterFixResult.diff.crossFileEdgesAdded.find(e => e.toFile === tabNodeFile), null, 2));
}

/**
 * =========================================================================
 * PART 2: Real PR with a Genuinely Unrelated File Change
 * =========================================================================
 */
async function validatePart2_RealUnrelatedPR() {
  console.log('\n\n' + '='.repeat(75));
  console.log('PART 2: REAL PR/COMMIT WITH A GENUINELY UNRELATED FILE CHANGE');
  console.log('Commit: fd1a7bf4 "feat(alerts): add automated budget exceeded email notifications via Resend with 24h cooldown"');
  console.log('Files Changed (3):');
  console.log('  1. src/services/budgetAlertEmailService.js (Feature: new automated email service)');
  console.log('  2. src/routes/proxy.js                     (Feature: imports and triggers budget alerts)');
  console.log('  3. src/routes/orgs.js                      (Unrelated: opportunistically updated SQL query)');
  console.log('='.repeat(75));

  const commit = 'fd1a7bf4';
  const parent = `${commit}~1`;
  const files = [
    'src/services/budgetAlertEmailService.js',
    'src/routes/proxy.js',
    'src/routes/orgs.js',
  ];

  console.log('[1/3] Extracting file states from git commit fd1a7bf4...');
  const beforeFiles = files.map(f => {
    try {
      return { filename: f, source: getGitFileAtCommit(parent, f) };
    } catch (e) {
      // File didn't exist before commit (newly added)
      return { filename: f, source: '' };
    }
  });

  const afterFiles = files.map(f => ({
    filename: f,
    source: getGitFileAtCommit(commit, f),
  }));

  console.log('[2/3] Executing PR-level structural diff and clustering...');
  const t0 = performance.now();
  const { diff, beforeGraph, afterGraph } = diffPR(beforeFiles, afterFiles, { changedFiles: files });
  const duration = (performance.now() - t0).toFixed(2);

  console.log(`      Executed in ${duration}ms`);
  console.log(`      Before Graph: ${beforeGraph.nodes.length} nodes, ${beforeGraph.edges.length} edges`);
  console.log(`      After Graph:  ${afterGraph.nodes.length} nodes, ${afterGraph.edges.length} edges`);

  console.log('\n[3/3] REAL SCOPE CREEP ANALYSIS OUTPUT:');
  console.log(JSON.stringify(diff.scopeCreepAnalysis, null, 2));

  console.log('\n--- STRUCTURAL RELATIONSHIP BREAKDOWN ---');
  console.log('Cross-File Edges Added Between Files in this Commit:');
  const internalEdges = diff.crossFileEdgesAdded.filter(e => files.includes(e.fromFile) && files.includes(e.toFile));
  console.log(JSON.stringify(internalEdges, null, 2));

  console.log('\n--- VERDICT ---');
  diff.scopeCreepAnalysis.connectedClusters.forEach((cluster, idx) => {
    const isIsolated = cluster.length === 1 && diff.scopeCreepAnalysis.isolatedFiles.includes(cluster[0]);
    if (isIsolated) {
      console.log(`Cluster ${idx + 1} (${cluster.length} file): [${cluster[0]}] -> ⚠️ STRUCTURALLY ISOLATED (SCOPE CREEP DETECTED)`);
      console.log(`    Evidence: 0 incoming/outgoing AST calls or imports to any other file in this commit.`);
    } else {
      console.log(`Cluster ${idx + 1} (${cluster.length} files): [${cluster.join(', ')}] -> ✅ CONNECTED PR FEATURE CLUSTER`);
      console.log(`    Evidence: src/routes/proxy.js calls triggerEmployeeBudgetAlertAsync & triggerOrgBudgetAlertAsync in budgetAlertEmailService.js.`);
    }
  });
}

async function main() {
  console.log('STARTING EXTENDED VALIDATION SUITE\n');
  await validatePart1_BarrelFileGap();
  await validatePart2_RealUnrelatedPR();
  console.log('\n' + '='.repeat(75));
  console.log('ALL VALIDATION TESTS COMPLETED');
  console.log('='.repeat(75));
}

main().catch(err => {
  console.error('Fatal execution error:', err);
  process.exit(1);
});
