<script setup lang="ts">
import { dateTime, timeZone, zoneLabel } from '../time'
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { Database, RefreshCw, BrainCircuit, Sigma, Plus, X } from 'lucide-vue-next'
import { api, timeLabel, derivPeriods, direction, color, modelName, type MeanModel, type Market } from '../data'
import './skills/skills.css'

type Series = {
  source: 'deriv' | 'synthetic'
  symbol: string
  name: string | null
  market: string | null
  period: number
  candles: number
  first: number
  last: number
  backfilled: boolean | null
  last_sync: string | null
  last_error: string | null
  tracked: boolean
}
type Summary = { enabled: boolean; depth: number; size: string; series: Series[] }
type Instrument = { symbol: string; name: string; market: string; submarket: string; tracked: boolean }
type Run = {
  id: number
  at: string
  kind: 'clasificacion' | 'econometria'
  symbol: string
  period: number
  samples: number
  first_ts: number
  last_ts: number
  metrics: Record<string, any>
}
type Candle = { time: number; close: number }

const summary = ref<Summary>(),
  catalogue = ref<Instrument[]>([]),
  runs = ref<Run[]>([]),
  candles = ref<Candle[]>([])
const props = defineProps<{market?: Market}>()
const form = ref({ symbol: props.market?.symbol ?? 'frxEURUSD', period: props.market?.period ?? 5, kind: 'clasificacion' as Run['kind'], horizon: 5 })
const adding = ref('')
const busy = ref(''),
  error = ref(''),
  last = ref<{ samples: number; metrics: Record<string, any> }>()

const markets: Record<string, string> = {
  forex: 'Divisas',
  cryptocurrency: 'Criptomonedas',
  synthetic_index: 'Índices sintéticos',
  indices: 'Índices bursátiles',
  commodities: 'Materias primas',
}
const real = computed(() => summary.value?.series.filter((s) => s.source === 'deriv') ?? [])
const synthetic = computed(() => summary.value?.series.filter((s) => s.source === 'synthetic') ?? [])
const tracked = computed(() => catalogue.value.filter((i) => i.tracked))
const selectable = computed(() => catalogue.value.filter(i => i.tracked || real.value.some(r => r.symbol === i.symbol)))
const available = computed(() => catalogue.value.filter((i) => !i.tracked))
const nameOf = (symbol: string) => catalogue.value.find((i) => i.symbol === symbol)?.name ?? symbol
const total = computed(() => real.value.reduce((n, s) => n + s.candles, 0))
const stored = computed(() => real.value.find((s) => s.symbol === form.value.symbol && s.period === form.value.period))
const date = (t: number) =>
  new Date(t * 1000).toLocaleString('es-PE', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timeZone.value })
const line = computed(() => {
  const y = candles.value.map((c) => c.close)
  if (y.length < 2) return ''
  const max = Math.max(...y),
    range = max - Math.min(...y) || 1
  return y.map((v, i) => `${(i * 600) / (y.length - 1)},${((max - v) * 140) / range}`).join(' ')
})

async function load() {
  try {
    ;[summary.value, catalogue.value, runs.value] = await Promise.all([
      api<Summary>('data/summary'),
      api<Instrument[]>('data/instruments'),
      api<Run[]>('data/runs'),
    ])
    error.value = ''
  } catch (e) {
    error.value = (e as Error).message
  }
}
async function loadCandles() {
  candles.value = await api<Candle[]>(
    'data/candles?' + new URLSearchParams({ symbol: form.value.symbol, period: String(form.value.period), limit: '500' }),
  ).catch(() => [])
}
async function act(name: string, fn: () => Promise<unknown>) {
  busy.value = name
  error.value = ''
  try {
    await fn()
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = ''
  }
}
const syncNow = () => act('sync', () => api('data/sync', {}))
const setTracked = (symbol: string, value: boolean) =>
  act('track', async () => {
    await api('data/track', { symbol, tracked: value })
    adding.value = ''
    if (value) await api('data/sync', {})
  })
const train = () =>
  act('train', async () => {
    last.value = undefined
    last.value = await api('data/train', { ...form.value })
  })

