import { z } from 'zod'
import { DERIV_PERIODS, DerivFeed, DerivError, type Candle } from '../../broker-adapters/deriv/index.js'
import { db, transaction, audit } from './store.js'
import type { Account } from './config.js'

/**
 * Real market data from Deriv's public WebSocket (no account needed), stored in market_candles.
 * A background job keeps every tracked series up to date and backfills it to DEPTH candles.
 */
export const PERIODS = [1, 5, 15, 30, 60] as const
const env = process.env
const DEFAULT_SYMBOLS = (env.DERIV_FEED_SYMBOLS ?? 'frxEURUSD,frxGBPUSD,frxUSDJPY,frxAUDUSD,cryBTCUSD,R_100')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
const DEPTH = Math.min(Math.max(Number(env.DERIV_FEED_DEPTH ?? 5000) || 5000, 500), 20000)
const ENABLED = (env.DERIV_FEED ?? '1') !== '0'
const BUDGET = 30 // requests per sync run: well under Deriv's 220 per minute

const feed = new DerivFeed()

export const symbolParam = z.string().regex(/^[A-Za-z0-9_]{2,30}$/)
const period = z.coerce
  .number()
  .int()
  .refine((n) => DERIV_PERIODS.includes(n))
export const seriesQuery = z.strictObject({
  source: z.enum(['deriv', 'synthetic']).default('deriv'),
  symbol: symbolParam,
  period,
  limit: z.coerce.number().int().min(10).max(5000).default(500),
})
export const trackInput = z.strictObject({ symbol: symbolParam, tracked: z.boolean() })
export const trainInput = z.strictObject({
  symbol: symbolParam,
  period: z.int().refine((n) => DERIV_PERIODS.includes(n)),
  kind: z.enum(['clasificacion', 'econometria']),
  horizon: z.int().min(1).max(20).default(5),
  limit: z.int().min(400).max(20000).default(5000),
})

type Row = { ts: string; open: number; high: number; low: number; close: number }

export async function upsert(symbol: string, p: number, candles: Candle[]) {
  if (!candles.length) return 0
  const r = await db.query(
    `INSERT INTO market_candles(source,symbol,period,ts,open,high,low,close)
 SELECT 'deriv',$1,$2,time,open,high,low,close FROM jsonb_to_recordset($3)
 AS x(time bigint,open float8,high float8,low float8,close float8)
 ON CONFLICT (source,symbol,period,ts) DO UPDATE
 SET open=EXCLUDED.open, high=EXCLUDED.high, low=EXCLUDED.low, close=EXCLUDED.close
 WHERE (market_candles.open,market_candles.high,market_candles.low,market_candles.close)
 IS DISTINCT FROM (EXCLUDED.open,EXCLUDED.high,EXCLUDED.low,EXCLUDED.close)`,
    [symbol, p, JSON.stringify(candles)],
  )
  return r.rowCount ?? 0
}

/** Refreshes the catalogue once a day and marks the default symbols as tracked the first time. */
async function catalogue() {
  const { rows } = await db.query(
    "SELECT count(*)::int n, max(updated) > now() - interval '1 day' AS fresh FROM instruments WHERE source='deriv'",
  )
  if (rows[0].n && rows[0].fresh) return 0
  const list = await feed.symbols()
  await db.query(
    `INSERT INTO instruments(source,symbol,name,market,submarket,pip_size,tracked)
 SELECT 'deriv',underlying_symbol,underlying_symbol_name,market,submarket,pip_size,
        underlying_symbol = ANY($2::text[]) AND $3
 FROM jsonb_to_recordset($1) AS x(underlying_symbol text,underlying_symbol_name text,market text,submarket text,pip_size float8)
 ON CONFLICT (source,symbol) DO UPDATE
 SET name=EXCLUDED.name, market=EXCLUDED.market, submarket=EXCLUDED.submarket, pip_size=EXCLUDED.pip_size, updated=now()`,
    [JSON.stringify(list), DEFAULT_SYMBOLS, rows[0].n === 0],
  )
  return 1
}

