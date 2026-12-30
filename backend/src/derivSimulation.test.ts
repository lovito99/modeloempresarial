import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replayInput } from './derivSimulation.js'

const times = Array.from({ length: 400 }, (_, i) => 1700000100 + i * 900)
const input = {
  symbol: 'frxAUDCAD', period: 15, scenario: 1, stake: 1, payout: 0.82, times,
  closes: { frxAUDCAD: times.map(() => 0.94), frxEURUSD: times.map(() => 1.1) },
}

test('a replay needs aligned historical windows and cannot select an account or place an order', () => {
  assert.equal(replayInput.safeParse(input).success, true)
  for (const change of [
    { scenario: 0 }, { account: 'local' }, { confirm: true }, { side: 'BUY' }, { payout: 82 },
    { times: times.slice(1) }, { times: times.map(t => t + 1) }, { times: [...times].reverse() },
    { times: times.map(t => t + 1800000000) }, { symbol: 'frxGBPUSD' },
    { closes: { ...input.closes, frxAUDCAD: input.closes.frxAUDCAD.slice(1) } },
  ]) assert.equal(replayInput.safeParse({ ...input, ...change }).success, false)
})
