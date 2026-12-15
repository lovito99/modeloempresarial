export type Limits = { stake: number; maxLoss: number; maxOpen: number; exposure: number }
export type Portfolio = { balance: number; daily: number; open: number; reserved: number }

export function blockReason(limits: Limits, p: Portfolio, stopped: boolean) {
  if (stopped) return 'Parada de emergencia activa'
  if (p.open >= limits.maxOpen) return 'Límite de operaciones simultáneas'
  if (p.daily - p.reserved - limits.stake < -limits.maxLoss) return 'Límite de pérdida diaria'
  if (p.reserved + limits.stake > (p.balance * limits.exposure) / 100) return 'Límite de exposición'
  return null
}
