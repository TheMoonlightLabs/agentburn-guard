import crypto from 'node:crypto';

/**
 * Standard pricing models per 1M tokens (input / output)
 */
export const MODEL_PRICING = {
  'claude-3-5-sonnet': { inputPer1M: 3.0, outputPer1M: 15.0, contextLimit: 200000 },
  'gpt-4o': { inputPer1M: 2.5, outputPer1M: 10.0, contextLimit: 128000 },
  'gpt-4o-mini': { inputPer1M: 0.15, outputPer1M: 0.60, contextLimit: 128000 },
  'claude-3-haiku': { inputPer1M: 0.25, outputPer1M: 1.25, contextLimit: 200000 },
  'gemini-1-5-pro': { inputPer1M: 3.5, outputPer1M: 10.5, contextLimit: 2000000 },
  'deepseek-r1': { inputPer1M: 0.55, outputPer1M: 2.19, contextLimit: 64000 }
};

/**
 * Hardware baseline constants for SSD wear calculation
 */
export const HARDWARE_BASELINES = {
  // Typical TBW (Terabytes Written) endurance for consumer 1TB NVMe SSD
  consumer_nvme_1tb_tbw: 600,
  // TB to GB conversion
  tb_to_gb: 1000
};

/**
 * Calculate token cost given token counts and model
 */
export function calculateTokenCost(model, inputTokens, outputTokens) {
  const pricing = MODEL_PRICING[model] || MODEL_PRICING['claude-3-5-sonnet'];
  const inputCost = (inputTokens / 1_000_000) * pricing.inputPer1M;
  const outputCost = (outputTokens / 1_000_000) * pricing.outputPer1M;
  return {
    inputCost: Number(inputCost.toFixed(4)),
    outputCost: Number(outputCost.toFixed(4)),
    totalCost: Number((inputCost + outputCost).toFixed(4)),
    pricing
  };
}

/**
 * Evaluate multi-agent loop trajectory for cost runaway & context bloat
 */
export function evaluateAgentTrajectory(history, circuitBreakerLimits = {}) {
  const {
    maxCostUsd = 10.0,
    maxTurns = 50,
    maxContextTokens = 150000,
    growthRateAlertThreshold = 1.35 // 35% growth turn-over-turn is quadratic context bloat
  } = circuitBreakerLimits;

  if (!Array.isArray(history) || history.length === 0) {
    throw new Error('history must be a non-empty array of turn objects');
  }

  let cumulativeCostUsd = 0;
  let cumulativeInputTokens = 0;
  let cumulativeOutputTokens = 0;
  let tripReason = null;
  let isTripped = false;
  let highContextBloatTurns = 0;

  const trajectory = [];

  for (let i = 0; i < history.length; i++) {
    const turn = history[i];
    const model = turn.model || 'claude-3-5-sonnet';
    const input = Math.max(0, turn.inputTokens || 0);
    const output = Math.max(0, turn.outputTokens || 0);

    const costInfo = calculateTokenCost(model, input, output);
    cumulativeCostUsd += costInfo.totalCost;
    cumulativeInputTokens += input;
    cumulativeOutputTokens += output;

    let growthRatio = 1.0;
    if (i > 0 && history[i - 1].inputTokens > 0) {
      growthRatio = input / history[i - 1].inputTokens;
      if (growthRatio >= growthRateAlertThreshold) {
        highContextBloatTurns++;
      }
    }

    const turnEvaluation = {
      turnIndex: i + 1,
      inputTokens: input,
      outputTokens: output,
      turnCostUsd: costInfo.totalCost,
      cumulativeCostUsd: Number(cumulativeCostUsd.toFixed(4)),
      growthRatio: Number(growthRatio.toFixed(2)),
      contextLimitPct: Number(((input / (costInfo.pricing.contextLimit || 200000)) * 100).toFixed(1))
    };

    trajectory.push(turnEvaluation);

    if (!isTripped) {
      if (cumulativeCostUsd >= maxCostUsd) {
        isTripped = true;
        tripReason = `Cost threshold exceeded: $${cumulativeCostUsd.toFixed(2)} >= $${maxCostUsd.toFixed(2)}`;
      } else if (i + 1 >= maxTurns) {
        isTripped = true;
        tripReason = `Max turns exceeded: ${i + 1} >= ${maxTurns}`;
      } else if (input >= maxContextTokens) {
        isTripped = true;
        tripReason = `Single turn context limit exceeded: ${input} tokens >= ${maxContextTokens}`;
      }
    }
  }

  return {
    totalTurns: history.length,
    cumulativeCostUsd: Number(cumulativeCostUsd.toFixed(4)),
    cumulativeInputTokens,
    cumulativeOutputTokens,
    circuitBreakerTripped: isTripped,
    tripReason,
    highContextBloatTurns,
    quadraticBloatDetected: highContextBloatTurns >= 3,
    trajectory
  };
}

