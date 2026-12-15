import { z } from 'zod'
export const market = z.object({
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
export type Market = z.infer<typeof market>
export type Config = z.infer<typeof risk> & z.infer<typeof model>
export type Account = {
  settings: Config
  epoch: number
  stopped: boolean
  bot: (Market & { last: number }) | null
}
