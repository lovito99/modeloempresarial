export type Direction = 'BUY' | 'SELL'
export const payout = 0.8
export function settle(order: { entry: number; stake: number; side: Direction }, close: number) {
  if (!Number.isFinite(close) || close <= 0) throw Error('Precio inválido')
  const won = order.side === 'BUY' ? close > order.entry : close < order.entry
  return won ? Math.round(order.stake * payout * 100) / 100 : -order.stake
}
