import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateTokenCost,
  evaluateAgentTrajectory,
  estimateSwapDiskImpact,
  buildAuditReceipt,
  MODEL_PRICING
} from '../src/index.mjs';

test('calculateTokenCost calculates standard pricing accurately', () => {
  const cost = calculateTokenCost('claude-3-5-sonnet', 100000, 20000);
  // input: 100k / 1M * 3 = 0.3
  // output: 20k / 1M * 15 = 0.3
  assert.equal(cost.inputCost, 0.3);
  assert.equal(cost.outputCost, 0.3);
  assert.equal(cost.totalCost, 0.6);
});

test('evaluateAgentTrajectory detects cost runaway and trips circuit breaker', () => {
  const turns = [
    { model: 'claude-3-5-sonnet', inputTokens: 50000, outputTokens: 2000 },
    { model: 'claude-3-5-sonnet', inputTokens: 100000, outputTokens: 4000 },
    { model: 'claude-3-5-sonnet', inputTokens: 180000, outputTokens: 8000 }
  ];

  const evalResult = evaluateAgentTrajectory(turns, { maxCostUsd: 0.5 });
  assert.equal(evalResult.totalTurns, 3);
  assert.equal(evalResult.circuitBreakerTripped, true);
  assert.match(evalResult.tripReason, /Cost threshold exceeded/);
});

test('evaluateAgentTrajectory identifies quadratic context bloat', () => {
  const bloatTurns = [
    { model: 'claude-3-5-sonnet', inputTokens: 10000, outputTokens: 1000 },
    { model: 'claude-3-5-sonnet', inputTokens: 20000, outputTokens: 1000 }, // 2.0x
    { model: 'claude-3-5-sonnet', inputTokens: 40000, outputTokens: 1000 }, // 2.0x
    { model: 'claude-3-5-sonnet', inputTokens: 80000, outputTokens: 1000 }  // 2.0x
  ];

  const result = evaluateAgentTrajectory(bloatTurns, { maxCostUsd: 100 });
  assert.equal(result.highContextBloatTurns, 3);
  assert.equal(result.quadraticBloatDetected, true);
});

test('estimateSwapDiskImpact calculates swap overflow and SSD TBW wear', () => {
  // 6 parallel agents using 3GB each = 18GB on a 16GB host (with 2.4GB reserve = 13.6GB available -> 4.4GB overflow)
  const impact = estimateSwapDiskImpact(6, 3.0, 16.0, 8);
  assert.equal(impact.isThrashing, true);
  assert.ok(impact.swapSpilloverGb > 0);
  assert.ok(impact.totalSwapWrittenGbPerDay > 0);
  assert.ok(impact.monthlyTbwPercentage > 0);
  assert.match(impact.recommendation, /Reduce active parallel agents/);
});

test('estimateSwapDiskImpact reports safe status when within RAM capacity', () => {
  // 2 agents using 2GB each = 4GB on a 32GB host
  const safe = estimateSwapDiskImpact(2, 2.0, 32.0, 8);
  assert.equal(safe.isThrashing, false);
  assert.equal(safe.swapSpilloverGb, 0);
  assert.equal(safe.riskLevel, 'LOW');
});

test('buildAuditReceipt generates valid SHA-256 hash', () => {
  const receipt = buildAuditReceipt({ testKey: 'agentburn-val', runs: 5 });
  assert.ok(receipt.sha256);
  assert.equal(receipt.sha256.length, 64);
  assert.ok(receipt.timestamp);
});
