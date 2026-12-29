<script setup lang="ts">
import { dateTime, epochFromLocal, localMinute, zoneLabel } from '../../time'
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref, computed } from 'vue'
import { History, Play } from 'lucide-vue-next'
import {
  api,
  color,
  direction,
  periodsFor,
  price,
  symbolsFor,
  timeLabel,
  type Analysis,
  type Candle,
  type Market,
  type State,
} from '../../data'
type Replay = Analysis & {
  at: number
  entry: number
  future: Candle[]
  outcome: { won: boolean | null; next_change: number; horizon_change: number }
}
const props = defineProps<{ state: State; market: Market; time: number }>()
const form = ref({ ...props.market, horizon: 5, when: localMinute(props.time - Math.max(6 * 3600, 6 * props.market.period * 60)) })
// Seven days before the account epoch the generator still has enough history.
const min = computed(() => props.state.account === 'deriv' ? undefined : localMinute(props.state.epoch - 7 * 86400))
const max = computed(() => localMinute(props.time - form.value.horizon * form.value.period * 60))
const result = ref<Replay>(),
  busy = ref(false),
  error = ref('')
async function run() {
  busy.value = true
  error.value = ''
  result.value = undefined
  try {
    const at = epochFromLocal(form.value.when)
    result.value = await api<Replay>(pathFor(props.state, 'replay'), {
      symbol: form.value.symbol,
      period: form.value.period,
      horizon: form.value.horizon,
      at,
    })
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
const chart = computed(() => {
  const r = result.value
  if (!r) return
  const past = r.candles.slice(-40).map((c) => c.close)
  const future = r.future.map((c) => c.close)
  const all = [...past, ...future]
  const hi = Math.max(...all),
    lo = Math.min(...all),
    range = hi - lo || 1
  const x = (i: number) => (i * 600) / (all.length - 1)
  const y = (v: number) => 8 + ((hi - v) * 164) / range
  const line = (values: number[], offset: number) => values.map((v, i) => `${x(i + offset)},${y(v)}`).join(' ')
  return {
    past: line(past, 0),
    future: line([past.at(-1)!, ...future], past.length - 1),
    split: x(past.length - 1),
  }
})
const pct = (n: number) => (n >= 0 ? '+' : '') + (n * 100).toFixed(4) + '%'
</script>
<template>
  <div class="two">
    <form class="panel box" @submit.prevent="run">
      <h2><History :size="20" class="blue-text" />Time Machine</h2>
      <p>
        Vuelve a un momento del historial, entrena los modelos solo con los datos disponibles
        entonces y compara su señal con lo que ocurrió después.
      </p>
      <fieldset class="fields" :disabled="busy">
        <label
          >Activo<select v-model="form.symbol">
            <option v-for="s in symbolsFor(state)" :key="s">{{ s }}</option>
          </select></label
        >
        <label
          >Intervalo<select v-model="form.period">
            <option v-for="p in periodsFor(state)" :key="p" :value="p">{{ timeLabel(p) }}</option>
          </select></label
        >
        <label
          >Velas siguientes<select v-model="form.horizon">
            <option v-for="h in [1, 3, 5, 10, 20]" :key="h" :value="h">{{ h }}</option>
          </select></label
        >
        <label>Momento ({{ zoneLabel }})<input type="datetime-local" required :min="min" :max="max" v-model="form.when" /></label>
      </fieldset>
      <button class="primary" :disabled="busy"><Play :size="16" />{{ busy ? 'Viajando…' : 'Viajar y evaluar' }}</button>
      <p v-if="error" class="negative" role="alert">{{ error }}</p>
      <p class="hint">Usa la configuración actual de modelos. El resultado no modifica el saldo.</p>
    </form>
    <section class="panel box">
      <h2>Lo que dijo el modelo</h2>
      <div v-if="!result" class="state">{{ busy ? 'Entrenando con datos del pasado…' : 'Elige un momento y pulsa Viajar.' }}</div>
      <template v-else>
        <div class="metric">
          Señal en {{ dateTime(result.at).slice(0, 16) }}
          <b :class="color(result.side)">{{ direction(result.side) }} · {{ result.confidence.toFixed(1) }}%</b>
        </div>
        <div class="metric">Precio de entrada<b>{{ price(result.entry) }}</b></div>
        <div class="metric">
          Vela siguiente<b :class="result.outcome.next_change >= 0 ? 'positive' : 'negative'">{{ pct(result.outcome.next_change) }}</b>
        </div>
        <div class="metric">
          Tras {{ result.future.length }} velas<b :class="result.outcome.horizon_change >= 0 ? 'positive' : 'negative'">{{
            pct(result.outcome.horizon_change)
          }}</b>
        </div>
        <div class="metric">
          Resultado de la operación
          <b
            :class="result.outcome.won === null ? 'neutral' : result.outcome.won ? 'positive' : 'negative'"
            >{{ result.outcome.won === null ? 'Sin entrada (espera)' : result.outcome.won ? 'Acierto' : 'Fallo' }}</b
          >
        </div>
        <svg v-if="chart" viewBox="0 0 600 180" class="replay" role="img" aria-label="Precio antes y después del momento elegido">
          <line :x1="chart.split" :x2="chart.split" y1="0" y2="180" stroke="#e3e9f1" />
          <polyline :points="chart.past" stroke="#142039" stroke-width="1.8" fill="none" />
          <polyline :points="chart.future" stroke="#225ee9" stroke-width="2.2" fill="none" />
        </svg>
        <div class="metric" v-for="m in result.models" :key="m.name">
          {{ m.name }}<b :class="color(m.side)">{{ direction(m.side) }} · {{ m.confidence.toFixed(1) }}%</b>
        </div>
      </template>
    </section>
  </div>
</template>
<style scoped>
.replay {
  width: 100%;
  height: auto;
  display: block;
  margin: 14px 0;
}
</style>
