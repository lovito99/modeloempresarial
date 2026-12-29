import { z } from 'zod'
import { demoId, derivCandles, DerivError, required } from './deriv.js'
import { mark, series, upsert } from './marketdata.js'
import { audit, db, transaction } from './store.js'
import { ml } from './engine.js'

export const simulationInput = derivCandles.extend({
  stake: z.number().min(0.01).max(1000),
  payout: z.number().positive().max(1),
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

const fields = 'id, created, symbol, period, symbols, stake, payout, first_ts, last_ts, training, tested, skipped, metrics'

export async function simulations(symbol: string, period: number) {
  const { rows } = await db.query(
    `SELECT ${fields} FROM deriv_simulations
     WHERE account_id=$1 AND symbol=$2 AND period=$3 ORDER BY id DESC LIMIT 30`,
    [await demoId(), symbol, period],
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
  const result = await ml('/workshop_series', { ...input, times, closes }, 60000)
  const { training, tested, skipped, metrics, predictions } = result
  return transaction(async (client) => {
    const saved = await client.query(
      `INSERT INTO deriv_simulations
       (account_id,symbol,period,symbols,stake,payout,first_ts,last_ts,training,tested,skipped,metrics,predictions)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${fields}`,
      [account, symbol, period, symbols, stake, payout, times[0], times.at(-1), training, tested, skipped,
       JSON.stringify(metrics), JSON.stringify(predictions)],
    )
    await audit(client, 'Simulación histórica de Deriv guardada', { id: saved.rows[0].id, symbol, period, tested })
    return saved.rows[0]
  })
}
