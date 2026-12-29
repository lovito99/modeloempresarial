<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import {
  CandlestickChart,
  ChartLine,
  Maximize,
  Minimize,
  Minus,
  Plus,
  LocateFixed,
  RefreshCw,
} from 'lucide-vue-next'
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  TickMarkType,
  type UTCTimestamp,
} from 'lightweight-charts'
import { api, derivPeriods, timeLabel, type Market } from '../data'
import { clock, dateTime, day, zoneLabel } from '../time'

type Bar = { time: number; open: number; high: number; low: number; close: number }
type Snapshot = { candles: Bar[]; current: Bar | null; warning?: string }
const props = defineProps<{ market: Market; pip?: number; online: boolean }>()
const emit = defineEmits<{ period: [number]; close: [Bar | undefined]; quote: [Bar | null] }>()
const area = ref<HTMLDivElement>()
const full = ref(false),
  line = ref(false),
  short = ref(true),
  long = ref(true)
const warning = ref(''),
  loading = ref(true),
  now = ref(Date.now() / 1000)
const bars = shallowRef<Bar[]>([]),
  current = shallowRef<Bar | null>(null),
  hovered = ref<number>()
const last = computed(() => current.value ?? bars.value.at(-1))
const focused = computed(() =>
  hovered.value ? (bars.value.find((b) => b.time === hovered.value) ?? last.value) : last.value,
)
const seconds = computed(() => props.market.period * 60)
const remaining = computed(() => Math.ceil((current.value?.time ?? 0) + seconds.value - now.value))
const live = computed(() => props.online && !!current.value && remaining.value > 0 && !warning.value)
watch([current, live], () => emit('quote', live.value ? current.value : null))
const countdown = computed(() =>
  [Math.floor(remaining.value / 3600), Math.floor(remaining.value / 60) % 60, remaining.value % 60]
    .slice(remaining.value >= 3600 ? 0 : 1)
    .map((n) => String(n).padStart(2, '0'))
    .join(':'),
)
const precision = computed(() =>
  Math.min(
    10,
    Math.max(0, Math.ceil(-Math.log10(props.pip || (props.market.symbol.endsWith('JPY') ? 0.001 : 0.00001)))),
  ),
)
const format = (n: number) => n.toFixed(precision.value)
const change = computed(() => (last.value ? (last.value.close / last.value.open - 1) * 100 : 0))
const spans = [
  [60, '1 h'],
  [240, '4 h'],
  [720, '12 h'],
  [1440, '1 día'],
  [7200, '5 días'],
  [43200, '1 mes'],
  [129600, '3 meses'],
  [259200, '6 meses'],
  [525600, '1 año'],
  [1576800, '3 años'],
] as const
const ranges = computed(() =>
  spans.filter(
    ([n]) =>
      n >= props.market.period * 10 &&
      n <= (last.value ? (last.value.time - (bars.value[0]?.time ?? last.value.time)) / 60 : 0),
  ),
)
const visible = ref('')
let chart: IChartApi
let render: (reset: boolean) => void
let sequence = 0,
  timer = 0,
  ticker = 0