watch(() => [form.value.symbol, form.value.period], loadCandles)
let timer: number
onMounted(() => {
  void load().then(loadCandles)
  timer = window.setInterval(load, 30000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="skill stack">
    <div class="notice negative" v-if="error" role="alert">{{ error }}</div>

    <div class="two">
      <section class="panel box">
        <div class="section-head">
          <h2><Database :size="20" class="blue-text" />Recolección de Deriv</h2>
          <span class="badge" :class="summary?.enabled ? 'positive' : 'neutral'">{{
            summary?.enabled ? 'Activa · cada minuto' : 'Desactivada'
          }}</span>
        </div>
        <p>
          Precios <b>reales</b> del canal público de Deriv (sin cuenta). Se guardan en la tabla
          <code>market_candles</code> con una meta inicial de {{ summary?.depth.toLocaleString('es-PE') }} velas por activo e intervalo.
        </p>
        <div class="metric">Velas reales guardadas<b>{{ total.toLocaleString('es-PE') }}</b></div>
        <div class="metric">Series (activo × intervalo)<b>{{ real.length }}</b></div>
        <div class="metric">Tamaño de la tabla<b>{{ summary?.size ?? '…' }}</b></div>
        <button class="secondary" :disabled="!!busy" @click="syncNow">
          <RefreshCw :size="16" />{{ busy === 'sync' ? 'Sincronizando…' : 'Sincronizar ahora' }}
        </button>
      </section>

      <section class="panel box">
        <h2>Activos que se recolectan</h2>
        <ul class="chips">
          <li v-for="i in tracked" :key="i.symbol">
            {{ i.name }} <small>{{ markets[i.market] ?? i.market }}</small>
            <button class="icon" :aria-label="'Dejar de recolectar ' + i.name" :disabled="!!busy" @click="setTracked(i.symbol, false)">
              <X :size="14" />
            </button>
          </li>
        </ul>
        <div class="fields">
          <label
            >Agregar activo<select v-model="adding">
              <option value="" disabled>Elige un activo…</option>
              <optgroup v-for="(label, key) in markets" :key="key" :label="label">
                <option v-for="i in available.filter((a) => a.market === key)" :key="i.symbol" :value="i.symbol">
                  {{ i.name }}
                </option>
              </optgroup>
            </select></label
          >
        </div>
        <button class="secondary" :disabled="!adding || !!busy" @click="setTracked(adding, true)">
          <Plus :size="16" />Recolectar
        </button>
        <p class="hint">Deriv no ofrece USDT; para cripto usa BTC/USD o ETH/USD. Las divisas cierran el fin de semana.</p>
      </section>
    </div>

    <section class="panel box">
      <h2>Series guardadas</h2>
      <div v-if="!real.length" class="state">Aún no hay velas reales. La primera recolección tarda unos segundos.</div>
      <div class="table-wrap" v-else>
        <table>
          <thead>
            <tr>
              <th>Activo</th><th>Intervalo</th><th class="num">Velas</th><th>Desde ({{ zoneLabel }})</th><th>Hasta ({{ zoneLabel }})</th><th>Historial</th><th>Estado</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in real" :key="s.symbol + s.period">
              <td>{{ s.name ?? s.symbol }}</td>
              <td>{{ timeLabel(s.period) }}</td>
              <td class="num">{{ s.candles.toLocaleString('es-PE') }}</td>
              <td>{{ date(s.first) }}</td>
              <td>{{ date(s.last) }}</td>
              <td>{{ s.backfilled ? 'Completo' : 'Cargando…' }}</td>
              <td :class="s.last_error ? 'negative' : 'positive'">{{ s.last_error ?? 'OK' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint" v-if="!market && synthetic.length">
        Además hay {{ synthetic.reduce((n, s) => n + s.candles, 0).toLocaleString('es-PE') }} velas sintéticas del simulador
        (<code>source = 'synthetic'</code>).
      </p>
    </section>

    <div class="two">
      <section class="panel box">
        <h2><BrainCircuit :size="20" class="blue-text" />Modelar con datos reales</h2>
        <fieldset class="fields" :disabled="!!busy">
          <label
            >Activo<select v-model="form.symbol">
              <option v-for="i in selectable" :key="i.symbol" :value="i.symbol">{{ i.name }}</option>
            </select></label
          >
          <label
            >Intervalo<select v-model="form.period">
              <option v-for="p in derivPeriods" :key="p" :value="p">{{ timeLabel(p) }}</option>
            </select></label
          >
          <label
            >Modelo<select v-model="form.kind">
              <option value="clasificacion">Clasificación (XGBoost · LightGBM · RF)</option>
              <option value="econometria">Econometría (ARIMA-GARCH)</option>
            </select></label
          >
          <label v-if="form.kind === 'econometria'"
            >Horizonte (velas)<input type="number" min="1" max="20" v-model.number="form.horizon"
          /></label>
        </fieldset>
        <div class="metric">Velas disponibles<b>{{ stored?.candles.toLocaleString('es-PE') ?? 0 }}</b></div>
        <svg v-if="line" viewBox="0 0 600 140" preserveAspectRatio="none" class="spark" role="img" aria-label="Cierres reales">
          <polyline :points="line" fill="none" stroke="currentColor" stroke-width="1.5" />
        </svg>
        <button class="primary" :disabled="!!busy || (stored?.candles ?? 0) < 400" @click="train">
          {{ busy === 'train' ? 'Entrenando…' : 'Entrenar con datos reales' }}
        </button>
        <p class="hint">
          Usa hasta 5,000 velas cerradas. La clasificación usa los parámetros de <b>Modelos IA</b> y valida con el 20% final.
        </p>
      </section>

      <section class="panel box">
        <h2><Sigma :size="20" class="blue-text" />Resultado</h2>
        <div v-if="!last" class="state">Entrena un modelo para ver sus métricas aquí.</div>
        <template v-else-if="form.kind === 'clasificacion' && 'accuracy' in last.metrics">
          <div class="metric">Velas usadas<b>{{ last.samples.toLocaleString('es-PE') }}</b></div>
          <div class="metric">Precisión del conjunto<b>{{ last.metrics.accuracy }}%</b></div>
          <div class="metric">Referencia (clase más frecuente)<b>{{ last.metrics.baseline }}%</b></div>
          <div class="metric" v-for="(acc, name) in last.metrics.models" :key="name">{{ name }}<b>{{ acc }}%</b></div>
          <div class="metric">
            Señal actual<b :class="color(last.metrics.signal)">{{ direction(last.metrics.signal) }} · {{ last.metrics.confidence }}%</b>
          </div>
        </template>
        <template v-else-if="'model' in last.metrics">
          <div class="metric">Velas usadas<b>{{ last.samples.toLocaleString('es-PE') }}</b></div>
          <div class="metric">Modelo elegido<b>{{ modelName(last.metrics.model as MeanModel) }} + {{ last.metrics.volatility }}</b></div>
          <div class="metric" v-if="last.metrics.mae !== null">MAE<b>{{ (last.metrics.mae * 100).toFixed(4) }}%</b></div>
          <div class="metric" v-if="last.metrics.directional_accuracy !== null">
            Acierto direccional<b>{{ (last.metrics.directional_accuracy * 100).toFixed(1) }}% (ref. {{ (last.metrics.baseline * 100).toFixed(1) }}%)</b>
          </div>
          <div class="metric">Dirección prevista<b>{{ last.metrics.direction }} · {{ (last.metrics.horizon_return * 100).toFixed(3) }}%</b></div>
        </template>
      </section>
    </div>

    <section class="panel box">
      <h2>Historial de entrenamientos (<code>model_runs</code>)</h2>
      <div v-if="!runs.length" class="state">Todavía no hay entrenamientos con datos reales.</div>
      <div class="table-wrap" v-else>
        <table>
          <thead>
            <tr><th>#</th><th>Fecha</th><th>Modelo</th><th>Activo</th><th class="num">Velas</th><th>Datos</th><th>Métrica principal</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in runs" :key="r.id">
              <td>{{ r.id }}</td>
              <td>{{ dateTime(r.at) }}</td>
              <td>{{ r.kind === 'clasificacion' ? 'Clasificación' : 'Econometría' }}</td>
              <td>{{ nameOf(r.symbol) }} · {{ timeLabel(r.period) }}</td>
              <td class="num">{{ r.samples.toLocaleString('es-PE') }}</td>
              <td>{{ date(r.first_ts) }} → {{ date(r.last_ts) }}</td>
              <td v-if="r.kind === 'clasificacion'">Precisión {{ r.metrics.accuracy }}% (ref. {{ r.metrics.baseline }}%)</td>
              <td v-else>
                {{ modelName(r.metrics.model) }} · acierto
                {{ r.metrics.directional_accuracy === null ? '—' : (r.metrics.directional_accuracy * 100).toFixed(1) + '%' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
<style scoped>
.chips {
  list-style: none;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.chips li {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  border: 1px solid var(--line, #e2e8f0);
  border-radius: 999px;
  padding: 0.2rem 0.4rem 0.2rem 0.75rem;
}
.chips small {
  opacity: 0.6;
}
.spark {
  width: 100%;
  height: 140px;
  color: var(--blue, #2563eb);
}
</style>
