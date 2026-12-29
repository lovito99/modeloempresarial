import { computed, ref } from 'vue'

// Both account endpoints supply the same zone. No browser or operating-system defaults.
export const timeZone = ref('UTC')
export const zoneLabel = computed(() => timeZone.value.split('/').at(-1)!.replaceAll('_', ' '))
const formatter = computed(() => new Intl.DateTimeFormat('es-PE', {
  timeZone: timeZone.value, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
}))

// Numeric inputs are Unix seconds. PostgreSQL timestamps arrive as ISO strings.
export function dateTime(value: number | string) {
  const date = typeof value === 'number' ? new Date(value * 1000) : new Date(value)
  const p = Object.fromEntries(formatter.value.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}
export const clock = (seconds: number) => dateTime(seconds).slice(11)
export const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString('es-PE', { day: '2-digit', month: 'short', timeZone: timeZone.value })
export const localMinute = (seconds: number) => dateTime(seconds).slice(0, 16).replace(' ', 'T')

// datetime-local has no offset. Resolve it against the server's zone, including date changes.
export function epochFromLocal(minute: string) {
  const wall = Date.parse(minute + ':00Z') / 1000
  if (!Number.isFinite(wall)) throw Error('Fecha u hora no válida')
  let instant = wall
  for (let i = 0; i < 3; i++) {
    const shown = localMinute(instant)
    if (shown === minute) return instant
    instant += wall - Date.parse(shown + ':00Z') / 1000
  }
  throw Error('La hora elegida no existe en ' + zoneLabel.value)
}