let running = false
/** One collection pass. Newest candles first for every series, then older history. */
export async function sync() {
  if (running) return { skipped: true }
  running = true
  let requests = 0,
    stored = 0
  try {
    requests += await catalogue()
    const tracked = (await db.query("SELECT symbol FROM instruments WHERE source='deriv' AND tracked ORDER BY symbol")).rows
    const series = tracked.flatMap((t) => PERIODS.map((p) => ({ symbol: t.symbol as string, period: p })))
    // 1) Forward: catch up from the newest stored candle.
    for (const s of series) {
      if (requests >= BUDGET) break
      const state = await stats(s.symbol, s.period)
      const step = s.period * 60
      if (state.newest && state.newest + 2 * step > Date.now() / 1000) continue // nothing new closed yet
      try {
        requests++
        // Walk forward in pages so a long pause leaves no gap: Deriv returns the latest page otherwise.
        const now = Math.floor(Date.now() / 1000)
        // A closed market can span several pages. Look past the weekend if the cursor stalls.
        const window = state.newest ? { start: state.newest, end: Math.min(now, state.newest + 4900 * step) } : {}
        const candles = await feed.history(s.symbol, s.period, window)
        stored += await upsert(s.symbol, s.period, candles)
        if (state.newest && window.end && window.end < now && requests < BUDGET &&
            !candles.some(c => c.time > state.newest!)) {
          requests++
          stored += await upsert(s.symbol, s.period, await feed.history(s.symbol, s.period))
        }
        await mark(s.symbol, s.period, null)
      } catch (e) {
        await mark(s.symbol, s.period, (e as Error).message)
      }
    }
    // 2) Backfill: page backwards until DEPTH candles or no more history.
    for (const s of series) {
      if (requests >= BUDGET) break
      const state = await stats(s.symbol, s.period)
      if (state.backfilled || !state.oldest) continue
      if (state.count >= DEPTH) {
        await db.query(
          "UPDATE market_series SET backfilled=true WHERE source='deriv' AND symbol=$1 AND period=$2",
          [s.symbol, s.period],
        )
        continue
      }
      try {
        requests++
        const older = (await feed.history(s.symbol, s.period, { end: state.oldest - 1 })).filter((c) => c.time < state.oldest!)
        stored += await upsert(s.symbol, s.period, older)
        await mark(s.symbol, s.period, null, older.length === 0)
      } catch (e) {
        await mark(s.symbol, s.period, (e as Error).message)
      }
    }
    return { requests, stored }
  } finally {
    running = false
  }
}

async function stats(symbol: string, p: number) {
  const { rows } = await db.query(
    `SELECT count(c.ts)::int count, min(c.ts)::bigint oldest, max(c.ts)::bigint newest,
       coalesce(bool_or(s.backfilled), false) backfilled
     FROM (SELECT 1) one
     LEFT JOIN market_candles c ON c.source='deriv' AND c.symbol=$1 AND c.period=$2
     LEFT JOIN market_series s ON s.source='deriv' AND s.symbol=$1 AND s.period=$2`,
    [symbol, p],
  )
  const r = rows[0]
  return {
    count: r.count as number,
    oldest: r.oldest === null ? null : Number(r.oldest),
    newest: r.newest === null ? null : Number(r.newest),
    backfilled: r.backfilled as boolean,
  }
}

export async function mark(symbol: string, p: number, error: string | null, backfilled = false) {
  await db.query(
    `INSERT INTO market_series(source,symbol,period,backfilled,last_sync,last_error)
 VALUES('deriv',$1,$2,$3,now(),$4)
 ON CONFLICT (source,symbol,period) DO UPDATE
 SET last_sync=now(), last_error=EXCLUDED.last_error, backfilled=market_series.backfilled OR EXCLUDED.backfilled`,
    [symbol, p, backfilled, error?.slice(0, 300) ?? null],
  )
}

