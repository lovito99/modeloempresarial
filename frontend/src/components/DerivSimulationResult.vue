<script setup lang="ts">
import { ref } from 'vue'
import { Download } from 'lucide-vue-next'
import { dateTime, zoneLabel } from '../time'
import { api, money } from '../data'
import type { Run } from './simulationHistory'

const props = defineProps<{ run: Run }>()
const busy = ref(false), error = ref('')
const date = (t: number) => dateTime(t).slice(0, 16)
async function download() {
  const current = props.run
  busy.value = true
  error.value = ''
  try {
    const { predictions } = await api<{ predictions: Record<string, number>[] }>('deriv/simulations/' + current.id)
    const columns = ['Observado', ...current.metrics.map(m => m.name)]
    const csv = [['Vela ' + zoneLabel.value, ...columns].join(','),
      ...predictions.map(row => [date(row.time), ...columns.map(key => row[key])].join(','))]
    const file = new Blob(['\uFEFF' + csv.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = 'deriv-' + current.symbol + '-' + current.period + 'm-' + current.id + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div>
      <p role="status">Prueba #{{ run.id }} · {{ run.training }} velas de ajuste · {{ run.tested }} evaluadas · {{ run.skipped }} omitidas por interrupciones · {{ money(run.stake) }} por operación al {{ +(run.payout * 100).toFixed(2) }} %</p>
      <div class="table-wrap" tabindex="0" aria-label="Resultados por modelo">
        <table>
          <thead><tr>
            <th>Modelo</th><th>Neto</th><th>Aciertos / total</th>
            <th>MAE (pb)</th><th>MSE (pb²)</th><th>RMSE (pb)</th><th>R²</th>
          </tr></thead>
          <tbody><tr v-for="m in run.metrics" :key="m.name">
            <td>{{ m.name === 'Cero' ? 'Retorno cero' : m.name }}</td>
            <td :class="{ positive: m.net > 0, negative: m.net < 0 }">{{ m.trades ? money(m.net, true) : '—' }}</td>
            <td>{{ m.trades ? m.wins + ' / ' + m.trades : '—' }}</td>
            <td>{{ m.MAE.toFixed(4) }}</td><td>{{ m.MSE.toFixed(4) }}</td>
            <td>{{ m.RMSE.toFixed(4) }}</td><td>{{ m.R2.toFixed(4) }}</td>
          </tr></tbody>
        </table>
      </div>
      <p class="hint">Panel de {{ run.symbols.join(', ') }} · {{ date(run.first_ts) }} a {{ date(run.last_ts) }} {{ zoneLabel }}.
        El signo del pronóstico define Sube o Baja. Un pronóstico cero omite la operación. Un empate pierde el importe.
        El pago es hipotético y los errores se expresan en puntos básicos (pb).</p>
    <button class="secondary" :disabled="busy" @click="download"><Download :size="16" />Pronósticos CSV</button>
    <p v-if="error" role="alert">{{ error }}</p>
  </div>
</template>
<style scoped>
.table-wrap td:not(:first-child), .table-wrap th:not(:first-child) { text-align: right; }
.table-wrap :is(td, th):first-child { position: sticky; left: 0; background: white; }
@media (max-width: 580px) {
  .table-wrap :is(td, th) { padding: 9px 4px; font-size: 12px; }
}
</style>
