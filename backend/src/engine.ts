import type { Account, Market, Series } from './config.js'
import { db, transaction, audit, portfolio, saveCandles } from './store.js'
import { blockReason } from '../../risk-engine/index.js'
import { filterReason, type ScanReading } from '../../risk-engine/filters.js'
import { settle } from '../../execution-engine/demo/index.js'
import { z } from 'zod'

export const now = () => Math.floor(Date.now() / 1000)
const result = z.object({
  side: z.enum(['BUY', 'SELL', 'HOLD']),
  confidence: z.number().min(0).max(100),
  accuracy: z.number().min(0).max(100),
  models: z.array(
    z.object({ name: z.string(), side: z.string(), confidence: z.number(), accuracy: z.number() }),
  ),
  candles: z
    .array(
      z.object({
        time: z.int(),
        open: z.number().positive(),
        close: z.number().positive(),
        high: z.number().positive(),
        low: z.number().positive(),
        volume: z.int(),
      }),
    )
    .length(240),
})
/** An error whose message is safe to show: the ML engine's account of an external source. */
export class SourceError extends Error {}
export async function ml(path: string, body: object = {}, timeout = 20000) {
  const res = await fetch((process.env.ML_URL ?? 'http://localhost:8000') + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(timeout),
    body: JSON.stringify(body),
  })
  if (res.status === 502) {
    const detail = await res.json().then((d) => d?.detail, () => null)
    throw new SourceError(typeof detail === 'string' ? detail : 'Fuente externa no disponible')
  }
  if (res.status === 422) throw new SourceError('Revisa los parámetros proporcionados')
  if (!res.ok) throw Error('Motor ML no disponible')
  return res.json()
}
export async function predict(path: string, a: Account, m: Market, at: number, timeout = 20000) {
  return ml(path, { ...a.settings, ...m, epoch: a.epoch, now: at }, timeout)
}
// Chart Scanner snapshot, shared by every request within the same minute.
let scanCache: { key: string; value: Promise<unknown> } | undefined
export function scan(a: Account, time = now()) {
  const at = Math.floor(time / 60) * 60
  const key = JSON.stringify([a.epoch, at])
  if (scanCache?.key !== key) {
    const value = ml('/scan', { symbol: 'EUR/USD', period: 1, epoch: a.epoch, now: at })
    // Forget only this attempt: a newer minute may already have replaced it.
    value.catch(() => {
      if (scanCache?.value === value) scanCache = undefined
    })
    scanCache = { key, value }
  }
  return scanCache.value
}

let alertMinute = 0
/** Price Alerts: compare active alerts with the last closed one-minute price. */
export async function checkAlerts() {
  const minute = Math.floor(now() / 60)
  if (minute === alertMinute) return false
  const { rows } = await db.query('SELECT * FROM alerts WHERE triggered_at IS NULL')
  alertMinute = minute
  if (!rows.length) return false
  const a = (await db.query<Account>('SELECT * FROM account')).rows[0]
  const quotes: Record<string, { price: number }> = await ml('/quotes', {
    symbol: 'EUR/USD',
    period: 1,
    epoch: a.epoch,
    now: now(),
  })
  let fired = false
  for (const alert of rows) {
    const price = quotes[alert.symbol]?.price
    if (!price || (alert.condition === 'above' ? price < alert.price : price > alert.price)) continue
    await transaction(async (c) => {
      const change = await c.query(
        'UPDATE alerts SET triggered_at=now(),triggered_price=$1 WHERE id=$2 AND triggered_at IS NULL',
        [price, alert.id],
      )
      if (change.rowCount)
        await audit(c, 'Alerta de precio', {
          id: alert.id,
          symbol: alert.symbol,
          condition: alert.condition,
          target: alert.price,
          price,
        })
    })
    fired = true
  }
  return fired
}
const cache = new Map<string, Promise<z.infer<typeof result>>>()
export function analyze(a: Account, m: Market, time = now(), refresh = false) {
  const at = Math.floor(time / (m.period * 60)) * m.period * 60
  const key = JSON.stringify([a.epoch, a.settings, m.symbol, m.period, at])
  if (refresh || !cache.has(key)) {
    if (cache.size >= 40) cache.delete(cache.keys().next().value!)
    cache.set(
      key,
      predict('/analyze', a, m, at)
        .then((data) => {
          const out = result.parse(data)
          const last = out.candles.at(-1)!
          if (last.time !== at - m.period * 60 || Math.abs(last.close / last.open - 1) > 0.05)
            throw Error('Vela anómala')
          return out
        })
        .catch((e) => {
          cache.delete(key)
          throw e
        }),
    )
  }
  return cache.get(key)!
}

