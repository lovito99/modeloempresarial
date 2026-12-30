import { z } from 'zod'
import {
  Deriv,
  DERIV_PERIODS,
  DerivError,
  OrderInputError,
  authorizeUrl,
  derivConfig,
  exchangeCode,
  pkce,
  resaleBid,
  settlement,
  type Token,
} from '../../broker-adapters/deriv/index.js'
import { db, transaction, audit } from './store.js'

/** Deriv DEMO connection. Null when DERIV_APP_ID is missing. */
const config = derivConfig()
export const deriv = config ? new Deriv(config) : null
export { DerivError }
if (deriv) deriv.onUnauthorized = () => void forget('Sesión de Deriv rechazada por el servidor')

// Sign-ins in progress: state -> PKCE verifier. Single use, valid 10 minutes.
const pending = new Map<string, { verifier: string; at: number }>()

export function login(signup = false) {
  const d = required()
  const now = Date.now()
  for (const [k, v] of pending) if (now - v.at > 600000) pending.delete(k)
  if (pending.size > 20) pending.clear()
  const { verifier, challenge, state } = pkce()
  const url = authorizeUrl(d.config, challenge, state, signup)
  pending.set(state, { verifier, at: now })
  return url
}

export async function callback(q: { code?: string; state?: string; error?: string; error_description?: string }) {
  const d = required()
  const entry = q.state ? pending.get(q.state) : undefined
  if (q.state) pending.delete(q.state)
  if (q.error) throw new DerivError(q.error_description ?? q.error)
  if (!entry || Date.now() - entry.at > 600000)
    throw new DerivError('El inicio de sesión expiró o no se inició desde Angelo. Vuelve a intentarlo.')
  if (!q.code) throw new DerivError('Deriv no devolvió un código de autorización')
  const token = await exchangeCode(d.config, q.code, entry.verifier)
  d.setToken(token)
  await save(token)
  // Connects right away: confirms that the user has a DEMO account.
  try {
    await d.connect()
  } catch (e) {
    await forget('Inicio de sesión rechazado: sin cuenta DEMO utilizable')
    throw e
  }
  await transaction((c) => audit(c, 'Sesión de Deriv iniciada', { account: d.account?.account_id }))
}

async function save(t: Token) {
  await db.query(
    `INSERT INTO broker_auth(broker,token,expires) VALUES('deriv',$1,to_timestamp($2))
 ON CONFLICT (broker) DO UPDATE SET token=EXCLUDED.token, expires=EXCLUDED.expires, created=now()`,
    [t.value, t.expires],
  )
}

export async function forget(reason = 'Sesión de Deriv cerrada') {
  await db.query("DELETE FROM broker_auth WHERE broker='deriv'")
  deriv?.setToken(null)
  await transaction((c) => audit(c, reason))
}

/** Restores a saved OAuth sign-in after a restart, if it has not expired. */
async function restore() {
  if (!deriv) return
  const row = (
    await db.query(
      "SELECT token, extract(epoch FROM expires)::bigint AS expires FROM broker_auth WHERE broker='deriv' AND (expires IS NULL OR expires > now())",
    )
  ).rows[0]
  if (row) deriv.setToken({ value: row.token, kind: 'oauth', expires: row.expires === null ? null : Number(row.expires) })
}

export const derivSymbol = z.string().regex(/^[A-Za-z0-9_]{2,30}$/)
export const derivCandles = z.strictObject({
  symbol: derivSymbol,
  period: z.coerce
    .number()
    .int()
    .refine((n) => DERIV_PERIODS.includes(n)),
})
export const derivOrder = z.strictObject({
  symbol: derivSymbol,
  side: z.enum(['BUY', 'SELL']),
  stake: z.number().positive().max(1000),
  minutes: z.int().min(1).max(60),
  // The interface asks for an explicit confirmation before every order.
  confirm: z.literal(true),
})
export const derivSale = z.strictObject({
  contractId: z.int().positive(),
  minimum: z.number().positive(),
  confirm: z.literal(true),
})

export function required() {
  if (!deriv) throw new DerivError('Deriv no está configurado. Define DERIV_APP_ID en backend/.env.')
  return deriv
}

