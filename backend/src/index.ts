import express from 'express'
import { WebSocketServer, WebSocket } from 'ws'
import { z } from 'zod'
import { db, transaction, audit, saveCandles, portfolio } from './store.js'
import { analyze, now, predict, stopOnError, tick } from './engine.js'
import { market, botCommand, training, risk, strategy, type Account } from './config.js'
import { production } from '../../execution-engine/production/index.js'
import { blockReason } from '../../risk-engine/index.js'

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
  }))
  res.json(data)
})
app.get('/api/market', async (req, res) => {
  const m = market.parse(req.query)
  const data = await analyze(await account(), m)
  await transaction(async (c) => saveCandles(c, m, data.candles))
  res.json(data)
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
app.use(((e, _req, res, _next) => {
  if (e instanceof z.ZodError || e instanceof SyntaxError) {
    res.status(400).json({ error: 'Revisa los parámetros proporcionados' })
    return
  }
  console.error(e)
  res.status(503).json({ error: 'Servicio no disponible. Vuelve a intentarlo.' })
}) as express.ErrorRequestHandler)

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
    const changed = await tick()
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
