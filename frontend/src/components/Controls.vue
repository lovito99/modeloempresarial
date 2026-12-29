<script setup lang="ts">
import { zoneLabel } from '../time'
import { pathFor } from '../data'
import { ref, computed } from 'vue'
import {
  api,
  models,
  money,
  symbolsFor,
  periodsFor,
  timeLabel,
  type State,
  type Market,
  type Analysis,
  type Result,
} from '../data'
import { Play, BrainCircuit, ShieldCheck, Calculator } from 'lucide-vue-next'
const props = defineProps<{ page: string; state: State; market: Market; data?: Analysis }>()
const emit = defineEmits(['reload', 'bot'])
const s = props.state.settings
const model = ref({
  depth: s.depth,
  trees: s.trees,
  enabled: [...s.enabled],
  threshold: Math.round(s.threshold * 100),
})
const risk = ref({ stake: s.stake, maxLoss: s.maxLoss, maxOpen: s.maxOpen, exposure: s.exposure })
const test = ref({ ...props.market, size: 300, stake: s.stake, payout: 80, fee: 0 })
const calc = ref({ stake: 10, rate: 60, payout: 80 })
const ev = computed(
  () => calc.value.stake * ((calc.value.rate / 100) * (1 + calc.value.payout / 100) - 1),
)
const result = ref<Result>()
const busy = ref(false),
  message = ref(''),
  failure = ref(false)