const adf = z.object({ statistic: z.number(), p_value: z.number(), stationary: z.boolean() })
const meanModel = z.object({
  family: z.string(),
  series: z.enum(['returns', 'log_price']),
  order: z.array(z.int()).length(3),
  aic: z.number(),
  bic: z.number(),
})
const study = z.object({
  symbol: z.string(),
  period: z.int(),
  observations: z.int(),
  last: z.number().positive(),
  stationarity: z.object({ log_price: adf, returns: adf }),
  models: z.array(meanModel).min(1),
  selected: meanModel,
  volatility: z.array(z.object({ name: z.string(), aic: z.number(), bic: z.number() })).min(1),
  best_volatility: z.string(),
  diagnostics: z.object({
    ljung_box_mean: z.number(),
    arch_lm: z.number(),
    ljung_box_garch: z.number(),
  }),
  backtest: z
    .object({
      observations: z.int(),
      refit: z.int(),
      mae: z.number(),
      rmse: z.number(),
      directional_accuracy: z.number(),
      up_rate: z.number(),
      baseline: z.number(),
      beats_baseline: z.boolean(),
      predictions: z.array(z.object({ time: z.int(), actual: z.number(), predicted: z.number() })),
    })
    .nullable(),
  history: z.array(z.object({ time: z.int(), close: z.number().positive() })),
  forecast: z.array(
    z.object({
      time: z.int(),
      log_return: z.number(),
      volatility: z.number(),
      price: z.number().positive(),
      lower: z.number().positive(),
      upper: z.number().positive(),
      up_probability: z.number().min(0).max(1),
    }),
  ),
  horizon_return: z.number(),
  direction: z.enum(['ALCISTA', 'BAJISTA', 'NEUTRAL']),
})
const studies = new Map<string, Promise<z.infer<typeof study>>>()
// The ARIMA grid takes a few seconds, so each study is computed once per closed candle.
export function econometrics(a: Account, m: Series, time = now()) {
  const at = Math.floor(time / (m.period * 60)) * m.period * 60
  const key = JSON.stringify([a.epoch, m.symbol, m.period, m.horizon, at])
  if (!studies.has(key)) {
    if (studies.size >= 20) studies.delete(studies.keys().next().value!)
    studies.set(
      key,
      predict('/econometrics', a, m, at, 60000)
        .then((data) => study.parse(data))
        .catch((e) => {
          studies.delete(key)
          throw e
        }),
    )
  }
  return studies.get(key)!
}

export async function stopOnError() {
  await transaction(async (c, a) => {
    if (a.bot) {
      a.bot = null
      a.stopped = true
      await audit(c, 'Parada automática por fallo de conexión o datos')
    }
  })
}

export async function tick() {
  const { rows } = await db.query(
    'SELECT * FROM trades WHERE profit IS NULL AND expiry<=$1 ORDER BY expiry',
    [now()],
  )
  for (const order of rows) {
    const a = (await db.query<Account>('SELECT * FROM account')).rows[0]
    const data = await analyze(a, order, order.expiry)
    const price = data.candles.at(-1)!.close
    await transaction(async (c) => {
      const profit = settle(order, price)
      const change = await c.query('UPDATE trades SET profit=$1 WHERE id=$2 AND profit IS NULL', [
        profit,
        order.id,
      ])
      if (change.rowCount) await audit(c, 'Operación cerrada', { id: order.id, price, profit })
    })
  }
  const a = (await db.query<Account>('SELECT * FROM account')).rows[0]
  const m = a.bot
  if (!m || a.stopped) return rows.length > 0
  const health = await fetch((process.env.ML_URL ?? 'http://localhost:8000') + '/health', {
    signal: AbortSignal.timeout(5000),
  })
  if (!health.ok) throw Error('Motor ML desconectado')
  if (m.last + m.period * 60 > now()) return rows.length > 0
  const data = await analyze(a, m)
  const last = data.candles.at(-1)!
  const start = last.time + m.period * 60
  // Read before the transaction: the scan is an ML call and must not hold the account lock.
  const filters = a.settings.filters
  const reading =
    (filters?.scanner || filters?.rsi) && data.side !== 'HOLD'
      ? ((await scan(a)) as (ScanReading & Market)[]).find(
          (r) => r.symbol === m.symbol && r.period === m.period,
        )
      : undefined
  await transaction(async (c, current) => {
    const bot = current.bot
    if (
      !bot ||
      current.stopped ||
      JSON.stringify(bot) !== JSON.stringify(m) ||
      JSON.stringify(current.settings) !== JSON.stringify(a.settings)
    )
      return
    bot.last = start
    await saveCandles(c, bot, data.candles)
    const reason = blockReason(current.settings, await portfolio(c), current.stopped)
    const details = { ...bot, side: data.side, confidence: data.confidence, accuracy: data.accuracy }
    if (data.accuracy < 30) {
      current.bot = null
      current.stopped = true
      return audit(c, 'Parada automática por baja precisión', details)
    }
    if (reason || data.side === 'HOLD') return audit(c, reason ?? 'Sin entrada · HOLD', details)
    if (now() - start > 15) return audit(c, 'Señal caducada', details)
    const filter = filterReason(current.settings.filters, data.side, reading)
    if (filter) return audit(c, filter, { ...details, scan: reading })
    const insert = await c.query(
      `INSERT INTO trades(symbol,period,side,stake,entry,started,expiry,source)
 VALUES($1,$2,$3,$4,$5,$6,$7,'bot') ON CONFLICT DO NOTHING`,
      [m.symbol, m.period, data.side, a.settings.stake, last.close, start, start + m.period * 60],
    )
    await audit(c, insert.rowCount ? 'Operación local simulada abierta' : 'Señal ya procesada', details)
  })
  return true
}
