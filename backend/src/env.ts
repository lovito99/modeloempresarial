import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * npm run dev: loads backend/.env (Deriv and other backend settings) and then the root .env.
 * Variables already set always win: loadEnvFile never overrides them, so in Docker the values
 * that Compose passes from backend/.env are used and no file is read.
 */
for (const file of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '..', '.env')]) {
  if (existsSync(file)) process.loadEnvFile(file)
}

// Use a named zone for the terminal and calendar boundaries. Market timestamps stay absolute.
export const timeZone = new Intl.DateTimeFormat('es-PE', {
  timeZone: process.env.TZ?.trim() || 'America/Lima',
}).resolvedOptions().timeZone
process.env.TZ = timeZone