async function run(action: string) {
  busy.value = true
  message.value = ''
  failure.value = false
  try {
    if (action === 'train') {
      await api(pathFor(props.state, 'train'), {
        ...props.market,
        config: { ...model.value, threshold: model.value.threshold / 100 },
      })
      message.value = 'Entrenamiento completado. Configuración guardada.'
    } else if (action === 'risk') {
      await api(pathFor(props.state, 'risk'), risk.value)
      message.value = 'Límites guardados.'
    } else {
      result.value = await api<Result>(pathFor(props.state, 'backtest'), { ...test.value, payout: test.value.payout / 100 })
    }
    emit('reload')
  } catch (e) {
    message.value = (e as Error).message
    failure.value = true
  } finally {
    busy.value = false
  }
}
const curve = computed(() => {
  const y = result.value?.curve ?? []
  const max = Math.max(...y),
    range = max - Math.min(...y) || 1
  return y.map((v, i) => (i * 500) / (y.length - 1) + ',' + ((max - v) * 135) / range).join(' ')
})
</script>
<template>
  <div class="columns">
    <template v-if="page === 'Modelos IA'">
      <form class="panel box" @submit.prevent="run('train')">
        <h2><BrainCircuit :size="20" />Configuración de modelos</h2>
        <p>
          Los modelos seleccionados tienen el mismo peso en la señal. La configuración se aplica a todos
          los activos.
        </p>
        <label v-for="name in models" :key="name" class="check"
          ><input type="checkbox" :value="name" v-model="model.enabled" />{{ name }}</label
        >
        <div class="fields">
          <label
            >Árboles<input type="number" required min="10" max="150" v-model.number="model.trees"
          /></label>
          <label
            >Profundidad base<input type="number" required min="2" max="8" v-model.number="model.depth"
          /></label>
          <label
            >Umbral de entrada (%)<input
              type="number"
              required
              min="34"
              max="95"
              v-model.number="model.threshold"
          /></label>
        </div>
        <button class="primary" :disabled="busy || !model.enabled.length">
          {{ busy ? 'Entrenando…' : 'Entrenar y aplicar' }}
        </button>
      </form>
      <section class="panel box">
        <h2>Validación · {{ market.symbol }} · {{ timeLabel(market.period) }}</h2>
        <p>
          Precisión de clasificación en las últimas {{ data?.validation ?? 150 }} muestras, separadas del entrenamiento de
          validación.
        </p>
        <template v-if="data">
          <div class="metric" v-for="m in data.models" :key="m.name">
            {{ m.name }} <b>{{ m.accuracy }}%</b>
          </div>
          <div class="metric">
            Conjunto de modelos <b>{{ data.accuracy }}%</b>
          </div>
        </template>
        <p v-if="data?.live">El ajuste final usa {{ data.samples }} velas etiquetadas. La clase más frecuente de la validación representa el {{ data.baseline }}%.</p>
        <p v-if="data?.live">Señales evaluadas en vivo · {{ data.live.correct }} aciertos en {{ data.live.total }} cierres, incluida la espera.</p>
        <p v-else-if="state.account==='local'">El entrenamiento final usa 1,799 velas etiquetadas.</p>
      </section>
    </template>
    <template v-if="page === 'Backtesting'">
      <form class="panel box" @submit.prevent="run('backtest')" @input="result = undefined">
        <h2>Simulación histórica</h2>
        <p>
          Validación en tres tramos consecutivos con {{ state.account === 'deriv' ? 'velas de Deriv guardadas en PostgreSQL' : 'precios sintéticos' }}. Cada operación dura una vela y usa el retorno hipotético indicado.
        </p>
        <fieldset class="fields" :disabled="busy">
          <label
            >Activo<select v-model="test.symbol">
              <option v-for="v in symbolsFor(state)" :key="v">{{ v }}</option>
            </select></label
          >
          <label
            >Intervalo<select v-model="test.period">
              <option v-for="p in periodsFor(state)" :key="p" :value="p">{{ timeLabel(p) }}</option>
            </select></label
          >
          <label
            >Velas de prueba<select v-model="test.size">
              <option v-for="n in [150, 300, 600]" :key="n" :value="n">{{ n }}</option>
            </select></label
          >
          <label
            >Importe (USD)<input required type="number" min="1" max="1000" v-model.number="test.stake"
          /></label>
          <label
            >Retorno (%)<input required type="number" min="1" max="100" v-model.number="test.payout"
          /></label>
          <label
            >Comisión (USD)<input
              required
              type="number"
              min="0"
              max="100"
              step=".01"
              v-model.number="test.fee"
          /></label>
        </fieldset>
        <button class="primary" :disabled="busy">
          <Play :size="16" />{{ busy ? 'Simulando…' : 'Ejecutar backtest' }}
        </button>
      </form>
      <section class="panel box">
        <h2>Resultado acumulado</h2>
        <p v-if="!result">
          {{
            busy
              ? 'Evaluando los modelos…'
              : 'Ejecuta una simulación para ver la evolución del resultado en USD.'
          }}
        </p>
        <template v-else>
          <svg viewBox="0 -4 500 145" role="img" aria-label="Evolución del beneficio en dólares">
            <polyline :points="curve" stroke="#2563eb" stroke-width="2.5" fill="none" />
          </svg>
          <div class="metric">
            Resultado neto<b :class="result.net < 0 ? 'negative' : 'positive'">{{
              money(result.net, true)
            }}</b>
          </div>
          <div class="metric">
            Ganadas / operaciones<b>{{ result.wins }} / {{ result.trades }}</b>
          </div>
          <div v-if="result.skipped" class="metric">Intervalos sin datos omitidos<b>{{ result.skipped }}</b></div>
          <div class="metric">
            Caída máxima<b>{{ money(result.drawdown) }}</b>
          </div>
        </template>
      </section>
    </template>
    <template v-if="page === 'Riesgo'">
      <form class="panel box" @submit.prevent="run('risk')">
        <h2><ShieldCheck :size="20" />Límites de {{ state.account === 'deriv' ? 'Deriv DEMO' : 'simulación' }}</h2>
        <p>
          {{ state.account === 'deriv' ? 'El importe sirve de referencia en las pruebas. Cada orden se valida con el importe confirmado.' : 'Importe fijo por operación.' }} La pérdida diaria se calcula desde las 00:00 de {{ zoneLabel }} e incluye el
          capital en riesgo.
        </p>
        <div class="fields">
          <label
            >Importe (USD)<input type="number" required min="1" max="1000" v-model.number="risk.stake"
          /></label>
          <label
            >Pérdida diaria (USD)<input
              type="number"
              required
              min="1"
              max="10000"
              v-model.number="risk.maxLoss"
          /></label>
          <label
            >Operaciones simultáneas<input
              type="number"
              required
              min="1"
              max="10"
              v-model.number="risk.maxOpen"
          /></label>
          <label
            >Exposición máxima (%)<input
              type="number"
              required
              min="1"
              max="100"
              v-model.number="risk.exposure"
          /></label>
        </div>
        <button class="primary" :disabled="busy">Guardar límites</button>
        <div class="metric">
          Resultado del día<b>{{ money(state.portfolio.daily, true) }}</b>
        </div>
        <div class="metric">
          Capital en riesgo<b>{{ money(state.portfolio.reserved) }}</b>
        </div>
        <button
          type="button"
          class="secondary negative"
          @click="emit('bot', state.stopped ? 'unlock' : 'kill')"
        >
          {{ state.stopped ? 'Desbloquear' : 'Parada de emergencia' }}
        </button>
      </form>
      <section class="panel box">
        <h2><Calculator :size="20" />Calculadora de rentabilidad</h2>
        <div class="fields">
          <label
            >Tasa de acierto (%)<input type="number" min="0" max="100" v-model.number="calc.rate"
          /></label>
          <label
            >Retorno (%)<input type="number" min="0" max="100" v-model.number="calc.payout"
          /></label>
          <label>Importe (USD)<input type="number" min="1" v-model.number="calc.stake" /></label>
        </div>
        <template
          v-if="
            [calc.rate, calc.payout, calc.stake].every(Number.isFinite) &&
            calc.rate >= 0 &&
            calc.rate <= 100 &&
            calc.payout >= 0 &&
            calc.payout <= 100 &&
            calc.stake > 0
          "
        >
          <div class="metric">
            Punto de equilibrio<b>{{ (10000 / (100 + calc.payout)).toFixed(2) }}%</b>
          </div>
          <div class="metric">
            Valor esperado por operación<b>{{ money(ev, true) }}</b>
          </div>
          <div class="metric">
            Resultado en 100 operaciones<b>{{ money(ev * 100, true) }}</b>
          </div>
        </template>
        <p v-else>Revisa los importes y porcentajes.</p>
        <p>Estimación con parámetros constantes y sin comisiones. No garantiza ganancias.</p>
      </section>
    </template>
  </div>
  <p role="status" v-if="message" :class="failure ? 'negative' : 'positive'">{{ message }}</p>
</template>
<style scoped>
.columns {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--gap);
  align-items: start;
}
.box {
  padding: 26px;
}
p {
  color: var(--muted);
  line-height: 1.65;
  margin: 16px 0;
}
.fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 18px;
  padding: 0;
  margin: 22px 0;
  border: 0;
  min-width: 0;
}
label {
  font-size: 13px;
  font-weight: 550;
}
label input:not([type='checkbox']),
select {
  display: block;
  width: 100%;
  margin-top: 8px;
}
.check {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 0;
}
.metric {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 15px 0;
  border-bottom: 1px solid var(--line);
}
.secondary {
  margin-top: 16px;
}
@media (max-width: 760px) {
  .columns {
    grid-template-columns: 1fr;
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
