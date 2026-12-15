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
export async function portfolio(c: Client): Promise<Portfolio> {
  return (
    await c.query<Portfolio>(`SELECT 10000+COALESCE(sum(profit),0) balance,
 COALESCE(sum(profit) FILTER (WHERE expiry>=EXTRACT(epoch FROM date_trunc('day',now() AT TIME ZONE 'UTC'))),0) daily,
 count(*) FILTER (WHERE profit IS NULL)::int AS open,COALESCE(sum(stake) FILTER (WHERE profit IS NULL),0) reserved FROM trades`)
  ).rows[0]
}
export async function saveCandles(c: Client, m: Market, candles: unknown[]) {
  await c.query(
    `INSERT INTO candles SELECT $1,$2,time,open,high,low,close,volume FROM jsonb_to_recordset($3)
 AS x(time bigint,open float8,high float8,low float8,close float8,volume int) ON CONFLICT DO NOTHING`,
    [m.symbol, m.period, JSON.stringify(candles)],
  )
}
