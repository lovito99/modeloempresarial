import type { Express } from 'express'
import { timeZone } from './env.js'
import { db, transaction, audit, periodProfits, type Client } from './store.js'
import { alert, budget, id, risk } from './config.js'
import { deriv, status, derivSymbol, DerivError } from './deriv.js'
import { learnActive, profile, registerLearning } from './derivLearning.js'
import { recent } from './marketdata.js'
import { riskReport } from '../../risk-engine/report.js'
import { blockReason, type Portfolio } from '../../risk-engine/index.js'

async function portfolio(accountId?: string) {
  const { rows } = await db.query<Portfolio>(
    `SELECT
    COALESCE((SELECT balance FROM deriv_balances WHERE account_id=$2 ORDER BY minute DESC LIMIT 1),0) balance,
    ${periodProfits},
    count(*) FILTER(WHERE status='open')::int AS open,
    COALESCE(sum(buy_price) FILTER(WHERE status='open'),0) reserved
    FROM (SELECT profit,buy_price,status,coalesce(closed_at,expiry) AS expiry
          FROM broker_trades WHERE account_id=$2) AS contracts`,
    [timeZone, accountId],
  )
  return rows[0]
}

export async function verifyLimits(stake: number, stopped: boolean) {
  const { settings } = await profile()
  const current = await status()
  if (!current.account) throw new DerivError('Conecta tu cuenta DEMO para operar.')
  const reason = blockReason({ ...settings, stake }, await portfolio(current.account.id), stopped)
  if (reason) throw new DerivError(reason)
  return settings.maxOpen
}

async function checkAlerts() {
  const active = await db.query('SELECT DISTINCT symbol FROM deriv_alerts WHERE triggered_at IS NULL')
  if (!active.rowCount) return false
  await Promise.allSettled(active.rows.map((r) => recent(r.symbol, 1, 400)))
  return triggerAlerts()
}

export async function triggerAlerts(connection: Pick<Client, 'query'> = db) {
  const result = await connection.query(`WITH matches AS (
    SELECT a.id,first.* FROM deriv_alerts a CROSS JOIN LATERAL (
      SELECT ts,close FROM market_candles c WHERE source='deriv' AND c.symbol=a.symbol AND period=1
      AND ts+60>extract(epoch FROM a.created) AND ts+60<=extract(epoch FROM now())
      AND CASE WHEN a.condition='above' THEN close>=a.price ELSE close<=a.price END ORDER BY ts LIMIT 1
    ) first WHERE a.triggered_at IS NULL)
    , fired AS (
      UPDATE deriv_alerts a SET triggered_at=to_timestamp(m.ts+60),triggered_price=m.close FROM matches m
      WHERE a.id=m.id AND a.triggered_at IS NULL RETURNING a.id,a.symbol,a.triggered_price
    ) INSERT INTO audit(event,details) SELECT 'Alerta de Deriv alcanzada',to_jsonb(fired) FROM fired`)
  return !!result.rowCount
}

export function startLearning(broadcast: () => void) {
  if (process.env.DERIV_FEED === '0') return
  let previousRun = 0
  async function run() {
    try {
      const results = await Promise.allSettled([
        learnActive().then((id) => {
          if (id !== previousRun) broadcast()
          previousRun = id
        }),
        checkAlerts().then((changed) => {
          if (changed) broadcast()
        }),
      ])
      for (const r of results) if (r.status === 'rejected') console.error('Análisis Deriv', r.reason?.message)
    } finally {
      setTimeout(run, 60000 - (Date.now() % 60000) + 2500)
    }
  }
  void run()
}

export function registerWorkspace(app: Express, broadcast: () => void) {
  registerLearning(app, broadcast)
  app.get('/api/deriv/state', async (_req, res) => {
    if (deriv?.authenticated && !deriv.account) await status().catch(() => null)
    const accountId = deriv?.authenticated ? deriv.account?.account_id : undefined
    const { settings, symbol, period } = await profile()
    const info = (await db.query('SELECT stopped,bot FROM account WHERE id=1')).rows[0]
    const instruments = (
      await db.query(`SELECT DISTINCT symbol FROM market_candles WHERE source='deriv' ORDER BY symbol`)
    ).rows
    const trades = (
      await db.query(
        `SELECT id,symbol,side,buy_price stake,payout,entry,started,expiry,profit,
      (expiry-started)/60 AS period,'deriv' AS source,false AS sample
      FROM broker_trades WHERE account_id=$1 ORDER BY started DESC,id DESC`,
        [accountId],
      )
    ).rows
    const alerts = (
      await db.query('SELECT * FROM deriv_alerts ORDER BY triggered_at DESC NULLS FIRST,id DESC LIMIT 50')
    ).rows
    const events = (
      await db.query(`SELECT at,event,details FROM audit WHERE event ILIKE '%deriv%' OR event='Modelo entrenado con datos reales'
      ORDER BY id DESC LIMIT 100`)
    ).rows
    res.json({
      ...info,
      account: 'deriv',
      timeZone,
      settings,
      active: { symbol, period },
      connected: !!accountId,
      symbols: [...new Set([symbol, ...instruments.map((i) => i.symbol)])],
      trades,
      alerts,
      events,
      portfolio: await portfolio(accountId),
    })
  })
  app.get('/api/deriv/risk/report', async (_req, res) => {
    const accountId = deriv?.authenticated ? deriv.account?.account_id : undefined
    const trades = await db.query(
      `SELECT profit,buy_price stake,started FROM broker_trades
      WHERE account_id=$1 AND profit IS NOT NULL ORDER BY coalesce(closed_at,expiry),id`,
      [accountId],
    )
    // Fixed-payout statistics do not apply to contracts quoted individually by Deriv.
    const { kelly, suggestedStake, breakEven, ...report } = riskReport(
      trades.rows,
      (await profile()).settings,
      await portfolio(accountId),
    )
    res.json(report)
  })
  for (const [path, schema] of [
    ['risk', risk],
    ['budget', budget],
  ] as const) {
    app.post('/api/deriv/' + path, async (req, res) => {
      const input = schema.parse(req.body)
      await transaction(async (c) => {
        await c.query('UPDATE deriv_learning SET settings=settings || $1::jsonb WHERE id=1', [input])
        await audit(c, 'Límites de Deriv actualizados', input)
      })
      broadcast()
      res.json({ ok: true })
    })
  }
  app.post('/api/deriv/alerts', async (req, res) => {
    const input = alert.extend({ symbol: derivSymbol, price: alert.shape.price.max(1000000000) }).parse(req.body)
    await transaction(async (c) => {
      const active = await c.query('SELECT count(*)::int n FROM deriv_alerts WHERE triggered_at IS NULL')
      if (active.rows[0].n >= 20) throw new DerivError('Máximo de 20 alertas activas')
      await c.query('INSERT INTO deriv_alerts(symbol,condition,price) VALUES($1,$2,$3)', [
        input.symbol,
        input.condition,
        input.price,
      ])
      await audit(c, 'Alerta de Deriv creada', input)
    })
    broadcast()
    res.json({ ok: true })
  })
  app.post('/api/deriv/alerts/delete', async (req, res) => {
    await db.query('DELETE FROM deriv_alerts WHERE id=$1', [id.parse(req.body).id])
    broadcast()
    res.json({ ok: true })
  })
}