function goLive() {
  const scale = chart.timeScale()
  scale.applyOptions({ barSpacing: 9, rightOffset: 4 })
  scale.scrollToPosition(4, false)
  chart.priceScale('right').applyOptions({ autoScale: true })
}
function zoom(factor: number) {
  const scale = chart.timeScale()
  scale.applyOptions({ barSpacing: Math.max(0.2, Math.min(60, scale.options().barSpacing * factor)) })
}
function range(minutes: number) {
  if (!last.value) return
  if (!minutes) chart.timeScale().fitContent()
  else
    chart
      .timeScale()
      .setVisibleRange({
        from: (last.value.time + seconds.value - minutes * 60) as UTCTimestamp,
        to: last.value.time as UTCTimestamp,
      })
}
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') full.value = false
}
async function refresh(reset = false, reload = false) {
  clearTimeout(timer)
  const id = ++sequence
  if (reset) {
    bars.value = []
    current.value = null
    hovered.value = undefined
    warning.value = ''
    loading.value = true
    emit('close', undefined)
    render(true)
  }
  if (!props.online || document.hidden) return
  const first = !bars.value.length || reload
  const q = new URLSearchParams({
    symbol: props.market.symbol,
    period: String(props.market.period),
    update: first ? '0' : '1',
  })
  try {
    const data = await api<Snapshot>('deriv/chart?' + q)
    if (id !== sequence) return
    const incoming = data.candles
    if (first) bars.value = incoming
    else if (incoming.length && incoming.at(-1)!.time >= (bars.value.at(-1)?.time ?? 0)) {
      bars.value = [...bars.value.filter((c) => c.time < incoming[0].time), ...incoming].slice(-5000)
    }
    current.value = data.current
    warning.value = data.warning ?? ''
    emit('close', bars.value.at(-1))
    render(first)
  } catch (e) {
    if (id === sequence) warning.value = (e as Error).message
  } finally {
    if (id === sequence) {
      loading.value = false
      timer = window.setTimeout(() => refresh(), warning.value ? 10000 : 3000)
    }
  }
}
function visibility() {
  void refresh(false, true)
}
onMounted(() => {
  document.addEventListener('keydown', escape)
  document.addEventListener('visibilitychange', visibility)
  ticker = window.setInterval(() => (now.value = Date.now() / 1000), 1000)
  chart = createChart(area.value!, {
    autoSize: true,
    layout: { fontFamily: 'Inter Variable, sans-serif', fontSize: 11, textColor: '#64748b' },
    grid: { vertLines: { color: '#f0f4fa' }, horzLines: { color: '#eaf0f7' } },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.1 } },
    timeScale: {
      borderVisible: false,
      timeVisible: true,
      secondsVisible: false,
      barSpacing: 9,
      minBarSpacing: 0.04,
      rightOffset: 4,
      tickMarkFormatter: (t: UTCTimestamp, type: TickMarkType) => {
        if (type === TickMarkType.Year) return dateTime(t).slice(0, 10)
        if (props.market.period >= 1440 || type <= TickMarkType.DayOfMonth) return day(t)
        return clock(t).slice(0, 5)
      },
    },
    localization: { timeFormatter: (t: UTCTimestamp) => dateTime(t).slice(0, 16) },
    handleScroll: { vertTouchDrag: false },
  })
  const up = '#089981',
    down = '#ef4658'
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: up,
    downColor: down,
    wickUpColor: up,
    wickDownColor: down,
    borderVisible: false,
    priceLineStyle: LineStyle.Dashed,
  })
  const closes = chart.addSeries(LineSeries, { color: '#2563eb', lineWidth: 2, visible: false })
  const averages = ['#3b75f6', '#ed9716'].map((color) =>
    chart.addSeries(LineSeries, {
      color,
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    }),
  )
  chart.timeScale().subscribeVisibleTimeRangeChange((bounds) => {
    if (!bounds) {
      visible.value = ''
      return
    }
    const from = Number(bounds.from),
      to = Number(bounds.to)
    const label = (t: number) =>
      props.market.period >= 1440 ? dateTime(t).slice(0, 10) : dateTime(t).slice(5, 16)
    visible.value = label(from) + ' – ' + label(to)
  })
  chart.subscribeCrosshairMove((e) => {
    hovered.value = typeof e.time === 'number' ? e.time : undefined
  })
  watch(line, (v) => {
    candles.applyOptions({ visible: !v })
    closes.applyOptions({ visible: v })
  })
  watch([short, long], (vis) => averages.forEach((s, i) => s.applyOptions({ visible: vis[i] })))
  watch(
    precision,
    (p) => {
      for (const s of [candles, closes, ...averages])
        s.applyOptions({ priceFormat: { type: 'price', precision: p, minMove: 10 ** -p } })
    },
    { immediate: true },
  )
  let rendered = 0,
    head = 0
  render = (reset) => {
    const all = current.value ? [...bars.value, current.value] : bars.value
    const rebuild = reset || !all.length || all[0].time !== head || all.at(-1)!.time < rendered
    const points = all.map((b) => ({ ...b, time: b.time as UTCTimestamp }))
    const values = points.map((b) => ({ time: b.time, value: b.close }))
    if (rebuild) {
      candles.setData(points)
      closes.setData(values)
    } else
      points.forEach((b, i) => {
        if (b.time >= rendered) {
          candles.update(b)
          closes.update(values[i])
        }
      })
    averages.forEach((series, i) => {
      let ema = points[0]?.close ?? 0
      const avg = points.map((b) => ({ time: b.time, value: (ema += ((b.close - ema) * 2) / (i ? 22 : 10)) }))
      if (rebuild) series.setData(avg)
      else for (const point of avg) if (point.time >= rendered) series.update(point)
    })
    rendered = all.at(-1)?.time ?? 0
    head = all[0]?.time ?? 0
    if (reset && points.length) goLive()
  }
  watch(
    () => [props.market.symbol, props.market.period],
    () => refresh(true),
    { immediate: true },
  )
  watch(
    () => props.online,
    () => refresh(),
  )
})
onUnmounted(() => {
  sequence++
  clearTimeout(timer)
  clearInterval(ticker)
  document.removeEventListener('keydown', escape)
  document.removeEventListener('visibilitychange', visibility)
  chart.remove()
})
</script>
<template>
  <section class="panel chart" :class="{ full }" aria-label="Gráfico de Deriv">
    <div class="chart-row">
      <div class="quote">
        <slot />
        <strong v-if="last">{{ format(last.close) }}</strong>
        <b
          v-if="last"
          :class="change >= 0 ? 'positive' : 'negative'"
          title="Variación desde la apertura de esta vela"
          >{{ change > 0 ? '+' : '' }}{{ change.toFixed(3) }}%</b
        >
      </div>
      <div class="tools">
        <button
          aria-label="Velas japonesas"
          title="Velas japonesas"
          :aria-pressed="!line"
          @click="line = false"
        >
          <CandlestickChart :size="17" />
        </button>
        <button
          aria-label="Línea de cierres"
          title="Línea de cierres"
          :aria-pressed="line"
          @click="line = true"
        >
          <ChartLine :size="17" />
        </button>
        <button title="Actualizar gráfico" aria-label="Actualizar gráfico" @click="refresh(false, true)">
          <RefreshCw :size="16" />
        </button>
        <button :aria-label="full ? 'Reducir gráfico' : 'Ampliar gráfico'" @click="full = !full">
          <component :is="full ? Minimize : Maximize" :size="16" />
        </button>
      </div>
    </div>
    <div class="intervals" role="group" aria-label="Intervalo de vela">
      <button v-for="p in derivPeriods" :key="p" :aria-pressed="market.period === p" @click="emit('period', p)">
        {{ timeLabel(p) }}
      </button>
    </div>
    <div class="values" v-if="focused">
      <time>{{ dateTime(focused.time).slice(0, 16) }} · {{ zoneLabel }}</time>
      <span
        >Apertura <b>{{ format(focused.open) }}</b></span
      >
      <span
        >Máx. <b>{{ format(focused.high) }}</b></span
      >
      <span
        >Mín. <b>{{ format(focused.low) }}</b></span
      >
      <span
        >Cierre
        <b :class="focused.close >= focused.open ? 'positive' : 'negative'">{{
          format(focused.close)
        }}</b></span
      >
    </div>
    <div class="chart-row indicators">
      <div class="tools">
        <button :aria-pressed="short" @click="short = !short"><i />EMA 9</button>
        <button :aria-pressed="long" @click="long = !long"><i />EMA 21</button>
      </div>
      <span v-if="live" class="positive">En formación · {{ countdown }}</span>
      <span v-else-if="!loading">Último cierre disponible</span>
    </div>
    <div
      ref="area"
      class="canvas"
      role="img"
      :aria-label="(line ? 'Línea' : 'Velas') + ' de ' + market.symbol + ' · ' + timeLabel(market.period)"
    />
    <div v-if="!last" class="empty" role="status">
      {{ loading ? 'Cargando velas de Deriv…' : warning || 'Sin velas disponibles' }}
    </div>
    <div v-else-if="warning" class="hint" role="status">{{ warning }}</div>
    <div class="chart-row extent" v-if="visible && bars.length">
      <span>{{ visible }} · {{ zoneLabel }}</span
      ><span>{{ bars.length }} velas cerradas</span>
    </div>
    <div class="chart-row footer">
      <div class="tools" role="group" aria-label="Rango visible">
        <span>Vista</span>
        <button v-for="[mins, label] in ranges" :key="mins" @click="range(mins)">{{ label }}</button>
        <button @click="range(0)" :title="bars.length + ' velas cerradas'">Todo</button>
      </div>
      <div class="tools">
        <button aria-label="Alejar" @click="zoom(0.75)"><Minus :size="15" /></button>
        <button aria-label="Acercar" @click="zoom(1.33)"><Plus :size="15" /></button>
        <button @click="goLive"><LocateFixed :size="15" />Última vela</button>
      </div>
    </div>
  </section>
