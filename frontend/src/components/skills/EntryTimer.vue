<script setup lang="ts">
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { computed, ref } from 'vue'
import { Timer, Check, X, Send } from 'lucide-vue-next'
import {
  api,
  countdown,
  direction,
  riskBlock,
  timeLabel,
  type Analysis,
  type Market,
  type ScanRow,
  type State,
} from '../../data'
import { useRemote } from './remote'
const props = defineProps<{ state: State; market: Market; analysis?: Analysis; time: number; minute: number }>()
const emit = defineEmits<{ skill: [number]; reload: [] }>()
const bot = ref({ scanner: false, rsi: false, ...props.state.settings.filters })
const saving = ref(false),
  saved = ref('')
async function applyToBot() {
  saving.value = true
  saved.value = ''
  try {
    await api('filters', bot.value)
    saved.value = 'Guardado. El bot aplicará estas comprobaciones en cada vela.'
    emit('reload')
  } catch (e) {
    saved.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
// The bot discards signals older than 15 s: the same window applies here.
const WINDOW = 15
const scan = useRemote<ScanRow[]>(() => pathFor(props.state, 'scan'), [() => props.minute])
const step = computed(() => props.market.period * 60)
const elapsed = computed(() => props.time % step.value)
const row = computed(() =>
  scan.data.value?.find((r) => r.symbol === props.market.symbol && r.period === props.market.period),
)
const checks = computed(() => {
  const a = props.analysis
  if (!a) return []
  const s = props.state.settings
  const sign = a.side === 'BUY' ? 1 : a.side === 'SELL' ? -1 : 0
  const block = riskBlock(s, props.state.portfolio, props.state.stopped)
  return [
    {
      label: 'Señal de IA con dirección',
      ok: sign !== 0 && !a.stale && (!a.last || props.time < a.last + 2*step.value),
      detail: a.stale ? 'Cierre desactualizado' : sign ? `${direction(a.side)} · ${a.confidence.toFixed(1)}%` : `Espera · umbral ${Math.round(s.threshold * 100)}%`,
    },
    { label: a.baseline != null ? 'Supera la clase mayoritaria' : 'Precisión de validación ≥ 30%',
      ok: a.baseline != null ? a.accuracy > a.baseline : a.accuracy >= 30, detail: a.accuracy + '%' },
    {
      label: 'Tendencia del escáner a favor',
      ok: !!row.value && (!a.last || a.last === row.value.time) && sign !== 0 && Math.sign(row.value.score) === sign,
      detail: row.value ? `${row.value.label} (${row.value.score})` : 'Sin datos',
    },
    {
      label: 'RSI sin extremo en contra',
      ok: !!row.value && !(sign > 0 && row.value.rsi > 70) && !(sign < 0 && row.value.rsi < 30),
      detail: row.value ? 'RSI ' + row.value.rsi.toFixed(0) : 'Sin datos',
    },
    { label: 'Límites de riesgo y presupuesto', ok: !block, detail: block ?? 'Disponibles' },
    {
      label: `Primeros ${WINDOW} s de la vela`,
      ok: elapsed.value <= WINDOW,
      detail: elapsed.value <= WINDOW ? `quedan ${WINDOW - elapsed.value} s` : `abre en ${countdown(step.value - elapsed.value)}`,
    },
  ]
})
const ready = computed(() => checks.value.length > 0 && checks.value.every((c) => c.ok))
const setup = computed(() => checks.value.slice(0, 5).every((c) => c.ok))
</script>
<template>
  <section class="panel box">
    <h2><Timer :size="20" class="blue-text" />Entry Timer</h2>
    <p>
      Cuenta atrás hasta el próximo cierre de {{ market.symbol }} · {{ timeLabel(market.period) }} y
      comprobación de las condiciones de entrada. Cambia el activo desde la terminal.
    </p>
    <div class="clock" :class="ready ? 'positive' : setup ? 'neutral' : ''">
      <strong>{{ countdown(step - elapsed) }}</strong>
      <span>hasta el cierre de la vela</span>
    </div>
    <div v-if="!analysis" class="state" role="status">Esperando la señal de IA…</div>
    <template v-else>
      <div class="metric" v-for="c in checks" :key="c.label">
        <span class="actions">
          <component :is="c.ok ? Check : X" :size="17" :class="c.ok ? 'positive' : 'negative'" />{{ c.label }}
        </span>
        <b>{{ c.detail }}</b>
      </div>
      <p :class="ready ? 'positive' : ''">
        {{
          ready
            ? 'Se cumplen las condiciones de la ventana de entrada.'
            : setup
              ? 'La ventana de evaluación se abre con el próximo cierre.'
              : 'Faltan condiciones para la entrada.'
        }}
      </p>
      <button class="primary" :disabled="!setup" @click="emit('skill', 7)"><Send :size="16" />Ir al Order Executor</button>
    </template>
    <template v-if="state.account==='local'">
    <h3>Aplicar al bot</h3>
    <p>
      Además de la señal y los límites, el bot puede exigir estas comprobaciones antes de cada entrada.
      Si no se cumplen, registra el motivo en la actividad y espera.
    </p>
    <label class="toggle"><input type="checkbox" v-model="bot.scanner" /> El escáner confirma la tendencia</label>
    <label class="toggle"><input type="checkbox" v-model="bot.rsi" /> RSI sin extremo en contra</label>
    <div class="actions">
      <button class="secondary" :disabled="saving" @click="applyToBot">Guardar filtros del bot</button>
      <small v-if="saved" class="hint" role="status">{{ saved }}</small>
    </div>
    </template>
  </section>
</template>
<style scoped>
.clock {
  display: flex;
  align-items: baseline;
  gap: 12px;
  margin: 18px 0;
  padding: 18px;
  border-radius: 12px;
  background: #f5f7fb;
}
.clock strong {
  font-size: 40px;
  font-variant-numeric: tabular-nums;
  color: var(--ink);
}
.clock span {
  color: var(--muted);
}
.toggle {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 0;
}
.clock.positive {
  background: #ecfdf3;
}
</style>
