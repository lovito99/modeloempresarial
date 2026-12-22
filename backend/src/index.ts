import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import { z } from 'zod'
import { db, transaction, audit, saveCandles, portfolio, migrate } from './store.js'
import {
  analyze,
  checkAlerts,
  econometrics,
  ml,
  now,
  predict,
  scan,
  SourceError,
  stopOnError,
  tick,
} from './engine.js'
import {
  market,
  series,
  botCommand,
  training,
  risk,
  strategy,
  budget,
  filters,
  order,
  replay,
  alert,
  id,
  news,
  ticker,
  member,
  type Account,
} from './config.js'
import { production } from '../../execution-engine/production/index.js'
import { blockReason } from '../../risk-engine/index.js'
import { riskReport } from '../../risk-engine/report.js'

const app = express()
app.use(express.json({ limit: '16kb' }))
app.use((req, res, next) => {
  if (
    req.method === 'POST' &&
    (!req.is('application/json') || req.headers['sec-fetch-site'] === 'cross-site')
  ) {
    res.sendStatus(403)
    return
  }
  res.set('Cache-Control', 'no-store')
  if ('account' in req.query || 'broker' in req.query ||
      (req.body?.account !== undefined && req.body.account !== 'local')) {
    res.status(409).json({ error: 'Solo está disponible el simulador local. IQ Option no está vinculado.' })
    return
  }
  next()
})
const account = async () => (await db.query<Account>('SELECT * FROM account')).rows[0]
app.get('/api/health', async (_req, res) => {
  await db.query('SELECT id FROM account WHERE id=1')
  res.json({status:'ok'})
})
app.get('/api/state', async (req, res) => {
  z.strictObject({}).parse(req.query)
  const data = await transaction(async (c, a) => ({
    ...a,
    account: 'local',
    production,
    portfolio: await portfolio(c),
    trades: (await c.query('SELECT * FROM trades ORDER BY started DESC,id DESC')).rows,
    events: (await c.query('SELECT * FROM audit ORDER BY id DESC LIMIT 100')).rows,
    alerts: (await c.query('SELECT * FROM alerts ORDER BY triggered_at DESC NULLS FIRST,id DESC LIMIT 50')).rows,
  }))
  res.json(data)
})
app.get('/api/market', async (req, res) => {
  const m = market.parse(req.query)
  const data = await analyze(await account(), m)
  await transaction(async (c) => saveCandles(c, m, data.candles))
  res.json(data)
})
app.get('/api/econometrics', async (req, res) => {
  res.json(await econometrics(await account(), series.parse(req.query)))
})
app.post('/api/backtest', async (req, res) => {
  const input = strategy.parse(req.body)
  const result = await predict('/backtest', await account(), input, now())
  await transaction(async (c) => audit(c, 'Backtesting completado', input))
  res.json(result)
})
app.post('/api/train', async (req, res) => {
  const { config: input, ...m } = training.parse(req.body)
  const a = await account()
  const data = await analyze({ ...a, settings: { ...a.settings, ...input } }, m, now(), true)
  await transaction(async (c, current) => {
    Object.assign(current.settings, input)
    await audit(c, 'Modelos entrenados', { ...m, ...input, accuracy: data.accuracy })
  })
  broadcast()
  res.json(data)
})
app.post('/api/risk', async (req, res) => {
  const limits = risk.parse(req.body)
  await transaction(async (c, a) => {
    Object.assign(a.settings, limits)
    await audit(c, 'Límites actualizados', limits)
  })
  broadcast()
  res.json({ ok: true })
})
app.post('/api/bot', async (req, res) => {
  const command = botCommand.parse(req.body)
  const { action } = command
  const error = await transaction(async (c, a) => {
    if (action === 'start') {
      const m = command.market
      const reason = blockReason(a.settings, await portfolio(c), a.stopped)
      if (reason || a.bot) {
        const message = reason ?? 'El bot ya está activo'
        await audit(c, 'Inicio bloqueado', { ...m, message })
        return message
      }
      // Wait for the next close. A start request never creates an entry in the past.
      const step = m.period * 60
      a.bot = { ...m, last: Math.floor(now() / step) * step }
    } else {
      a.bot = null
      if (action === 'kill') a.stopped = true
      if (action === 'unlock') a.stopped = false
    }
    await audit(
      c,
      {
        start: 'Bot iniciado',
        stop: 'Bot detenido',
        kill: 'Parada de emergencia',
        unlock: 'Parada desbloqueada',
      }[action],
      a.bot ?? {},
    )
  })
  if (error) {
    res.status(409).json({ error })
    return
  }
  broadcast()
  res.json({ ok: true })
})
// 01 Chart Scanner
app.get('/api/scan', async (req, res) => {
  z.strictObject({}).parse(req.query)
  res.json(await scan(await account()))
})
// 05 Time Machine
app.post('/api/replay', async (req, res) => {
  const { at, horizon, ...m } = replay.parse(req.body)
  const a = await account()
  res.json(await ml('/replay', { ...a.settings, ...m, epoch: a.epoch, now: now(), at, horizon }, 30000))
})
// 06 Risk Manager
app.get('/api/risk/report', async (req, res) => {
  const { samples } = z.strictObject({ samples: z.enum(['0', '1']).default('0') }).parse(req.query)
  const data = await transaction(async (c, a) => {
    const trades = await c.query(
      `SELECT profit,stake,started FROM trades WHERE profit IS NOT NULL ${samples === '1' ? '' : "AND source<>'sample'"}
 ORDER BY expiry,id`,
    )
    return riskReport(trades.rows, a.settings, await portfolio(c))
  })
  res.json(data)
})
// 07 Budget Manager
app.post('/api/budget', async (req, res) => {
  const limits = budget.parse(req.body)
  await transaction(async (c, a) => {
    Object.assign(a.settings, limits)
    await audit(c, 'Presupuesto actualizado', limits)
  })
  broadcast()
  res.json({ ok: true })
})
// 03 Entry Timer · skill checks applied to the bot
app.post('/api/filters', async (req, res) => {
  const input = filters.parse(req.body)
  await transaction(async (c, a) => {
    a.settings.filters = input
    await audit(c, 'Filtros de skills del bot actualizados', input)
  })
  broadcast()
  res.json({ ok: true })
})
// 08 Order Executor: manual orders, local simulator only, same limits as the bot.
app.post('/api/order', async (req, res) => {
  const { market: m, side, stake } = order.parse(req.body)
  const a = await account()
  const data = await analyze(a, m)
  const last = data.candles.at(-1)!
  const start = last.time + m.period * 60
  const result = await transaction(async (c, current) => {
    const limits = { ...current.settings, stake }
    const reason = blockReason(limits, await portfolio(c), current.stopped)
    if (reason) {
      await audit(c, 'Orden manual rechazada', { ...m, side, stake, message: reason })
      return { error: reason }
    }
    // The open candle is the one after the last closed candle shown in the terminal.
    if (now() >= start + m.period * 60) return { error: 'La vela cambió. Vuelve a enviar la orden.' }
    const row = await c.query(
      `INSERT INTO trades(symbol,period,side,stake,entry,started,expiry,source)
 VALUES($1,$2,$3,$4,$5,$6,$7,'manual') RETURNING id`,
      [m.symbol, m.period, side, stake, last.close, start, start + m.period * 60],
    )
    await audit(c, 'Orden manual simulada abierta', { id: row.rows[0].id, ...m, side, stake, entry: last.close })
    return { id: row.rows[0].id, entry: last.close, expiry: start + m.period * 60 }
  })
  if ('error' in result) {
    res.status(409).json(result)
    return
  }
  broadcast()
  res.json(result)
})
// 09 Price Alerts
app.post('/api/alerts', async (req, res) => {
  const input = alert.parse(req.body)
  const error = await transaction(async (c) => {
    const active = await c.query('SELECT count(*)::int n FROM alerts WHERE triggered_at IS NULL')
    if (active.rows[0].n >= 20) return 'Máximo de 20 alertas activas'
    await c.query('INSERT INTO alerts(symbol,condition,price) VALUES($1,$2,$3)', [
      input.symbol,
      input.condition,
      input.price,
    ])
    await audit(c, 'Alerta creada', input)
  })
  if (error) {
    res.status(409).json({ error })
    return
  }
  broadcast()
  res.json({ ok: true })
})
app.post('/api/alerts/delete', async (req, res) => {
  const { id: alertId } = id.parse(req.body)
  await db.query('DELETE FROM alerts WHERE id=$1', [alertId])
  broadcast()
  res.json({ ok: true })
})
// 02 News Monitor · 10 Earnings Analyst · 11 Pelosi Tracker: public external sources.
app.get('/api/news', async (req, res) => {
  res.json(await ml('/news', news.parse(req.query)))
})
app.get('/api/earnings/calendar', async (req, res) => {
  z.strictObject({}).parse(req.query)
  res.json(await ml('/earnings/calendar'))
})
app.get('/api/earnings', async (req, res) => {
  res.json(await ml('/earnings/analyst', ticker.parse(req.query)))
})
app.get('/api/congress', async (req, res) => {
  res.json(await ml('/congress', member.parse(req.query), 90000))
})
app.use(((e, _req, res, _next) => {
  if (e instanceof z.ZodError || e instanceof SyntaxError) {
    res.status(400).json({ error: 'Revisa los parámetros proporcionados' })
    return
  }
  if (e instanceof SourceError) {
    res.status(502).json({ error: e.message })
    return
  }
  console.error(e)
  res.status(503).json({ error: 'Servicio no disponible. Vuelve a intentarlo.' })
}) as express.ErrorRequestHandler)

await migrate()
const server = app.listen(3000, process.env.API_HOST ?? '0.0.0.0', () => {
  console.log('Backend listo en http://localhost:3000/api/health')
})
const ws = new WebSocketServer({ server, path: '/ws' })
function broadcast() {
  for (const client of ws.clients) if (client.readyState === WebSocket.OPEN) client.send('refresh')
}
let minute = 0,
  pendingStop = false
async function loop() {
  try {
    if (pendingStop) {
      await stopOnError()
      pendingStop = false
      broadcast()
    }
    const alerted = await checkAlerts().catch((e) => {
      // A failed alert check must never stop the bot.
      console.error(e)
      return false
    })
    const changed = (await tick()) || alerted
    if (changed || minute !== Math.floor(now() / 60)) {
      minute = Math.floor(now() / 60)
      broadcast()
    }
  } catch (e) {
    console.error(e)
    pendingStop = true
    await stopOnError()
      .then(() => {
        pendingStop = false
      })
      .catch(console.error)
    broadcast()
  } finally {
    setTimeout(loop, 3000)
  }
}
await transaction(async (c, a) => {
  if (a.bot) {
    a.bot = null
    await audit(c, 'Bot detenido tras reinicio')
  }
})
void loop()
