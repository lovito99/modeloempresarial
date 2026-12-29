<script setup lang="ts">
import { clock, dateTime } from '../time'
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { ChevronDown, Maximize, Minimize, SlidersHorizontal } from 'lucide-vue-next'
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type UTCTimestamp,
  type IChartApi,
} from 'lightweight-charts'
import { price, timeLabel, periods, symbols, type Analysis } from '../data'
import Flags from './Flags.vue'

const props = defineProps<{ data?: Analysis }>()
const symbol = defineModel<string>('symbol', { required: true })
const period = defineModel<number>('period', { required: true })
const area = ref<HTMLDivElement>(),
  full = ref(false),
  tools = ref(false)
const show = ref([true, true, true])
const names = ['EMA 9', 'EMA 21', 'Volumen']
const colors = ['#336cff', '#f5a015', '#98a7bf']
const up = '#0bb486',
  down = '#fa5363'
const last = computed(() => props.data?.candles.at(-1)?.close)
const delta = computed(() => ((last.value ?? 1) / (props.data?.candles.at(-73)?.close ?? 1) - 1) * 100)
let chart: IChartApi
function escape(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    tools.value = false
    full.value = false
  }
}
onMounted(() => {
  document.addEventListener('keydown', escape)
  chart = createChart(area.value!, {
    autoSize: true,
    layout: { fontFamily: 'Inter Variable, sans-serif', fontSize: 11, textColor: '#66758a' },
    grid: { vertLines: { color: '#f0f3f7' }, horzLines: { color: '#edf1f7' } },
    localization: { timeFormatter: (t: UTCTimestamp) => dateTime(t).slice(0, 16) },
    timeScale: {
      tickMarkFormatter: (t: UTCTimestamp) => typeof t === 'number' ? clock(t).slice(0, 5) : null,
      timeVisible: true,
      secondsVisible: false,
      borderVisible: false,
      rightOffset: 5,
      barSpacing: 9,
      minBarSpacing: 3,
      fixLeftEdge: true,
    },
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.08, bottom: 0.22 } },
    handleScroll: { vertTouchDrag: false },
    crosshair: {
      vertLine: { labelBackgroundColor: '#334155' },
      horzLine: { labelBackgroundColor: '#334155' },
    },
  })
  const candles = chart.addSeries(CandlestickSeries, {
    upColor: up,
    downColor: down,
    borderVisible: false,
    wickUpColor: up,
    wickDownColor: down,
    priceLineStyle: LineStyle.Dashed,
  })
  const lines = [0, 1].map((i) =>
    chart.addSeries(LineSeries, {
      color: colors[i],
      priceLineVisible: false,
      lastValueVisible: false,
      lineWidth: 2,
      crosshairMarkerVisible: false,
    }),
  )
  const volume = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume',
    priceFormat: { type: 'volume' },
    priceLineVisible: false,
    lastValueVisible: false,
  })
  volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0.01 } })
  watch(
    show,
    () => [...lines, volume].forEach((serie, i) => serie.applyOptions({ visible: show.value[i] })),
    { deep: true },
  )
  let market = ''
  watch(
    () => props.data,
    (data) => {
      if (!data) return
      const bars = data.candles.map((c) => ({ ...c, time: c.time as UTCTimestamp }))
      const precision = symbol.value === 'USD/JPY' ? 3 : 5
      const fmt = { type: 'price' as const, precision, minMove: 10 ** -precision }
      candles.applyOptions({ priceFormat: fmt })
      candles.setData(bars)
      lines.forEach((line, i) => {
        line.applyOptions({ priceFormat: fmt })
        let ema = bars[0].close
        line.setData(
          bars.map((c) => ({ time: c.time, value: (ema += ((c.close - ema) * 2) / (i ? 22 : 10)) })),
        )
      })
      volume.setData(
        bars.map((c) => ({
          time: c.time,
          value: c.volume,
          color: c.close >= c.open ? '#a4e5d6' : '#ffb7be',
        })),
      )
      if (market !== symbol.value + period.value) {
        market = symbol.value + period.value
        chart.timeScale().scrollToPosition(5, false)
      }
    },
    { immediate: true },
  )
})
onUnmounted(() => {
  document.removeEventListener('keydown', escape)
  chart.remove()
})
</script>
<template>
  <section class="panel market" :class="{ full }" aria-label="Mercado simulado" @click="tools = false">
    <div class="market-head">
      <div class="quote">
        <label class="pair">
          <Flags :pair="symbol" />{{ symbol }}<ChevronDown :size="16" />
          <select v-model="symbol" aria-label="Par de divisas">
            <option v-for="s in symbols" :key="s">{{ s }}</option>
          </select>
        </label>
        <template v-if="last"
          ><strong>{{ price(last) }}</strong
          ><span :class="delta >= 0 ? 'positive' : 'negative'" title="Variación de las últimas 72 velas"
            >{{ delta >= 0 ? '+' : '' }}{{ delta.toFixed(2) }}%</span
          ></template
        >
      </div>
      <div class="actions">
        <div class="periods">
          <button v-for="p in periods" :key="p" :aria-pressed="period === p" @click="period = p">
            {{ timeLabel(p) }}
          </button>
        </div>
        <div
          class="tool-menu"
          @click.stop
          @focusout="
            !($event.currentTarget as HTMLElement).contains($event.relatedTarget as Node) &&
            (tools = false)
          "
        >
          <button class="icon" aria-label="Indicadores" :aria-expanded="tools" @click="tools = !tools">
            <SlidersHorizontal :size="17" />
          </button>
          <div class="popover" v-if="tools">
            <label v-for="(n, i) in names" :key="n"
              ><input type="checkbox" v-model="show[i]" />{{ n }}</label
            >
          </div>
        </div>
        <button
          class="icon"
          :aria-label="full ? 'Reducir gráfico' : 'Ampliar gráfico'"
          @click="full = !full"
        >
          <component :is="full ? Minimize : Maximize" :size="17" />
        </button>
      </div>
    </div>
    <div class="legend">
      <template v-for="(n, i) in names" :key="n"
        ><span v-if="show[i]"><i :style="{ background: colors[i] }" />{{ n }}</span></template
      >
    </div>
    <div ref="area" class="canvas" />
    <div v-if="!data" class="loading">Cargando mercado…</div>
  </section>
