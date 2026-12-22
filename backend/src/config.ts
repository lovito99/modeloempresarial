import { z } from 'zod'
export const market = z.strictObject({
  symbol: z.enum(['EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD']),
  period: z.coerce
    .number()
    .int()
    .refine((n) => [1, 5, 15, 30, 60].includes(n)),
})
export const model = z.strictObject({
  trees: z.int().min(10).max(150),
  depth: z.int().min(2).max(8),
  enabled: z
    .array(z.enum(['XGBoost', 'LightGBM', 'Random Forest']))
    .min(1)
    .max(3)
    .refine((a) => new Set(a).size === a.length),
  threshold: z.number().min(0.34).max(0.95),
})
export const risk = z.strictObject({
  stake: z.int().min(1).max(1000),
  maxLoss: z.int().min(1).max(10000),
  maxOpen: z.int().min(1).max(10),
  exposure: z.int().min(1).max(100),
})
export const strategy = market.extend({
  size: z.int().refine((n) => [150, 300, 600].includes(n)),
  stake: z.int().min(1).max(1000),
  payout: z.number().positive().max(1),
  fee: z.number().min(0).max(100),
})
export const budget = z.strictObject({
  dailyTarget: z.number().min(0).max(100000),
  weeklyLoss: z.number().min(0).max(100000),
  monthlyBudget: z.number().min(0).max(1000000),
})
export const filters = z.strictObject({ scanner: z.boolean(), rsi: z.boolean() })
export const order = z.strictObject({
  account: z.literal('local'),
  market,
  side: z.enum(['BUY', 'SELL']),
  stake: z.int().min(1).max(1000),
})
export const replay = market.extend({
  at: z.int().positive(),
  horizon: z.int().min(1).max(20).default(5),
})
export const alert = z.strictObject({
  symbol: market.shape.symbol,
  condition: z.enum(['above', 'below']),
  price: z.number().positive().max(100000),
})
export const id = z.strictObject({ id: z.int().positive() })
export const news = z.strictObject({
  symbol: market.shape.symbol,
  language: z.enum(['es', 'en']).default('es'),
})
export const ticker = z.strictObject({ symbol: z.string().regex(/^[A-Za-z][A-Za-z.]{0,9}$/) })
export const member = z.strictObject({
  member: z.string().regex(/^[A-Za-zÁÉÍÓÚáéíóúÑñ' -]{2,40}$/).default('Pelosi'),
})
export const series = market.extend({
  horizon: z.coerce.number().int().min(1).max(20).default(5),
})
// A broker request must never silently fall back to the local simulator.
export const training = market.extend({ config: model })
export const botCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('start'), account: z.literal('local'), market }),
  z.strictObject({ action: z.enum(['stop', 'kill', 'unlock']), market: market.optional() }),
])
export type Market = z.infer<typeof market>
export type Series = z.infer<typeof series>
export type Config = z.infer<typeof risk> & z.infer<typeof model> & Partial<z.infer<typeof budget>> & { filters?: z.infer<typeof filters> }
export type Account = {
  settings: Config
  epoch: number
  stopped: boolean
  bot: (Market & { last: number }) | null
}