/** Starts the background collection: first pass now, then every minute. */
export function startCollector(onChange: () => void) {
  if (!ENABLED) return
  const run = () =>
    sync()
      .then((r) => {
        if ('stored' in r && r.stored) onChange()
      })
      .catch((e) => console.error('Deriv feed', (e as Error).message))
  void run()
  setInterval(run, 60000)
}

export async function summary() {
  const series = (
    await db.query(`
SELECT c.source, c.symbol, i.name, i.market, c.period, count(*)::int AS candles,
       min(c.ts)::bigint AS first, max(c.ts)::bigint AS last,
       s.backfilled, s.last_sync, s.last_error, coalesce(i.tracked, false) AS tracked
FROM market_candles c
LEFT JOIN instruments i ON i.source=c.source AND i.symbol=c.symbol
LEFT JOIN market_series s ON s.source=c.source AND s.symbol=c.symbol AND s.period=c.period
GROUP BY c.source, c.symbol, i.name, i.market, c.period, s.backfilled, s.last_sync, s.last_error, i.tracked
ORDER BY c.source, c.symbol, c.period`)
  ).rows.map((r) => ({ ...r, first: Number(r.first), last: Number(r.last) }))
  const size = (await db.query("SELECT pg_size_pretty(pg_total_relation_size('market_candles')) AS size")).rows[0].size
  return { enabled: ENABLED, depth: DEPTH, size, series }
}

export async function instruments() {
  return (
    await db.query(
      "SELECT symbol, name, market, submarket, tracked FROM instruments WHERE source='deriv' ORDER BY market, name",
    )
  ).rows
}

export async function track(symbol: string, tracked: boolean) {
  const r = await db.query("UPDATE instruments SET tracked=$2 WHERE source='deriv' AND symbol=$1", [symbol, tracked])
  if (!r.rowCount) throw new DerivError('Ese activo no está en el catálogo de Deriv')
  await transaction((c) => audit(c, tracked ? 'Recolección de datos activada' : 'Recolección de datos desactivada', { symbol }))
}

export async function series(source: string, symbol: string, p: number, limit: number, end = Math.floor(Date.now()/1000) - p*60) {
  const { rows } = await db.query<Row>(
    `SELECT ts, open, high, low, close FROM (
       SELECT ts, open, high, low, close FROM market_candles
       WHERE source=$1 AND symbol=$2 AND period=$3 AND ts<=$5 ORDER BY ts DESC LIMIT $4) t ORDER BY ts`,
    [source, symbol, p, limit, end],
  )
  return rows.map((r) => ({ time: Number(r.ts), open: r.open, high: r.high, low: r.low, close: r.close }))
}

