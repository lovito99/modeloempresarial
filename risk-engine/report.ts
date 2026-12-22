import type { Limits, Portfolio } from './index.js'

export type ClosedTrade = { profit: number; stake: number; started: number }
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

/** Risk Manager: performance and limit usage from closed trades in chronological order. */
export function riskReport(trades: ClosedTrade[], limits: Limits, p: Portfolio, payout = 0.8) {
  const wins = trades.filter((t) => t.profit > 0)
  const losses = trades.filter((t) => t.profit <= 0)
  const sum = (list: ClosedTrade[]) => list.reduce((s, t) => s + t.profit, 0)
  let equity = 0,
    peak = 0,
    drawdown = 0,
    streak = 0,
    worst = 0
  for (const t of trades) {
    equity += t.profit
    peak = Math.max(peak, equity)
    drawdown = Math.max(drawdown, peak - equity)
    streak = t.profit > 0 ? Math.max(streak, 0) + 1 : Math.min(streak, 0) - 1
    worst = Math.min(worst, streak)
  }
  const rate = trades.length ? wins.length / trades.length : 0
  // Kelly fraction for a fixed-payout bet: f* = p - (1 - p) / b. Negative means no edge.
  const kelly = trades.length ? rate - (1 - rate) / payout : 0
  const ratio = (used: number, limit: number) => (limit > 0 ? round(Math.max(used, 0) / limit, 4) : null)
  return {
    trades: trades.length,
    wins: wins.length,
    winRate: round(rate, 4),
    breakEven: round(1 / (1 + payout), 4),
    averageWin: wins.length ? round(sum(wins) / wins.length) : 0,
    averageLoss: losses.length ? round(sum(losses) / losses.length) : 0,
    expectancy: trades.length ? round(sum(trades) / trades.length) : 0,
    profitFactor: losses.length && sum(losses) ? round(sum(wins) / -sum(losses)) : null,
    maxDrawdown: round(drawdown),
    streak,
    worstStreak: -worst,
    kelly: round(kelly, 4),
    // Half Kelly, never above the exposure limit. Zero without a measured edge.
    suggestedStake: round(
      Math.min(Math.max(kelly / 2, 0) * p.balance, (p.balance * limits.exposure) / 100),
    ),
    usage: {
      daily: ratio(-(p.daily - p.reserved), limits.maxLoss),
      open: ratio(p.open, limits.maxOpen),
      exposure: ratio(p.reserved, (p.balance * limits.exposure) / 100),
      weekly: limits.weeklyLoss ? ratio(-((p.weekly ?? 0) - p.reserved), limits.weeklyLoss) : null,
      monthly: limits.monthlyBudget
        ? ratio(-((p.monthly ?? 0) - p.reserved), limits.monthlyBudget)
        : null,
      target: limits.dailyTarget ? ratio(p.daily, limits.dailyTarget) : null,
    },
  }
}
