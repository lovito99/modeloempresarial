/** Skill checks the bot can require before an entry (Chart Scanner and Entry Timer). */
export type SkillFilters = { scanner: boolean; rsi: boolean }
export type ScanReading = { score: number; rsi: number }

export function filterReason(f: SkillFilters | undefined, side: 'BUY' | 'SELL', row?: ScanReading) {
  if (!f?.scanner && !f?.rsi) return null
  if (!row) return 'Filtro de skills · escáner sin datos'
  const sign = side === 'BUY' ? 1 : -1
  // Same thresholds as Entry Timer: the scanner trend must agree, RSI must not be extreme against.
  if (f.scanner && Math.sign(row.score) !== sign) return 'Filtro de skills · el escáner no confirma'
  if (f.rsi && ((sign > 0 && row.rsi > 70) || (sign < 0 && row.rsi < 30)))
    return 'Filtro de skills · RSI extremo en contra'
  return null
}