/** Trains on stored real candles and records the run in model_runs. */
export async function train(
  input: z.infer<typeof trainInput>,
  a: Pick<Account, 'settings'>,
  ml: (path: string, body: object, timeout?: number) => Promise<any>,
  stored?: Candle[],
) {
  const candles = stored ?? await series('deriv', input.symbol, input.period, input.limit)
  if (candles.length < 400)
    throw new DerivError(`Hay ${candles.length} velas guardadas de ${input.symbol}; se necesitan al menos 400. Espera la recolección.`)
  const { enabled, trees, depth, threshold } = a.settings
  const config =
    input.kind === 'clasificacion' ? { enabled, trees, depth, threshold, consecutive: true } : { horizon: input.horizon, test: 120, refit: 20 }
  if (stored) {
    const previous = await db.query(
      `SELECT id, at, samples, metrics, result FROM model_runs WHERE source='deriv'
       AND symbol=$1 AND period=$2 AND kind=$3 AND samples=$4 AND last_ts=$5 AND first_ts=$6 AND config=$7
       ORDER BY at DESC LIMIT 1`,
      [input.symbol, input.period, input.kind, candles.length, candles.at(-1)!.time, candles[0].time, config],
    )
    if (previous.rowCount) return previous.rows[0]
  }
  const path = input.kind === 'clasificacion' ? '/analyze_series' : '/econometrics_series'
  const result = await ml(path, { symbol: input.symbol, period: input.period, candles, ...config }, 120000)
  const metrics =
    input.kind === 'clasificacion'
      ? {
          accuracy: result.accuracy,
          baseline: result.baseline,
          validation: result.validation,
          models: Object.fromEntries(result.models.map((m: { name: string; accuracy: number }) => [m.name, m.accuracy])),
          signal: result.side,
          confidence: result.confidence,
        }
      : {
          model: result.selected,
          volatility: result.best_volatility,
          mae: result.backtest?.mae ?? null,
          rmse: result.backtest?.rmse ?? null,
          directional_accuracy: result.backtest?.directional_accuracy ?? null,
          baseline: result.backtest?.baseline ?? null,
          direction: result.direction,
          horizon_return: result.horizon_return,
        }
  const run = await transaction(async (c) => {
    const row = await c.query(
      `INSERT INTO model_runs(kind,source,symbol,period,samples,first_ts,last_ts,config,metrics,result)
 VALUES($1,'deriv',$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id, at`,
      [input.kind, input.symbol, input.period, candles.length, candles[0].time, candles.at(-1)!.time, config, metrics, result],
    )
    await audit(c, 'Modelo entrenado con datos reales', {
      id: row.rows[0].id,
      kind: input.kind,
      symbol: input.symbol,
      period: input.period,
      samples: candles.length,
      ...metrics,
    })
    return row.rows[0]
  })
  return { id: run.id, at: run.at, samples: candles.length, metrics, result }
}

export async function runs() {
  return (
    await db.query(
      'SELECT id, at, kind, source, symbol, period, samples, first_ts, last_ts, config, metrics FROM model_runs ORDER BY id DESC LIMIT 50',
    )
  ).rows.map((r) => ({ ...r, first_ts: Number(r.first_ts), last_ts: Number(r.last_ts) }))
}

// Obtain closed prices for a newly selected market, including assets outside the collector list.
export async function recent(symbol: string, period: number, limit: number) {
  let bars = await series('deriv', symbol, period, limit)
  if (ENABLED && (bars.length < 400 || bars.at(-1)!.time + 120 * period <= Date.now()/1000)) {
    try {
      const fresh = await feed.history(symbol, period, { count: limit + 2 })
      await upsert(symbol, period, fresh)
      await mark(symbol, period, null)
      bars = await series('deriv', symbol, period, limit)
    } catch (e) {
      await mark(symbol, period, (e as Error).message)
      if (bars.length < 400) throw e
    }
  }
  return bars
}

// Open OHLC belongs to the chart only. Backtests and training read the closed rows from PostgreSQL.
export async function chartWindow(symbol: string, period: number, update: boolean) {
  const limit = update ? 5 : 5000
  const stored = await series('deriv', symbol, period, limit)
  const previous = stored.at(-1)?.time ?? 0
  try {
    const missing = Math.floor((Date.now()/1000 - previous)/(period*60))
    const count = update ? 8 : stored.length < 400 ? 5000 : Math.min(5000,Math.max(8,missing+2))
    const { closed, current } = await feed.chart(symbol, period, count)
    if (!current && !closed.length && !stored.length) throw new DerivError('Deriv no tiene velas para este intervalo.')
    if (closed.length && (closed.at(-1)!.time > previous || !update)) {
      await upsert(symbol, period, closed)
      await mark(symbol, period, null)
      return { candles: await series('deriv', symbol, period, limit), current }
    }
    return { candles: stored, current }
  } catch (e) {
    if (!stored.length) throw e
    return { candles: stored, current: null, warning: 'Sin cotización en vivo. Se muestra el historial guardado.' }
  }
}
