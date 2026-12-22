<script setup lang="ts">
defineOptions({ inheritAttrs: false })
import { ref } from 'vue'
import { ChartColumn, Search } from 'lucide-vue-next'
import { useRemote } from './remote'
type Quarter = { period: string; actual: number; estimate: number; surprise: number; surprise_pct: number | null }
type Analyst = {
  symbol: string
  source: string
  quarters: Quarter[]
  beats: number
  misses: number
  beat_rate: number | null
  average_surprise_pct: number | null
  eps_growth: number | null
  next: { date: string; hour: string; eps_estimate: number | null } | null
}
type Upcoming = { symbol: string; date: string; hour: string; eps_estimate: number | null; revenue_estimate: number | null }
const input = ref('AAPL'),
  symbol = ref('AAPL')
const analyst = useRemote<Analyst>(() => 'earnings?' + new URLSearchParams({ symbol: symbol.value }))
const calendar = useRemote<Upcoming[]>(() => 'earnings/calendar')
const hours: Record<string, string> = { bmo: 'antes de apertura', amc: 'tras el cierre', dmh: 'en sesión' }
const pct = (n: number | null) => (n === null ? '—' : (n >= 0 ? '+' : '') + n.toFixed(1) + '%')
function search() {
  const value = input.value.trim().toUpperCase()
  if (/^[A-Z][A-Z.]{0,9}$/.test(value)) symbol.value = value
}
const big = (n: number | null) => (n === null ? '—' : '$' + (n / 1e9).toFixed(1) + 'B')
</script>
<template>
  <div class="two">
    <section class="panel box">
      <h2><ChartColumn :size="20" class="blue-text" />Earnings Analyst</h2>
      <p>Historial de beneficio por acción frente a la estimación de consenso. Datos reales de Finnhub.</p>
      <form class="actions" @submit.prevent="search">
        <input v-model="input" aria-label="Ticker" maxlength="10" placeholder="AAPL" />
        <button class="primary"><Search :size="16" />Analizar</button>
      </form>
      <p v-if="analyst.error.value" class="negative" role="alert">{{ analyst.error.value }}</p>
      <div v-else-if="!analyst.data.value" class="state" role="status">Consultando {{ symbol }}…</div>
      <template v-else>
        <h3>{{ analyst.data.value.symbol }}</h3>
        <div v-if="!analyst.data.value.quarters.length" class="state">Sin resultados publicados para este ticker.</div>
        <template v-else>
          <div class="metric">
            Superó la estimación
            <b>{{ analyst.data.value.beats }} de {{ analyst.data.value.quarters.length }} trimestres</b>
          </div>
          <div class="metric">Sorpresa media<b>{{ pct(analyst.data.value.average_surprise_pct) }}</b></div>
          <div class="metric">
            Crecimiento del BPA en el periodo
            <b>{{ analyst.data.value.eps_growth === null ? '—' : pct(analyst.data.value.eps_growth * 100) }}</b>
          </div>
          <div class="metric" v-if="analyst.data.value.next">
            Próximo informe
            <b>{{ analyst.data.value.next.date }} {{ hours[analyst.data.value.next.hour] ?? '' }}
              · est. {{ analyst.data.value.next.eps_estimate ?? '—' }}</b>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr><th>Trimestre</th><th class="num">BPA real</th><th class="num">Estimado</th><th class="num">Sorpresa</th></tr>
              </thead>
              <tbody>
                <tr v-for="q in [...analyst.data.value.quarters].reverse()" :key="q.period">
                  <td>{{ q.period }}</td>
                  <td class="num">{{ q.actual.toFixed(2) }}</td>
                  <td class="num">{{ q.estimate.toFixed(2) }}</td>
                  <td class="num" :class="q.surprise >= 0 ? 'positive' : 'negative'">{{ pct(q.surprise_pct) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </section>
    <section class="panel box">
      <h2>Próximos 7 días</h2>
      <p v-if="calendar.error.value" class="negative">{{ calendar.error.value }}</p>
      <div v-else-if="!calendar.data.value" class="state" role="status">Cargando calendario…</div>
      <div v-else-if="!calendar.data.value.length" class="state">No hay informes programados.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr><th>Fecha</th><th>Ticker</th><th class="num">BPA est.</th><th class="num">Ingresos est.</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in calendar.data.value" :key="r.symbol + r.date" class="clickable" @click="input = r.symbol; search()">
              <td>{{ r.date }} <small class="hint">{{ hours[r.hour] ?? '' }}</small></td>
              <td><b>{{ r.symbol }}</b></td>
              <td class="num">{{ r.eps_estimate ?? '—' }}</td>
              <td class="num">{{ big(r.revenue_estimate) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">Información de mercado real con fines de estudio. No es una recomendación.</p>
    </section>
  </div>
</template>
<style scoped>
form input {
  flex: 1;
  min-width: 120px;
}
</style>
