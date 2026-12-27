#!/usr/bin/env node
import {
  evaluateAgentTrajectory,
  estimateSwapDiskImpact,
  buildAuditReceipt,
  MODEL_PRICING
} from '../src/index.mjs';

const args = process.argv.slice(2);

function printHelp() {
  console.log(`
AgentBurn Guard v0.1.0 — Multi-Agent Swap Watchdog & Spend Circuit Breaker

Usage:
  agentburn check-cost --turns <n> --model <model> [--max-cost <usd>]
  agentburn check-swap --agents <count> --ram-per-agent <gb> --host-ram <gb>
  agentburn models

Options:
  --help        Show this help message
`);
}

if (args.length === 0 || args.includes('--help')) {
  printHelp();
  process.exit(0);
}

const command = args[0];

if (command === 'models') {
  console.log('Supported Models & Baseline Rates:');
  for (const [model, p] of Object.entries(MODEL_PRICING)) {
    console.log(`- ${model}: $${p.inputPer1M}/M in, $${p.outputPer1M}/M out (limit: ${p.contextLimit.toLocaleString()} tok)`);
  }
} else if (command === 'check-swap') {
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? parseFloat(args[idx + 1]) : null;
  };
  const agents = getArg('--agents') || 4;
  const ramPerAgent = getArg('--ram-per-agent') || 2.5;
  const hostRam = getArg('--host-ram') || 16.0;

  const res = estimateSwapDiskImpact(agents, ramPerAgent, hostRam);
  const receipt = buildAuditReceipt(res);

  console.log('=== AGENT SWAP & SSD WEAR EVALUATION ===');
  console.log(`Active Agents:            ${res.agentCount}`);
  console.log(`Total Agent RAM Demand:   ${res.totalAgentRamDemandGb} GB`);
  console.log(`Available Host RAM:       ${res.availableRamForAgentsGb} GB`);
  console.log(`Swap Spillover:           ${res.swapSpilloverGb} GB`);
  console.log(`Thrashing Active:         ${res.isThrashing ? 'YES (HIGH CHURN)' : 'NO (SAFE)'}`);
  console.log(`Est. Swap Written / Day:  ${res.totalSwapWrittenGbPerDay} GB`);
  console.log(`Monthly TBW Consumption:  ${res.monthlyTbwPercentage}% of 600 TBW Drive`);
  console.log(`Risk Level:               ${res.riskLevel}`);
  console.log(`Recommendation:           ${res.recommendation}`);
  console.log(`Audit Receipt SHA-256:    ${receipt.sha256}`);
} else if (command === 'check-cost') {
  const getArg = (flag) => {
    const idx = args.indexOf(flag);
    return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
  };
  const turnsCount = parseInt(getArg('--turns') || '10', 10);
  const model = getArg('--model') || 'claude-3-5-sonnet';
  const maxCost = parseFloat(getArg('--max-cost') || '5.0');

  // Synthetic standard escalating trajectory
  const turns = [];
  let currentTokens = 10000;
  for (let i = 0; i < turnsCount; i++) {
    turns.push({
      model,
      inputTokens: currentTokens,
      outputTokens: 1500
    });
    currentTokens = Math.round(currentTokens * 1.25);
  }

  const res = evaluateAgentTrajectory(turns, { maxCostUsd: maxCost });
  const receipt = buildAuditReceipt(res);

  console.log('=== MULTI-AGENT TOKEN BURN CIRCUIT BREAKER ===');
  console.log(`Model:                    ${model}`);
  console.log(`Evaluated Turns:          ${res.totalTurns}`);
  console.log(`Cumulative Cost:          $${res.cumulativeCostUsd}`);
  console.log(`Circuit Breaker Tripped:  ${res.circuitBreakerTripped ? 'YES' : 'NO'}`);
  if (res.circuitBreakerTripped) {
    console.log(`Trip Reason:              ${res.tripReason}`);
  }
  console.log(`Quadratic Context Bloat:  ${res.quadraticBloatDetected ? 'ALERT' : 'NORMAL'}`);
  console.log(`Audit Receipt SHA-256:    ${receipt.sha256}`);
} else {
  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exit(1);
}
