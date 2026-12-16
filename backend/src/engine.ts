import type { Account, Market } from './config.js'
import { db, transaction, audit, portfolio, saveCandles } from './store.js'
import { blockReason } from '../../risk-engine/index.js'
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
export async function predict(path: string, a: Account, m: Market, at: number) {
  const res = await fetch((process.env.ML_URL ?? 'http://localhost:8000') + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({ ...a.settings, ...m, epoch: a.epoch, now: at }),
  })
  if (!res.ok) throw Error('Motor ML no disponible')
  return res.json()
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
    const insert = await c.query(
      `INSERT INTO trades(symbol,period,side,stake,entry,started,expiry)
 VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [m.symbol, m.period, data.side, a.settings.stake, last.close, start, start + m.period * 60],
    )
    await audit(c, insert.rowCount ? 'Operación local simulada abierta' : 'Señal ya procesada', details)
  })
  return true
}
