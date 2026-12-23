import { z } from 'zod'
import {
  Deriv,
  DerivError,
  authorizeUrl,
  derivConfig,
  exchangeCode,
  pkce,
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
    .refine((n) => [1, 5, 15, 30, 60].includes(n)),
})
export const derivOrder = z.strictObject({
  symbol: derivSymbol,
  side: z.enum(['BUY', 'SELL']),
  stake: z.number().positive().max(1000),
  minutes: z.int().min(1).max(60),
  // The interface asks for an explicit confirmation before every order.
  confirm: z.literal(true),
})

export function required() {
  if (!deriv) throw new DerivError('Deriv no está configurado. Define DERIV_APP_ID en backend/.env.')
  return deriv
}

export async function migrateDeriv() {
  await db.query(`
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
  return {
    ...base,
    connected: deriv.connected,
    account: { id: a.account_id, type: a.account_type, currency: a.currency, group: a.group },
    balance,
  }
}

export async function trades() {
  return (await db.query('SELECT * FROM broker_trades ORDER BY id DESC LIMIT 100')).rows
}

export async function order(input: z.infer<typeof derivOrder>, maxOpen: number) {
  const d = required()
  const open = (await db.query("SELECT count(*)::int n FROM broker_trades WHERE status='open'")).rows[0].n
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
  const { rows } = await db.query(
    "SELECT id, contract_id FROM broker_trades WHERE status='open' AND expiry<=$1 ORDER BY expiry LIMIT 20",
    [now],
  )
  let changed = false
  for (const row of rows) {
    const result = settlement(await deriv.contract(Number(row.contract_id)))
    if (!result) continue
    await transaction(async (c) => {
      const u = await c.query("UPDATE broker_trades SET status=$1, profit=$2 WHERE id=$3 AND status='open'", [
        result.status,
        result.profit,
        row.id,
      ])
      if (u.rowCount) await audit(c, 'Contrato DEMO de Deriv cerrado', { contract_id: row.contract_id, ...result })
    })
    changed = true
  }
  return changed
}
