import test from 'node:test'
import assert from 'node:assert/strict'
import { blockReason } from '../../risk-engine/index.js'
import { riskReport } from '../../risk-engine/report.js'
import { filterReason } from '../../risk-engine/filters.js'
import { settle } from '../../execution-engine/demo/index.js'
import { risk, model, botCommand, market, order, budget } from './config.js'
const limits = { stake: 10, maxOpen: 2, maxLoss: 50, exposure: 5 }
const account = { open: 1, balance: 1000, daily: -30, reserved: 10 }
test('Evalúa la pérdida potencial incluyendo operaciones pendientes', () => {
  assert.equal(blockReason(limits, account, false), null)
  for (const change of [{ daily: -31 }, { open: 2 }, { balance: 300 }]) {
    assert.ok(blockReason(limits, { ...account, ...change }, false))
  }
  assert.ok(blockReason(limits, account, true))
})
test('Liquida ambos sentidos y los empates', () => {
  const order = { entry: 1, stake: 10 }
  assert.equal(settle({ ...order, side: 'BUY' }, 2), 8)
  assert.equal(settle({ ...order, side: 'SELL' }, 0.5), 8)
  assert.equal(settle({ ...order, side: 'SELL' }, 1), -10)
  assert.throws(() => settle({ ...order, side: 'SELL' }, NaN))
})
test('Rechaza parámetros ilegales', () => {
  assert.equal(risk.safeParse({ ...limits, stake: -10 }).success, false)
  assert.equal(model.safeParse({ enabled: [], depth: 3, trees: 70, threshold: 0.5 }).success, false)
})

test('Solo se inicia el bot con una selección explícita del simulador local', () => {
  const start = { action: 'start', market: { symbol: 'EUR/USD', period: 5 } }
  assert.equal(botCommand.safeParse({ ...start, account: 'local' }).success, true)
  for (const account of ['real', 'demo', 'iqoption', 'PRACTICE', undefined]) {
    assert.equal(botCommand.safeParse({ ...start, account }).success, false)
  }
  assert.equal(market.safeParse({ ...start.market, account: 'iqoption' }).success, false)
  assert.equal(botCommand.safeParse({ ...start, account: 'local', broker: 'iqoption' }).success, false)
  assert.equal(botCommand.safeParse({ action: 'kill' }).success, true)
})

test('Aplica el presupuesto diario, semanal y mensual', () => {
  const base = { ...account, daily: 0, weekly: 0, monthly: 0 }
  const budgeted = { ...limits, dailyTarget: 40, weeklyLoss: 100, monthlyBudget: 300 }
  assert.equal(blockReason(budgeted, base, false), null)
  assert.equal(blockReason(budgeted, { ...base, daily: 40 }, false), 'Objetivo diario alcanzado')
  assert.equal(blockReason(budgeted, { ...base, weekly: -81 }, false), 'Límite de pérdida semanal')
  assert.equal(blockReason(budgeted, { ...base, monthly: -281 }, false), 'Presupuesto mensual agotado')
  // Zero disables a rule.
  assert.equal(blockReason({ ...limits, weeklyLoss: 0 }, { ...base, weekly: -1e6 }, false), null)
  assert.equal(budget.safeParse({ dailyTarget: -1, weeklyLoss: 0, monthlyBudget: 0 }).success, false)
})
test('Calcula rachas, caída máxima y Kelly', () => {
  const t = (profit: number, i: number) => ({ profit, stake: 10, started: i })
  const trades = [8, 8, -10, -10, -10, 8].map(t)
  const r = riskReport(trades, limits, { ...account, daily: 0 }, 0.8)
  assert.equal(r.trades, 6)
  assert.equal(r.winRate, 0.5)
  assert.equal(r.maxDrawdown, 30)
  assert.equal(r.worstStreak, 3)
  assert.equal(r.streak, 1)
  assert.equal(r.kelly, 0.5 - 0.5 / 0.8)
  assert.equal(r.suggestedStake, 0)
  assert.equal(r.profitFactor, 0.8)
  assert.equal(riskReport([], limits, account).trades, 0)
})
test('Las órdenes manuales exigen el simulador local', () => {
  const o = { market: { symbol: 'EUR/USD', period: 5 }, side: 'BUY', stake: 10 }
  assert.equal(order.safeParse({ ...o, account: 'local' }).success, true)
  assert.equal(order.safeParse({ ...o, account: 'real' }).success, false)
  assert.equal(order.safeParse(o).success, false)
  assert.equal(order.safeParse({ ...o, account: 'local', side: 'HOLD' }).success, false)
})

test('Los filtros de skills solo dejan entrar a favor del escáner', () => {
  const on = { scanner: true, rsi: true }
  assert.equal(filterReason(undefined, 'BUY', undefined), null)
  assert.equal(filterReason({ scanner: false, rsi: false }, 'BUY', { score: -80, rsi: 90 }), null)
  assert.equal(filterReason(on, 'BUY', { score: 40, rsi: 60 }), null)
  assert.match(filterReason(on, 'BUY', { score: -10, rsi: 60 })!, /no confirma/)
  assert.match(filterReason(on, 'BUY', { score: 40, rsi: 75 })!, /RSI/)
  assert.equal(filterReason(on, 'SELL', { score: -40, rsi: 45 }), null)
  assert.match(filterReason(on, 'SELL', { score: -40, rsi: 25 })!, /RSI/)
  assert.match(filterReason(on, 'SELL', undefined)!, /sin datos/)
})