</template>
<style scoped>
.market {
  padding: 18px 12px 9px 18px;
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.market.full {
  position: fixed;
  inset: 0;
  border-radius: 0;
  z-index: 9;
}
.market-head,
.quote,
.actions,
.pair,
.periods,
.legend,
.legend span {
  display: flex;
  align-items: center;
}
.market-head {
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.quote {
  gap: 12px;
}
.pair {
  gap: 8px;
  position: relative;
  font-weight: 680;
  font-size: 17px;
  letter-spacing: -0.45px;
}
.pair:focus-within {
  outline: 2px solid var(--blue);
}
.pair select {
  position: absolute;
  inset: 0;
  width: 100%;
  opacity: 0;
  cursor: pointer;
}
.quote strong {
  font-weight: 600;
  font-size: 16px;
  border-left: 1px solid var(--line);
  padding-left: 12px;
}
.quote > span {
  font-size: 13px;
  font-weight: 600;
}
.actions {
  gap: 4px;
}
.periods {
  gap: 2px;
  border-right: 1px solid var(--line);
  padding-right: 12px;
  margin-right: 6px;
}
.periods button {
  font-weight: 550;
  font-size: 12px;
  border-radius: 6px;
  padding: 7px 9px;
  color: var(--muted);
}
.periods button:hover {
  background: #f6f8fc;
}
.periods button[aria-pressed='true'] {
  background: #eaf1ff;
  color: var(--blue);
}
.legend {
  height: 42px;
  gap: 18px;
  color: #596980;
  font-size: 12px;
}
.legend span {
  gap: 6px;
}
.legend i {
  width: 15px;
  height: 3px;
  border-radius: 3px;
}
.legend span:last-child i {
  width: 9px;
  height: 9px;
  border-radius: 2px;
}
.tool-menu {
  position: relative;
}
.popover label {
  display: flex;
  gap: 9px;
  padding: 9px;
  cursor: pointer;
}
.canvas {
  flex: 1;
  min-height: 320px;
}
.loading {
  position: absolute;
  inset: 90px 10px 10px;
  z-index: 2;
}
@media (max-width: 1180px) {
  .market {
    padding: 12px 10px;
  }
  .pair {
    font-size: 15px;
  }
  .quote {
    gap: 8px;
  }
  .periods button {
    padding: 7px;
  }
  .canvas {
    min-height: 280px;
  }
}
@media (max-width: 580px) {
  .actions {
    width: 100%;
    justify-content: space-between;
  }
  .periods {
    flex: 1;
    justify-content: space-around;
    padding-right: 5px;
    margin-right: 0;
  }
  .periods button {
    padding: 6px;
  }
  .quote strong {
    font-size: 14px;
    padding-left: 6px;
  }
  .quote > span {
    font-size: 12px;
  }
  .legend {
    font-size: 11px;
  }
  .pair {
    gap: 5px;
  }
  .flags {
    font-size: 20px;
  }
}
</style>