export async function migrateDeriv() {
  await db.query(`
CREATE TABLE IF NOT EXISTS deriv_balances (
  account_id text NOT NULL,
  currency text NOT NULL,
  balance numeric NOT NULL,
  minute bigint NOT NULL,
  observed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, minute)
);
CREATE TABLE IF NOT EXISTS deriv_simulations (
  id serial PRIMARY KEY,
  account_id text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  symbol text NOT NULL,
  period int NOT NULL CONSTRAINT deriv_simulations_period_v3 CHECK (period IN (${DERIV_PERIODS.join(',')})),
  symbols text[] NOT NULL,
  stake numeric NOT NULL CHECK (stake>0),
  payout numeric NOT NULL CHECK (payout>0 AND payout<=1),
  first_ts int NOT NULL,
  last_ts int NOT NULL,
  training int NOT NULL,
  tested int NOT NULL,
  skipped int NOT NULL,
  metrics jsonb NOT NULL,
  predictions jsonb NOT NULL
);
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_constraint WHERE conrelid='deriv_simulations'::regclass AND conname='deriv_simulations_period_check') THEN
    ALTER TABLE deriv_simulations DROP CONSTRAINT deriv_simulations_period_check,
      ADD CONSTRAINT deriv_simulations_period_v3 CHECK (period IN (${DERIV_PERIODS.join(',')}));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS deriv_simulations_history ON deriv_simulations(account_id, symbol, period, id DESC);
ALTER TABLE deriv_simulations ADD COLUMN IF NOT EXISTS scenario int;
ALTER TABLE deriv_simulations ADD COLUMN IF NOT EXISTS test_ts int;
ALTER TABLE deriv_simulations ADD COLUMN IF NOT EXISTS change_pct double precision;
CREATE UNIQUE INDEX IF NOT EXISTS deriv_simulations_replay
  ON deriv_simulations(account_id, symbol, period, symbols, stake, payout, first_ts, last_ts, scenario)
  WHERE scenario IS NOT NULL;
CREATE TABLE IF NOT EXISTS broker_trades (
  id serial PRIMARY KEY,
  broker text NOT NULL DEFAULT 'deriv',
  account_id text NOT NULL,
  contract_id bigint NOT NULL UNIQUE,
  symbol text NOT NULL,
  side text NOT NULL CHECK (side IN ('BUY','SELL')),
  stake numeric NOT NULL,
  buy_price numeric NOT NULL,
  payout numeric NOT NULL,
  entry double precision,
  started int NOT NULL,
  expiry int NOT NULL,
  status text NOT NULL DEFAULT 'open',
  profit numeric,
  created timestamptz DEFAULT now() NOT NULL
);
ALTER TABLE broker_trades ADD COLUMN IF NOT EXISTS closed_at int;
-- OAuth access token of the local user. Deriv issues no refresh token.
CREATE TABLE IF NOT EXISTS broker_auth (
  broker text PRIMARY KEY,
  token text NOT NULL,
  expires timestamptz,
  created timestamptz DEFAULT now() NOT NULL
);`)
  await restore()
}

export async function status() {
  if (!deriv) return { configured: false, authenticated: false, connected: false, account: null, balance: null }
  const base = {
    configured: true,
    authenticated: deriv.authenticated,
    method: deriv.token?.kind ?? null,
    expires: deriv.token?.expires ?? null,
    signIn: !!deriv.config.redirectUri,
    maxStake: deriv.config.maxStake,
  }
  if (!deriv.authenticated) return { ...base, connected: false, account: null, balance: null }
  await deriv.connect()
  const balance = await deriv.balance()
  const a = deriv.account!
  await db.query(
    `INSERT INTO deriv_balances(account_id,currency,balance,minute)
     VALUES ($1,$2,$3,floor(extract(epoch FROM now())/60))
     ON CONFLICT (account_id,minute) DO UPDATE
     SET balance=EXCLUDED.balance, currency=EXCLUDED.currency, observed_at=now()
     WHERE deriv_balances.balance IS DISTINCT FROM EXCLUDED.balance OR deriv_balances.currency<>EXCLUDED.currency`,
    [a.account_id, balance.currency, balance.balance],
  )
  const { rows } = await db.query(
    'SELECT coalesce(sum(profit),0) AS pnl FROM broker_trades WHERE account_id=$1', [a.account_id],
  )
  return {
    pnl: rows[0].pnl,
    ...base,
    connected: deriv.connected,
    account: { id: a.account_id, type: a.account_type, currency: a.currency, group: a.group },
    balance,
  }
}

export async function demoId() {
  const d = required()
  await d.connect()
  return d.account!.account_id
}

type Result = { status: string; profit: number }