</template>
<style scoped>
.chart {
  position: relative;
  min-width: 0;
  padding: 18px 20px 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-variant-numeric: tabular-nums;
}
.chart.full {
  position: fixed;
  inset: 0;
  z-index: 30;
  border-radius: 0;
  overflow: auto;
}
.chart-row,
.tools,
.quote,
.intervals,
.values {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.chart-row {
  justify-content: space-between;
}
.quote {
  gap: 12px;
}
.quote strong {
  font-size: 18px;
  letter-spacing: -0.4px;
}
.quote b {
  font-size: 13px;
}
button {
  color: var(--muted);
  font-weight: 560;
  font-size: 12px;
  gap: 5px;
  padding: 7px 8px;
  border-radius: 6px;
}
button:hover {
  background: #f1f5fa;
  color: var(--ink);
}
button[aria-pressed='true'] {
  background: #eaf1ff;
  color: var(--blue);
}
.intervals {
  border-block: 1px solid var(--line);
  padding: 6px 0;
  gap: 4px;
}
.intervals button {
  min-width: 36px;
}
.values,
.indicators,
.footer {
  font-size: 12px;
  color: var(--muted);
  gap: 6px 14px;
}
.values b {
  font-weight: 600;
  color: var(--ink);
}
.indicators button {
  background: none;
  padding: 3px 6px;
  font-size: 11px;
  color: var(--ink);
}
.indicators button[aria-pressed='false'] {
  opacity: 0.55;
  text-decoration: line-through;
}
.indicators i {
  height: 3px;
  width: 14px;
  background: #3b75f6;
  border-radius: 3px;
}
.indicators button + button i {
  background: #ed9716;
}
.canvas {
  height: clamp(310px, 37vh, 410px);
  flex: 0 0 auto;
  min-width: 0;
  contain: size;
  overflow: hidden;
}
.chart.full .canvas {
  flex: 1;
  min-height: 260px;
}
.empty {
  position: absolute;
  top: 52%;
  width: 90%;
  text-align: center;
  color: var(--muted);
}
.extent {
  font-size: 11px;
  color: var(--muted);
}
.canvas :deep(td) {
  padding: 0;
  border: 0;
}
.footer {
  border-top: 1px solid var(--line);
  padding-top: 6px;
}
.footer .tools {
  gap: 2px;
}
.footer button {
  padding: 7px;
  font-size: 11px;
}
.footer span {
  padding-right: 5px;
}
@media (max-width: 720px) {
  .chart {
    padding: 12px;
    gap: 7px;
  }
  .intervals {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
  }
  .canvas {
    height: 270px;
  }
  .quote {
    gap: 8px;
  }
  .quote strong {
    font-size: 16px;
  }
  .values {
    font-size: 11px;
    gap: 5px 10px;
  }
}
</style>