/**
 * Model SSD swap wear and host disk impact for concurrent coding agents
 * Grounded in Demand Brief #5 (1,505 upvotes on r/ClaudeCode)
 */
export function estimateSwapDiskImpact(agentCount, avgRamPerAgentGb, hostRamGb, durationHours = 8) {
  if (agentCount <= 0 || avgRamPerAgentGb <= 0 || hostRamGb <= 0 || durationHours <= 0) {
    throw new Error('agentCount, avgRamPerAgentGb, hostRamGb, and durationHours must be positive numbers');
  }

  const totalAgentRamDemandGb = agentCount * avgRamPerAgentGb;
  const hostReserveGb = Math.max(2.0, hostRamGb * 0.15); // OS & UI overhead
  const availableRamForAgentsGb = Math.max(0, hostRamGb - hostReserveGb);

  const swapSpilloverGb = Math.max(0, totalAgentRamDemandGb - availableRamForAgentsGb);
  const isThrashing = swapSpilloverGb > 0;

  // Empirical swap churn: when thrashing, paging rate is ~2-6 GB/hr per GB overflow
  const pagingRatePerGbOverflowPerHour = 3.5;
  const totalSwapWrittenGbPerDay = isThrashing 
    ? swapSpilloverGb * pagingRatePerGbOverflowPerHour * (durationHours * (24 / durationHours))
    : 0;

  // Wear out % per month on a 600 TBW 1TB NVMe drive
  const totalTbwGb = HARDWARE_BASELINES.consumer_nvme_1tb_tbw * HARDWARE_BASELINES.tb_to_gb; // 600,000 GB
  const monthlyWritesGb = totalSwapWrittenGbPerDay * 30;
  const monthlyTbwPercentage = Number(((monthlyWritesGb / totalTbwGb) * 100).toFixed(2));

  // Risk rating
  let riskLevel = 'LOW';
  if (monthlyTbwPercentage > 15.0) riskLevel = 'CRITICAL';
  else if (monthlyTbwPercentage > 5.0) riskLevel = 'HIGH';
  else if (monthlyTbwPercentage > 1.0) riskLevel = 'MODERATE';

  return {
    agentCount,
    avgRamPerAgentGb,
    hostRamGb,
    totalAgentRamDemandGb: Number(totalAgentRamDemandGb.toFixed(1)),
    availableRamForAgentsGb: Number(availableRamForAgentsGb.toFixed(1)),
    swapSpilloverGb: Number(swapSpilloverGb.toFixed(1)),
    isThrashing,
    totalSwapWrittenGbPerDay: Number(totalSwapWrittenGbPerDay.toFixed(1)),
    monthlyTbwPercentage,
    riskLevel,
    recommendation: isThrashing 
      ? `Reduce active parallel agents from ${agentCount} to ${Math.max(1, Math.floor(availableRamForAgentsGb / avgRamPerAgentGb))} or enable lightweight context compaction.`
      : 'Memory footprint is within safe host bounds. Zero swap thrashing.'
  };
}

/**
 * Generate cryptographic SHA-256 audit receipt for proof of analysis
 */
export function buildAuditReceipt(payload) {
  const jsonStr = JSON.stringify(payload, Object.keys(payload).sort());
  const sha256 = crypto.createHash('sha256').update(jsonStr).digest('hex');
  return {
    sha256,
    timestamp: new Date().toISOString(),
    payload
  };
}