// A manual sale, polling and the expiry worker can observe the same settlement.
async function recordClose(accountId: string, contractId: number, result: Result, closedAt?: number) {
  const saved = await db.query(
    `WITH closed AS (
       UPDATE broker_trades SET status=$3, profit=$4, closed_at=COALESCE($5::int,expiry)
       WHERE account_id=$1 AND contract_id=$2 AND status='open'
       RETURNING account_id,contract_id,status,profit,closed_at
     ) INSERT INTO audit(event,details) SELECT 'Contrato DEMO de Deriv cerrado', to_jsonb(closed) FROM closed`,
    [accountId, contractId, result.status, result.profit, closedAt],
  )
  return !!saved.rowCount
}

export async function trades() {
  const d = required()
  const accountId = await demoId()
  const { rows } = await db.query(
    "SELECT * FROM broker_trades WHERE account_id=$1 ORDER BY (status='open') DESC, id DESC LIMIT 100",
    [accountId],
  )
  return Promise.all(rows.map(async (row) => {
    if (row.status !== 'open' || row.expiry <= Date.now() / 1000) return row
    const id = Number(row.contract_id)
    const current = await d.contract(id).catch(() => null)
    if (!current) return { ...row, quoteUnavailable: true }
    const result = settlement(current)
    if (result) {
      const closed_at = current.sell_time ?? Math.floor(Date.now() / 1000)
      await recordClose(accountId, id, result, closed_at)
      return { ...row, ...result, closed_at }
    }
    return { ...row, bid: resaleBid(current, row.expiry) }
  }))
}

const selling = new Set<number>()
export async function sellContract({ contractId, minimum }: z.infer<typeof derivSale>) {
  if (selling.has(contractId)) throw new OrderInputError('Este contrato ya se está cerrando.')
  selling.add(contractId)
  try {
    const accountId = await demoId()
    const { rows } = await db.query(
      `SELECT buy_price,expiry FROM broker_trades WHERE account_id=$1 AND contract_id=$2
       AND broker='deriv' AND status='open' AND expiry > extract(epoch FROM now())`,
      [accountId, contractId],
    )
    if (!rows.length) throw new OrderInputError('El contrato no está abierto en esta cuenta DEMO.')
    const soldFor = await required().sell(accountId, contractId, rows[0].expiry, minimum)
    const profit = Math.round((soldFor - rows[0].buy_price) * 100) / 100
    const closedAt = Math.floor(Date.now() / 1000)
    await recordClose(accountId, contractId, { status: 'sold', profit }, closedAt)
    return { contractId, soldFor, profit, closedAt }
  } finally {
    selling.delete(contractId)
  }
}

export async function order(input: z.infer<typeof derivOrder>, maxOpen: number) {
  const d = required()
  const open = (await db.query("SELECT count(*)::int n FROM broker_trades WHERE status='open' AND account_id=$1", [await demoId()])).rows[0].n
  if (open >= maxOpen) throw new DerivError('Límite de operaciones simultáneas (Riesgo → Operaciones simultáneas)')
  const r = await d.buy(input)
  const expiry = r.start_time + input.minutes * 60
  await transaction(async (c) => {
    await c.query(
      `INSERT INTO broker_trades(account_id,contract_id,symbol,side,stake,buy_price,payout,entry,started,expiry)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [d.account!.account_id, r.contract_id, input.symbol, input.side, input.stake, r.buy_price, r.payout, r.spot, r.start_time, expiry],
    )
    await audit(c, 'Orden DEMO enviada a Deriv', {
      account: d.account!.account_id,
      contract_id: r.contract_id,
      symbol: input.symbol,
      side: input.side,
      stake: input.stake,
      buy_price: r.buy_price,
      payout: r.payout,
    })
  })
  return r
}

let lastSettle = 0
/** Records the result of expired Deriv contracts. Runs at most every 10 s. */
export async function settleDeriv(now: number) {
  if (!deriv || !deriv.authenticated || now - lastSettle < 10) return false
  lastSettle = now
  if (!deriv.account) {
    const pending = await db.query("SELECT 1 FROM broker_trades WHERE status='open' AND expiry<=$1 LIMIT 1", [now])
    if (!pending.rowCount) return false
  }
  const accountId = await demoId()
  const { rows } = await db.query(
    `SELECT id, contract_id FROM broker_trades
     WHERE status='open' AND expiry<=$1 AND account_id=$2 ORDER BY expiry LIMIT 20`,
    [now, accountId],
  )
  let changed = false
  for (const row of rows) {
    const current = await deriv.contract(Number(row.contract_id))
    const result = settlement(current)
    if (!result) continue
    if (await recordClose(accountId, Number(row.contract_id), result, current.sell_time)) changed = true
  }
  return changed
}
