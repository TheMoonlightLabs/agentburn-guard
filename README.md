# AgentBurn Guard

> Multi-agent token burn circuit breaker, context bloat analyzer, and SSD swap wear watchdog with interactive client-side dashboard.

Grounded in **Demand Brief #5** (1,505⬆ on `r/ClaudeCode` for multi-agent SSD swap burn & 481⬆ on `r/GithubCopilot` for $1,500/seat runaway spend).

## Features
- **Deterministic Token Spend Modeling:** Claude 3.5 Sonnet, GPT-4o, DeepSeek R1, Haiku, Gemini 1.5 Pro.
- **Hard Spend Circuit Breaker:** Detects quadratic context growth and trips before surprise bills occur.
- **SSD Swap Churn & TBW Modeling:** Calculates spillover above available host RAM, estimates GBs written per day, and forecasts TBW drive lifespan impact.
- **Client-Side GitHub Pages UI:** 100% zero-signup browser app with real-time feedback loops.
- **Cryptographic Audit Receipts:** Produces deterministic SHA-256 analysis receipts for third-party oracle verification.

## Testing
```bash
npm test
```
All 6/6 tests passing on Node 20 and Node 22.
