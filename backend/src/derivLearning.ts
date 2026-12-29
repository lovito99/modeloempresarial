import type { Express } from 'express'
import { db, type Client } from './store.js'
import { derivCandles, DerivError } from './deriv.js'
import { replay, series as study, strategy, training, type Config } from './config.js'
import { ml, now } from './engine.js'
import { train, recent, series } from './marketdata.js'

type Market = { symbol: string; period: number }
type Profile = Market & { settings: Config }
const windowSize = 1800

export async function migrateLearning() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS deriv_learning (
      id int PRIMARY KEY CHECK(id=1), settings jsonb NOT NULL, symbol text NOT NULL, period int NOT NULL
    );
    INSERT INTO deriv_learning SELECT 1,settings-'filters','frxEURUSD',1 FROM account WHERE id=1 ON CONFLICT DO NOTHING;
    CREATE TABLE IF NOT EXISTS deriv_predictions (
      symbol text NOT NULL, period int NOT NULL, ts bigint NOT NULL, run_id int NOT NULL REFERENCES model_runs,
      issued_at timestamptz NOT NULL DEFAULT now(), side text NOT NULL, confidence float8 NOT NULL,
      actual text, evaluated_at timestamptz, PRIMARY KEY(symbol,period,ts)
    );
    CREATE INDEX IF NOT EXISTS deriv_pending ON deriv_predictions(symbol,period,ts) WHERE actual IS NULL;
    CREATE TABLE IF NOT EXISTS deriv_alerts (
      id serial PRIMARY KEY, symbol text NOT NULL, condition text NOT NULL CHECK(condition IN ('above','below')),
      price float8 NOT NULL CHECK(price>0), created timestamptz NOT NULL DEFAULT now(),
      triggered_at timestamptz, triggered_price float8
    );
    CREATE TABLE IF NOT EXISTS deriv_research (
      id serial PRIMARY KEY, created timestamptz NOT NULL DEFAULT now(), kind text NOT NULL,
      config jsonb NOT NULL, result jsonb NOT NULL
    );`)
}

export async function profile(): Promise<Profile> {
  return (await db.query('SELECT symbol,period,settings FROM deriv_learning WHERE id=1')).rows[0]
}

// Compare only with the immediately following closed bar, using preprocessing/labels.py's neutral band.
export async function evaluate(connection: Pick<Client, 'query'> = db) {
  await connection.query(`UPDATE deriv_predictions p SET evaluated_at=now(), actual=CASE
    WHEN n.close/c.close-1 > (c.high-c.low)/c.close*0.08 THEN 'BUY'
    WHEN n.close/c.close-1 < -(c.high-c.low)/c.close*0.08 THEN 'SELL' ELSE 'HOLD' END
    FROM market_candles c JOIN market_candles n ON n.source=c.source AND n.symbol=c.symbol
      AND n.period=c.period AND n.ts=c.ts+c.period*60
    WHERE p.actual IS NULL AND c.source='deriv' AND c.symbol=p.symbol AND c.period=p.period
      AND c.ts=p.ts AND n.ts+n.period*60<=extract(epoch FROM now())`)
}

export async function recordPrediction(
  {
    symbol,
    period,
    last,
    runId,
    side,
    confidence,
  }: Market & { last: number; runId: number; side: string; confidence: number },
  connection: Pick<Client, 'query'> = db,
) {
  // Keep the first forecast. Refreshes and manual refits cannot rewrite a live prediction.
  await connection.query(
    `INSERT INTO deriv_predictions(symbol,period,ts,run_id,side,confidence)
    SELECT $1::text,$2::int,$3::bigint,$4::int,$5::text,$6::float8
    WHERE extract(epoch FROM clock_timestamp()) >= $3::bigint+$2::int*60
      AND extract(epoch FROM clock_timestamp()) < $3::bigint+$2::int*120
    ON CONFLICT DO NOTHING`,
    [symbol, period, last, runId, side, confidence],
  )
}

async function calculate({ symbol, period }: Market, settings: Config, horizon?: number) {
  const candles = await recent(symbol, period, windowSize)
  if (!horizon && candles.length < 400) {
    return { unavailable: `Hay ${candles.length} velas cerradas. La IA necesita al menos 400 para este intervalo.` }
  }
  const kind = horizon ? 'econometria' : 'clasificacion'
  const run = await train(
    { symbol, period, kind, horizon: horizon ?? 5, limit: windowSize },
    { settings },
    ml,
    candles,
  )
  if (horizon) return run.result
  const { last, side, confidence } = run.result
  await recordPrediction({ symbol, period, last, runId: run.id, side, confidence })
  await evaluate()
  const live = (
    await db.query(
      `SELECT count(actual)::int total,
    count(*) FILTER(WHERE side=actual)::int correct,
    count(*) FILTER(WHERE side<>'HOLD' AND actual IS NOT NULL)::int directional,
    count(*) FILTER(WHERE side=actual AND side<>'HOLD')::int hits
    FROM deriv_predictions WHERE symbol=$1 AND period=$2`,
      [symbol, period],
    )
  ).rows[0]
  const history = (
    await db.query(
      `SELECT run_id,issued_at,side,confidence,actual,
      to_timestamp(ts+120*period) AS target FROM deriv_predictions
      WHERE symbol=$1 AND period=$2 ORDER BY ts DESC LIMIT 20`,
      [symbol, period],
    )
  ).rows
  return {
    ...run.result,
    history,
    runId: run.id,
    live,
    stale: last + period * 120 <= now(),
    candles: candles.slice(-240),
  }
}

const pending = new Map<string, Promise<any>>()
function learn(m: Market, settings: Config, horizon?: number) {
  const { trees, depth, enabled, threshold } = settings
  const key = JSON.stringify([m.symbol, m.period, trees, depth, enabled, threshold, horizon])
  const task = pending.get(key) ?? calculate(m, settings, horizon).finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}

export async function learnActive() {
  const active = await profile()
  return (await learn(active, active.settings)).runId
}

async function scan() {
  const groups = (
    await db.query<Market>(`SELECT symbol,period FROM market_candles
    WHERE source='deriv' GROUP BY symbol,period HAVING count(*)>=400 ORDER BY max(ts) DESC,symbol,period LIMIT 60`)
  ).rows
  const batches = await Promise.all(
    groups.map(async (m) => ({ ...m, candles: await series('deriv', m.symbol, m.period, 400) })),
  )
  return batches.length ? ml('/scan_series', batches, 45000) : []
}

async function research(kind: string, config: object, result: object) {
  await db.query('INSERT INTO deriv_research(kind,config,result) VALUES($1,$2,$3)', [kind, config, result])
  return result
}

export function registerLearning(app: Express, broadcast: () => void) {
  let selection = 0
  app.post('/api/deriv/learn', async (req, res) => {
    const m = derivCandles.parse(req.body)
    const request = ++selection
    const result = await learn(m, (await profile()).settings)
    if (request === selection)
      await db.query('UPDATE deriv_learning SET symbol=$1,period=$2 WHERE id=1 AND (symbol,period)<>($1,$2)', [
        m.symbol,
        m.period,
      ])
    res.json(result)
  })
  app.get('/api/deriv/analysis', async (req, res) => {
    res.json(await learn(derivCandles.parse(req.query), (await profile()).settings))
  })
  app.post('/api/deriv/train', async (req, res) => {
    const { config, ...m } = training.extend(derivCandles.shape).parse(req.body)
    const result = await learn(m, { ...(await profile()).settings, ...config })
    if (result.unavailable) throw new DerivError(result.unavailable)
    await db.query('UPDATE deriv_learning SET settings=settings || $1::jsonb WHERE id=1', [config])
    broadcast()
    res.json(result)
  })
  app.get('/api/deriv/econometrics', async (req, res) => {
    const { horizon, ...m } = study.extend(derivCandles.shape).parse(req.query)
    res.json(await learn(m, (await profile()).settings, horizon))
  })
  app.get('/api/deriv/scan', async (_req, res) => {
    res.json(await scan())
  })
  app.post('/api/deriv/backtest', async (req, res) => {
    const input = strategy.extend(derivCandles.shape).parse(req.body)
    const candles = await recent(input.symbol, input.period, windowSize)
    if (candles.length < input.size + 400)
      throw new DerivError('Faltan velas para el período de prueba seleccionado.')
    const config = { ...(await profile()).settings, ...input }
    const result = await ml('/backtest_series', { ...config, candles }, 120000)
    res.json(await research('backtest', { ...config, last: candles.at(-1)!.time }, result))
  })
  app.post('/api/deriv/replay', async (req, res) => {
    const { symbol, period, at, horizon } = replay.extend(derivCandles.shape).parse(req.body)
    const step = period * 60
    const cut = Math.floor(at / step) * step
    const past = await series('deriv', symbol, period, windowSize, cut - step)
    const future = await series(
      'deriv',
      symbol,
      period,
      horizon,
      Math.min(now() - step, cut + (horizon - 1) * step),
    )
    if (
      past.length < 400 ||
      past.at(-1)!.time !== cut - step ||
      future.length !== horizon ||
      future.some((c, i) => c.time !== cut + i * step)
    )
      throw new DerivError('Faltan velas en ese intervalo. Elige otra fecha o un horizonte menor.')
    const config = { ...(await profile()).settings, symbol, period }
    const prediction = await ml('/analyze_series', { ...config, candles: past }, 120000)
    const entry = past.at(-1)!.close
    const change = future[0].close / entry - 1
    const outcome = {
      won: prediction.side === 'HOLD' ? null : prediction.side === 'BUY' ? change > 0 : change < 0,
      next_change: change,
      horizon_change: future.at(-1)!.close / entry - 1,
    }
    res.json(
      await research(
        'replay',
        { ...config, at: cut, horizon },
        { ...prediction, at: cut, entry, candles: past.slice(-240), future, outcome },
      ),
    )
  })
}
