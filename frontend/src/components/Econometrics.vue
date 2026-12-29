<script setup lang="ts">
import { zoneLabel } from '../time'
import { pathFor } from '../data'
import { ref, computed, watch } from 'vue'
import { Sigma, RefreshCw, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-vue-next'
import {
  api,
  clock,
  modelName,
  periodsFor,
  price,
  symbolsFor,
  timeLabel,
  type Market, type State,
  type Study,
} from '../data'
const props = defineProps<{ market: Market; state: State }>()
const form = ref({ ...props.market, horizon: 5 })
const study = ref<Study>(),
  busy = ref(false),
  message = ref('')
let seq = 0
async function load() {
  const id = ++seq
  busy.value = true
  message.value = ''
  try {
    const query = new URLSearchParams({
      symbol: form.value.symbol,
      period: String(form.value.period),
      horizon: String(form.value.horizon),
    })
    const data = await api<Study>(pathFor(props.state, 'econometrics?') + query)
    if (id === seq) study.value = data
  } catch (e) {
    if (id === seq) message.value = (e as Error).message
  } finally {
    if (id === seq) busy.value = false
  }
}
watch(
  () => [form.value.symbol, form.value.period, form.value.horizon],
  () => {
    study.value = undefined
    void load()
  },
  { immediate: true },
)

const pct = (n: number, digits = 2) => (n * 100).toFixed(digits) + '%'
const signed = (n: number, digits = 3) => (n > 0 ? '+' : '') + (n * 100).toFixed(digits) + '%'
const pValue = (p: number) => (p < 0.001 ? '< 0.001' : p.toFixed(3))
const tone = computed(() =>
  study.value?.direction === 'ALCISTA'
    ? 'positive'
    : study.value?.direction === 'BAJISTA'
      ? 'negative'
      : 'neutral',
)

// The last 60 closes keep the forecast readable next to the history.
const W = 1000,
  H = 280,
  PAD = 10,
  SHOWN = 60
const chart = computed(() => {
  const s = study.value
  if (!s) return
  const closes = s.history.slice(-SHOWN).map((h) => h.close)
  const values = [...closes, ...s.forecast.flatMap((f) => [f.lower, f.upper])]
  const max = Math.max(...values),
    min = Math.min(...values),
    range = max - min || 1
  const n = closes.length + s.forecast.length - 1
  const x = (i: number) => (i * W) / n
  const y = (v: number) => PAD + ((max - v) * (H - 2 * PAD)) / range
  const start = closes.length - 1
  const point = (i: number, v: number) => x(i).toFixed(1) + ',' + y(v).toFixed(1)
  return {
    history: closes.map((v, i) => point(i, v)).join(' '),
    forecast: [point(start, s.last), ...s.forecast.map((f, i) => point(start + i + 1, f.price))].join(
      ' ',
    ),
    band: [
      point(start, s.last),
      ...s.forecast.map((f, i) => point(start + i + 1, f.upper)),
      ...s.forecast.map((f, i) => point(start + i + 1, f.lower)).reverse(),
    ].join(' '),
    split: x(start),
    max,
    min,
  }
})
</script>
<template>
  <div class="grid">
    <section class="panel box wide">
      <div class="section-head">
        <h2><Sigma :size="20" />Pronóstico ARIMA-GARCH</h2>
        <button class="icon" aria-label="Recalcular" :disabled="busy" @click="load">
          <RefreshCw :size="18" />
        </button>
      </div>
      <p>
        Modelo de media elegido por AIC entre AR, MA, ARMA y ARIMA, con bandas de volatilidad
        condicional GARCH. {{ state.account === 'deriv' ? 'Se ajusta con velas cerradas de Deriv guardadas en PostgreSQL.' : 'Usa velas sintéticas.' }}
      </p>
      <fieldset class="fields" :disabled="busy">
        <label
          >Activo<select v-model="form.symbol">
            <option v-for="v in symbolsFor(state)" :key="v">{{ v }}</option>
          </select></label
        >
        <label
          >Intervalo<select v-model="form.period">
            <option v-for="p in periodsFor(state)" :key="p" :value="p">{{ timeLabel(p) }}</option>
          </select></label
        >
        <label
          >Horizonte (velas)<select v-model="form.horizon">
            <option v-for="h in [1, 3, 5, 10, 20]" :key="h" :value="h">{{ h }}</option>
          </select></label
        >
      </fieldset>
      <p v-if="message" class="negative" role="alert">{{ message }}</p>
      <div v-else-if="!study" class="loading" role="status">
        Estimando {{ form.symbol }} · {{ timeLabel(form.period) }}…
      </div>
      <template v-else-if="chart">
        <div class="headline">
          <span class="badge" :class="tone">
            <component
              :is="study.direction === 'ALCISTA' ? ArrowUpRight : study.direction === 'BAJISTA' ? ArrowDownRight : Minus"
              :size="16"
            />{{ study.direction }}
          </span>
          <span
            >Cambio central a {{ study.forecast.length }} velas
            <b>{{ signed(study.horizon_return) }}</b></span
          >
          <span
            >Prob. implícita de subida a {{ study.forecast.length }} velas
            <b>{{ pct(study.forecast.at(-1)!.up_probability, 1) }}</b></span
          >
        </div>
        <svg
          class="chart"
          :viewBox="`0 0 ${W} ${H}`"
          role="img"
          :aria-label="`Últimas ${SHOWN} velas de ${study.symbol} y pronóstico con banda del 95%`"
        >
          <line :x1="chart.split" :x2="chart.split" y1="0" :y2="H" stroke="#e3e9f1" />
          <polygon :points="chart.band" fill="#225ee9" fill-opacity=".12" />
          <polyline :points="chart.history" stroke="#142039" stroke-width="1.6" fill="none" />
          <polyline
            :points="chart.forecast"
            stroke="#225ee9"
            stroke-width="2"
            stroke-dasharray="5 4"
            fill="none"
          />
          <text x="4" y="18">{{ price(chart.max) }}</text>
          <text x="4" :y="H - 6">{{ price(chart.min) }}</text>
        </svg>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Vela ({{ zoneLabel }})</th>
                <th>Precio central</th>
                <th>Banda 95%</th>
                <th>Volatilidad</th>
                <th>P(subida)</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="f in study.forecast" :key="f.time">
                <td>{{ clock(f.time).slice(0, 5) }}</td>
                <td>{{ price(f.price) }}</td>
                <td>{{ price(f.lower) }} – {{ price(f.upper) }}</td>
                <td>{{ pct(f.volatility, 3) }}</td>
                <td>{{ pct(f.up_probability, 1) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="hint">
          Bandas aproximadas con supuesto gaussiano sobre el rendimiento acumulado. La probabilidad
          procede del modelo y no está calibrada. No es una señal del bot ni una recomendación.
        </p>
      </template>
    </section>

    <template v-if="study">
      <section class="panel box">
        <h2>Modelo seleccionado</h2>
        <div class="metric">
          Media <b>{{ modelName(study.selected) }}</b>
        </div>
        <div class="metric">
          Serie modelada
          <b>{{ study.selected.series === 'returns' ? 'Rendimientos log' : 'Log-precio' }}</b>
        </div>
        <div class="metric">
          Volatilidad <b>{{ study.best_volatility }} · t de Student</b>
        </div>
        <div class="metric">
          Observaciones <b>{{ study.observations }} velas</b>
        </div>
        <h3>Estacionariedad (ADF)</h3>
        <div class="metric" v-for="(row, name) in study.stationarity" :key="name">
          {{ name === 'returns' ? 'Rendimientos log' : 'Log-precio' }}
          <b :class="row.stationary ? 'positive' : 'neutral'"
            >p {{ pValue(row.p_value) }} · {{ row.stationary ? 'estacionaria' : 'raíz unitaria' }}</b
          >
        </div>
        <h3>Diagnóstico de residuos (p-valor)</h3>
        <div class="metric">
          Ljung-Box, modelo de media <b>{{ pValue(study.diagnostics.ljung_box_mean) }}</b>
        </div>
        <div class="metric">
          Efectos ARCH (LM) <b>{{ pValue(study.diagnostics.arch_lm) }}</b>
        </div>
        <div class="metric">
          Ljung-Box, residuos GARCH <b>{{ pValue(study.diagnostics.ljung_box_garch) }}</b>
        </div>
        <p class="hint">
          p &gt; 0.05 en Ljung-Box indica que no queda autocorrelación. Un p bajo en ARCH-LM justifica
          modelar la volatilidad.
        </p>
      </section>

      <section class="panel box">
        <h2>Backtest walk-forward</h2>
        <template v-if="study.backtest">
          <p>
            Predicción a una vela en las últimas {{ study.backtest.observations }} velas. Los parámetros
            se reestiman cada {{ study.backtest.refit }} velas usando solo datos anteriores.
          </p>
          <div class="metric">
            Acierto direccional
            <b :class="study.backtest.beats_baseline ? 'positive' : 'negative'">{{
              pct(study.backtest.directional_accuracy, 1)
            }}</b>
          </div>
          <div class="metric">
            Referencia: dirección más frecuente <b>{{ pct(study.backtest.baseline, 1) }}</b>
          </div>
          <div class="metric">
            Velas al alza <b>{{ pct(study.backtest.up_rate, 1) }}</b>
          </div>
          <div class="metric">
            MAE / RMSE del rendimiento
            <b>{{ pct(study.backtest.mae, 4) }} / {{ pct(study.backtest.rmse, 4) }}</b>
          </div>
          <p class="hint">
            {{
              study.backtest.beats_baseline
                ? 'Supera a la referencia en este tramo. Un solo tramo no prueba una ventaja estable.'
                : 'No supera a la referencia simple: el modelo no aporta ventaja direccional aquí.'
            }}
          </p>
        </template>
        <p v-else>Datos insuficientes para el backtest.</p>

        <h3>Comparación por AIC</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Modelo</th>
                <th>AIC</th>
                <th>BIC</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(m, i) in study.models.slice(0, 8)" :key="m.series + m.order" :class="{ best: i === 0 }">
                <td>{{ modelName(m) }}</td>
                <td>{{ m.aic.toFixed(1) }}</td>
                <td>{{ m.bic.toFixed(1) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="metric" v-for="v in study.volatility" :key="v.name">
          {{ v.name }} <b>AIC {{ v.aic.toFixed(1) }}</b>
        </div>
      </section>
    </template>
  </div>
</template>
<style scoped>
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--gap);
  align-items: start;
}
.wide {
  grid-column: 1 / -1;
}
.box {
  padding: 26px;
}
p {
  color: var(--muted);
  line-height: 1.65;
  margin: 16px 0;
}
h3 {
  font-size: 13px;
  margin: 22px 0 4px;
  color: var(--muted);
}
.fields {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 18px;
  padding: 0;
  margin: 18px 0;
  border: 0;
  min-width: 0;
}
label {
  font-size: 13px;
  font-weight: 550;
}
select {
  display: block;
  width: 100%;
  margin-top: 8px;
}
.loading {
  min-height: 220px;
}
.headline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 24px;
  margin-bottom: 14px;
  color: var(--muted);
}
.headline b {
  color: var(--ink);
}
.headline .badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.chart {
  width: 100%;
  height: auto;
  display: block;
}
.chart text {
  font-size: 15px;
  fill: var(--muted);
}
.table-wrap {
  overflow-x: auto;
  margin-top: 16px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
th,
td {
  text-align: right;
  padding: 10px 8px;
  border-bottom: 1px solid var(--line);
  white-space: nowrap;
}
th:first-child,
td:first-child {
  text-align: left;
}
th {
  font-size: 12px;
  color: var(--muted);
  font-weight: 550;
}
tr.best td {
  font-weight: 650;
}
.metric {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 13px 0;
  border-bottom: 1px solid var(--line);
}
@media (max-width: 760px) {
  .grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .box {
    padding: 18px;
  }
  .fields {
    gap: 12px;
  }
}
@media (max-width: 440px) {
  .fields {
    grid-template-columns: 1fr;
  }
}
</style>
