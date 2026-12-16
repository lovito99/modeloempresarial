import test from 'node:test'
import assert from 'node:assert/strict'
import { blockReason } from '../../risk-engine/index.js'
import { settle } from '../../execution-engine/demo/index.js'
import { risk, model, botCommand, market } from './config.js'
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
