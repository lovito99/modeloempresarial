import { z } from 'zod'
import { demoId, derivCandles, derivSymbol, DerivError, required } from './deriv.js'
import { mark, series, upsert } from './marketdata.js'
import { audit, db, transaction } from './store.js'
import { ml } from './engine.js'

export const simulationInput = derivCandles.extend({
  stake: z.number().min(0.01).max(1000),
  payout: z.number().positive().max(1),
})

// Replay archived closes without mixing them into the live market feed.
export const replayInput = simulationInput.extend({
  scenario: z.int().positive(),
  times: z.array(z.int().positive()).min(400).max(1800),
  closes: z.record(derivSymbol, z.array(z.number().positive()).min(400).max(1800)),
}).refine(({ symbol, period, times, closes }) => {
  const prices = Object.values(closes)
  const step = period * 60
  return Object.hasOwn(closes, symbol) && prices.length >= 2 && prices.length <= 4 &&
    prices.every(series => series.length === times.length) &&
    times.every((t, i) => t % step === 0 && (!i || t > times[i-1])) &&
    times.at(-1)! + step <= Date.now() / 1000
})

/** Persist closed DEMO candles even if this asset is not tracked by the public feed. */
export async function capture(symbol: string, period: number, count = 240) {
  try {
    const bars = await required().candles(symbol, period, count + 2)
    if (!bars.length) throw new DerivError('Deriv no devolvió velas cerradas para este activo')
    await upsert(symbol, period, bars)
    await mark(symbol, period, null)
    return bars.at(-1)!.time
  } catch (error) {
    if (error instanceof DerivError) await mark(symbol, period, error.message)
    throw error
  }
}

export async function chart(symbol: string, period: number) {
  await capture(symbol, period)
  return series('deriv', symbol, period, 240)
}

const fields = 'id, created, symbol, period, symbols, stake, payout, first_ts, last_ts, training, tested, skipped, metrics, scenario, test_ts, change_pct'

export async function simulations(filter?: z.infer<typeof derivCandles>) {
  const { rows } = await db.query(
    `SELECT ${fields} FROM deriv_simulations
     WHERE account_id=$1 AND ($2::text IS NULL OR (symbol=$2 AND period=$3)) ORDER BY id DESC`,
    [await demoId(), filter?.symbol, filter?.period],
  )
  return rows
}

export async function simulationDetail(id: number) {
  const { rows } = await db.query(
    `SELECT ${fields}, predictions FROM deriv_simulations WHERE account_id=$1 AND id=$2`,
    [await demoId(), id],
  )
  return rows[0]
}

export async function simulate(input: z.infer<typeof simulationInput>) {
  const account = await demoId()
  const { symbol, period, stake, payout } = input
  const group = symbol.startsWith('frx')
    ? ['frxEURUSD', 'frxGBPUSD', 'frxUSDJPY', 'frxAUDUSD']
    : ['R_100', 'R_50']
  const symbols = [...new Set([symbol, ...group])].slice(0, 4)
  const latest = await Promise.all(symbols.map(s => capture(s, period, 2200)))
  // Every column must refer to the same UTC instants. Never fill gaps with synthetic prices.
  const { rows } = await db.query<{ ts: string; prices: Record<string, number> }>(
    `SELECT ts, jsonb_object_agg(symbol,close) AS prices FROM market_candles
     WHERE source='deriv' AND symbol=ANY($1::text[]) AND period=$2 AND ts<=$3
     GROUP BY ts HAVING count(*)=$4 ORDER BY ts DESC LIMIT 1800`,
    [symbols, period, Math.min(...latest), symbols.length],
  )
  if (rows.length < 400) throw new DerivError(`Hay ${rows.length} velas comunes. Se necesitan al menos 400 para el panel.`)
  rows.reverse()
  const times = rows.map(r => Number(r.ts))
  const closes = Object.fromEntries(symbols.map(s => [s, rows.map(r => r.prices[s])]))
  return runSimulation(account, { ...input, times, closes })
}

export async function replaySimulation(input: z.infer<typeof replayInput>) {
  return runSimulation(await demoId(), input)
}

async function runSimulation(account: string, input: z.infer<typeof simulationInput> & {
  times: number[]; closes: Record<string, number[]>; scenario?: number
}) {
  const { symbol, period, stake, payout, times, closes, scenario } = input
  const symbols = Object.keys(closes)
  const { training, tested, skipped, metrics, predictions } = await ml(
    '/workshop_series', { symbol, period, stake, payout, times, closes }, 60000,
  )
  const change = 100 * Math.expm1(predictions.reduce((sum: number, p: { Observado: number }) => sum + p.Observado, 0) / 10000)
  return transaction(async (client) => {
    const key = [account, symbol, period, symbols, stake, payout, times[0], times.at(-1), scenario]
    if (scenario) {
      const previous = await client.query(
        `SELECT ${fields} FROM deriv_simulations WHERE account_id=$1 AND symbol=$2 AND period=$3
          AND symbols=$4 AND stake=$5 AND payout=$6 AND first_ts=$7 AND last_ts=$8 AND scenario=$9`, key,
      )
      if (previous.rowCount) return previous.rows[0]
    }
    const saved = await client.query(
      `INSERT INTO deriv_simulations
       (account_id,symbol,period,symbols,stake,payout,first_ts,last_ts,scenario,test_ts,change_pct,training,tested,skipped,metrics,predictions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING ${fields}`,
      [...key, times[training], change, training, tested, skipped, JSON.stringify(metrics), JSON.stringify(predictions)],
    )
    await audit(client, 'Simulación histórica de Deriv guardada', { id: saved.rows[0].id, symbol, period, tested, scenario })
    return saved.rows[0]
  })
}
