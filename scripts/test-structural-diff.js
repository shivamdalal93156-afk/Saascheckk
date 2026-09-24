import { diffFileSource, extractGraph, diffGraphs } from '../src/structuralDiff.js';

console.log('='.repeat(75));
console.log('UNIT TEST: IMPORTS, CLASSES, METHODS, AND BODY MODIFICATIONS');
console.log('='.repeat(75));

const beforeCode = `
import { add, multiply } from './math';
import { Logger } from './logger';

export class Calculator {
  private logger: Logger;

  constructor() {
    this.logger = new Logger();
  }

  compute(a: number, b: number): number {
    this.logger.log('computing');
    return add(a, b);
  }

  oldHelper(): void {
    console.log('deprecated');
  }
}

export function runProcess(data: string[]): boolean {
  console.log('Starting process');
  return data.length > 0;
}
`;

const afterCode = `
import { add, multiply, divide } from './math';
import { Logger } from './logger';
import { Telemetry } from './telemetry';

export class Calculator {
  private logger: Logger;

  constructor() {
    this.logger = new Logger();
  }

  compute(a: number, b: number): number {
    this.logger.log('computing with telemetry');
    Telemetry.track('compute');
    return multiply(a, add(a, b));
  }

  newFeature(factor: number): number {
    return factor * 2;
  }
}

export function runProcess(data: string[]): boolean {
  console.log('Starting process with telemetry');
  Telemetry.track('process');
  return data.length > 0;
}
`;

const result = diffFileSource(beforeCode, afterCode, { filename: 'Calculator.ts' });

console.log('Extracted Before Graph:');
console.log(JSON.stringify(result.beforeGraph, null, 2));

console.log('\nExtracted After Graph:');
console.log(JSON.stringify(result.afterGraph, null, 2));

console.log('\nMerged Structural Diff Output:');
console.log(JSON.stringify(result.diff, null, 2));
