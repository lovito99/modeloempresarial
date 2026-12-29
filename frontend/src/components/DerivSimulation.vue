<script setup lang="ts">
import { dateTime, zoneLabel } from '../time'
import { computed, onMounted, ref } from 'vue'
import { ChartNoAxesCombined, Download, Play } from 'lucide-vue-next'
import { api, money, timeLabel } from '../data'

const props = defineProps<{ symbol: string; name: string; period: number }>()
type Metric = {
  name: string
  wins: number
  trades: number
  net: number
  MAE: number
  MSE: number
  RMSE: number
  R2: number
}
type Run = {
  id: number
  created: string
  symbols: string[]
  stake: number
  payout: number
  first_ts: number
  last_ts: number
  training: number
  tested: number
  skipped: number
  metrics: Metric[]
}
const stake = ref(1), payout = ref(80)
const busy = ref('loading'), error = ref('')
const runs = ref<Run[]>([]), selected = ref<number>()
const run = computed(() => runs.value.find(r => r.id === selected.value))
const path = 'deriv/simulations'
const date = (t: number) => dateTime(t).slice(0, 16)

async function request(action: string, fn: () => Promise<void>) {
  busy.value = action
  error.value = ''
  try {
    await fn()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = ''
  }
}
onMounted(() => request('loading', async () => {
  const query = new URLSearchParams({ symbol: props.symbol, period: String(props.period) })
  runs.value = await api<Run[]>(path + '?' + query)
  selected.value = runs.value[0]?.id
}))

function simulate() {
  return request('run', async () => {
    const result = await api<Run>(path, {
      symbol: props.symbol, period: props.period, stake: stake.value, payout: payout.value / 100,
    })
    runs.value = [result, ...runs.value].slice(0, 30)
    selected.value = result.id
  })
}

function download() {
  const current = run.value
  if (!current) return
  return request('download', async () => {
    const { predictions } = await api<{ predictions: Record<string, number>[] }>(path + '/' + current.id)
    const columns = ['Observado', ...current.metrics.map(m => m.name)]
    const csv = [['Vela ' + zoneLabel.value, ...columns].join(','),
      ...predictions.map(row => [date(row.time), ...columns.map(key => row[key])].join(','))]
    const file = new Blob(['\uFEFF' + csv.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'deriv-' + props.symbol + '-' + props.period + 'm-' + current.id + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  })
}
</script>

<template>
  <section class="panel box">
    <div class="section-head">
      <h2><ChartNoAxesCombined :size="20" class="blue-text" />Simulación histórica · {{ name }} · {{ timeLabel(period) }}</h2>
      <span class="badge neutral">Sin enviar órdenes</span>
    </div>
    <p>Compara los seis modelos del Taller 8 con hasta 1800 velas cerradas de Deriv. Cada predicción dura una vela. El saldo DEMO se mantiene intacto.</p>
    <form @submit.prevent="simulate">
      <fieldset class="fields" :disabled="!!busy">
        <label>Importe simulado (USD)<input required type="number" min="0.01" step="0.01" max="1000" v-model.number="stake" /></label>
        <label>Ganancia por acierto (%)<input required type="number" min="0.01" step="0.01" max="100" v-model.number="payout" /></label>
        <button class="primary"><Play :size="15" />{{ busy === 'run' ? 'Simulando…' : 'Simular y guardar' }}</button>
      </fieldset>
    </form>
    <p role="alert" class="negative" v-if="error">{{ error }}</p>
    <p role="status" v-if="busy === 'loading'">Buscando simulaciones guardadas…</p>
    <div v-else-if="run">
      <div class="section-head">
        <label>Historial guardado
          <select v-model="selected" :disabled="!!busy">
            <option v-for="r in runs" :key="r.id" :value="r.id">#{{ r.id }} · {{ new Date(r.created).toLocaleString('es-PE') }}</option>
          </select>
        </label>
        <button class="secondary" :disabled="!!busy" @click="download"><Download :size="16" />Pronósticos CSV</button>
      </div>
      <p role="status">Prueba #{{ run.id }} · {{ run.training }} velas de ajuste · {{ run.tested }} evaluadas · {{ run.skipped }} omitidas por interrupciones · {{ money(run.stake) }} por operación al {{ +(run.payout * 100).toFixed(2) }} %</p>
      <div class="table-wrap" tabindex="0" aria-label="Resultados por modelo">
        <table>
          <thead><tr>
            <th>Modelo</th><th>MAE (pb)</th><th>MSE (pb²)</th><th>RMSE (pb)</th><th>R²</th>
            <th>Aciertos / operaciones</th><th>Neto simulado</th>
          </tr></thead>
          <tbody><tr v-for="m in run.metrics" :key="m.name">
            <td>{{ m.name === 'Cero' ? 'Retorno cero' : m.name }}</td>
            <td>{{ m.MAE.toFixed(4) }}</td><td>{{ m.MSE.toFixed(4) }}</td>
            <td>{{ m.RMSE.toFixed(4) }}</td><td>{{ m.R2.toFixed(4) }}</td>
            <td>{{ m.trades ? m.wins + ' / ' + m.trades : '—' }}</td>
            <td :class="{ positive: m.net > 0, negative: m.net < 0 }">{{ m.trades ? money(m.net, true) : '—' }}</td>
          </tr></tbody>
        </table>
      </div>
      <p class="hint">Panel de {{ run.symbols.join(', ') }} · {{ date(run.first_ts) }} a {{ date(run.last_ts) }} {{ zoneLabel }}.
        El signo del pronóstico define Sube o Baja. Un pronóstico cero omite la operación. Un empate pierde el importe.
        El pago es hipotético y los errores se expresan en puntos básicos (pb).</p>
    </div>
    <p class="hint" v-else-if="!error">Todavía no hay simulaciones para este activo e intervalo.</p>
  </section>
</template>

<style scoped>
.section-head { gap: 12px; flex-wrap: wrap; }
.fields { align-items: end; }
.skill td:not(:first-child), .skill th:not(:first-child) { text-align: right; }
.skill p.negative { color: #c12840; }
select { max-width: 100%; }
</style>
