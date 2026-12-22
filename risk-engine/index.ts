export type Limits = {
  stake: number
  maxLoss: number
  maxOpen: number
  exposure: number
  // Budget Manager. 0 or missing disables each rule.
  dailyTarget?: number
  weeklyLoss?: number
  monthlyBudget?: number
}
export type Portfolio = {
  balance: number
  daily: number
  open: number
  reserved: number
  weekly?: number
  monthly?: number
}

export function blockReason(limits: Limits, p: Portfolio, stopped: boolean) {
  if (stopped) return 'Parada de emergencia activa'
  if (p.open >= limits.maxOpen) return 'Límite de operaciones simultáneas'
  if (p.daily - p.reserved - limits.stake < -limits.maxLoss) return 'Límite de pérdida diaria'
  if (p.reserved + limits.stake > (p.balance * limits.exposure) / 100) return 'Límite de exposición'
  // Budget rules also count the capital already at risk, like the daily loss limit.
  if (limits.dailyTarget && p.daily >= limits.dailyTarget) return 'Objetivo diario alcanzado'
  if (limits.weeklyLoss && (p.weekly ?? 0) - p.reserved - limits.stake < -limits.weeklyLoss)
    return 'Límite de pérdida semanal'
  if (limits.monthlyBudget && (p.monthly ?? 0) - p.reserved - limits.stake < -limits.monthlyBudget)
    return 'Presupuesto mensual agotado'
  return null
}
