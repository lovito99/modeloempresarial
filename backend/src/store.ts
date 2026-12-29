import { DERIV_PERIODS } from '../../broker-adapters/deriv/index.js'
import { timeZone } from './env.js'
import pg from 'pg'
import type { Account, Market } from './config.js'
import type { Portfolio } from '../../risk-engine/index.js'
pg.types.setTypeParser(1700, Number)
export const db = new pg.Pool({ connectionTimeoutMillis: 5000 })
db.on('error', (err) => console.error('PostgreSQL', err.message))
export type Client = pg.PoolClient
export async function transaction<T>(fn: (client: Client, account: Account) => Promise<T>) {
  const c = await db.connect()
  try {
    await c.query('BEGIN')
    const account = (await c.query<Account>('SELECT * FROM account WHERE id=1 FOR UPDATE')).rows[0]
    const value = await fn(c, account)
    await c.query('UPDATE account SET settings=$1,bot=$2,stopped=$3 WHERE id=1', [
      account.settings,
      account.bot,
      account.stopped,
    ])
    await c.query('COMMIT')
    return value
  } catch (e) {
    await c.query('ROLLBACK')
    throw e
  } finally {
    c.release()
  }
}
export async function audit(c: Client, event: string, details: object = {}) {
  await c.query('INSERT INTO audit(event,details) VALUES ($1,$2)', [event, details])
}
// Idempotent schema changes for volumes created by an older init.sql.
export async function migrate() {
  await db.query(`
ALTER TABLE trades ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'bot';
UPDATE trades SET source='sample' WHERE sample AND source<>'sample';
-- Manual orders may share a candle with the bot; the bot still opens one trade per candle.
ALTER TABLE trades DROP CONSTRAINT IF EXISTS trades_symbol_period_started_key;
CREATE UNIQUE INDEX IF NOT EXISTS trades_bot_candle ON trades(symbol,period,started) WHERE source='bot';
CREATE TABLE IF NOT EXISTS alerts (
  id serial PRIMARY KEY, symbol text NOT NULL,
  condition text NOT NULL CHECK (condition IN ('above','below')),
  price double precision NOT NULL CHECK (price>0),
  created timestamptz DEFAULT now() NOT NULL,
  triggered_at timestamptz, triggered_price double precision
);`)
  await db.query(SCHEMA_V2)
}

/**
 * Market data v2: one candle table for every source, an instrument catalogue, the collection
 * state of each series and the history of model runs. Idempotent; the old `candles` table is
 * moved into `market_candles` once and replaced by a compatible view.
 */
export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS market_candles (
  source text NOT NULL CHECK (source IN ('synthetic','deriv')),
  symbol text NOT NULL,
  period int NOT NULL CONSTRAINT market_candles_period_v3 CHECK (period IN (${DERIV_PERIODS.join(',')})),
  ts bigint NOT NULL,
  open double precision NOT NULL, high double precision NOT NULL,
  low double precision NOT NULL, close double precision NOT NULL,
  volume int,
  PRIMARY KEY (source, symbol, period, ts)
);
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_constraint WHERE conrelid='market_candles'::regclass AND conname='market_candles_period_check') THEN
    ALTER TABLE market_candles DROP CONSTRAINT market_candles_period_check,
      ADD CONSTRAINT market_candles_period_v3 CHECK (period IN (${DERIV_PERIODS.join(',')}));
  END IF;
  IF EXISTS (SELECT FROM pg_class WHERE relname='candles' AND relkind='r') THEN
    INSERT INTO market_candles(source,symbol,period,ts,open,high,low,close,volume)
    SELECT 'synthetic',symbol,period,ts,open,high,low,close,volume FROM candles
    WHERE open IS NOT NULL AND high IS NOT NULL AND low IS NOT NULL AND close IS NOT NULL
    ON CONFLICT DO NOTHING;
    DROP TABLE candles;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_class WHERE relname='candles') THEN
    CREATE VIEW candles AS
      SELECT symbol, period, ts, open, high, low, close, volume FROM market_candles WHERE source='synthetic';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS instruments (
  source text NOT NULL,
  symbol text NOT NULL,
  name text NOT NULL,
  market text NOT NULL,
  submarket text,
  pip_size double precision,
  tracked boolean NOT NULL DEFAULT false,
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source, symbol)
);
CREATE TABLE IF NOT EXISTS market_series (
  source text NOT NULL,
  symbol text NOT NULL,
  period int NOT NULL,
  backfilled boolean NOT NULL DEFAULT false,
  last_sync timestamptz,
  last_error text,
  PRIMARY KEY (source, symbol, period)
);
CREATE TABLE IF NOT EXISTS model_runs (
  id serial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  kind text NOT NULL CHECK (kind IN ('clasificacion','econometria')),
  source text NOT NULL,
  symbol text NOT NULL,
  period int NOT NULL,
  samples int NOT NULL,
  first_ts bigint NOT NULL,
  last_ts bigint NOT NULL,
  config jsonb NOT NULL,
  metrics jsonb NOT NULL,
  result jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS model_runs_series ON model_runs(source, symbol, period, at DESC);`
// PostgreSQL returns the instant of local midnight, independent of its session time zone.
// Both portfolios bind $1 to the server's IANA time zone.
export const periodProfits = `
  COALESCE(sum(profit) FILTER (WHERE expiry >= extract(epoch FROM date_trunc('day', now(), $1::text))),0) daily,
  COALESCE(sum(profit) FILTER (WHERE expiry >= extract(epoch FROM date_trunc('week', now(), $1::text))),0) weekly,
  COALESCE(sum(profit) FILTER (WHERE expiry >= extract(epoch FROM date_trunc('month', now(), $1::text))),0) monthly`

export async function portfolio(c: Client): Promise<Portfolio> {
  return (
    await c.query<Portfolio>(
      `SELECT 10000+COALESCE(sum(profit),0) balance, ${periodProfits},
       count(*) FILTER (WHERE profit IS NULL)::int AS open,
       COALESCE(sum(stake) FILTER (WHERE profit IS NULL),0) reserved FROM trades`,
      [timeZone],
    )
  ).rows[0]
}
export async function saveCandles(c: Client, m: Market, candles: unknown[]) {
  await c.query(
    `INSERT INTO market_candles(source,symbol,period,ts,open,high,low,close,volume)
 SELECT 'synthetic',$1,$2,time,open,high,low,close,volume FROM jsonb_to_recordset($3)
 AS x(time bigint,open float8,high float8,low float8,close float8,volume int) ON CONFLICT DO NOTHING`,
    [m.symbol, m.period, JSON.stringify(candles)],
  )
}
