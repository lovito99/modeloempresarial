<script setup lang="ts">
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref, computed, watch } from 'vue'
import { LogOut } from 'lucide-vue-next'
import {
  countdown,
  direction,
  money,
  price,
  sources,
  symbolsFor,
  timeLabel,
  periodsFor,
  type Market,
  type ScanRow,
  type State,
} from '../../data'
import { useRemote } from './remote'
const props = defineProps<{ state: State; market: Market; time: number; minute: number }>()
const PAYOUT = 0.8
const scan = useRemote<ScanRow[]>(() => pathFor(props.state, 'scan'), [() => props.minute])
const quote = (symbol: string, period: number) =>
  scan.data.value?.find((r) => r.symbol === symbol && r.period === period)
const open = computed(() =>
  props.state.trades
    .filter((t) => t.profit === null)
    .map((t) => {
      const q = quote(t.symbol, t.source === 'deriv' ? 1 : t.period)
      const winning = q && t.entry != null && q.time >= t.started ? (t.side === 'BUY' ? q.price > t.entry : q.price < t.entry) : null
      return { ...t, last: q?.price, winning, left: t.expiry - props.time }
    }),
)
const plan = ref({ ...props.market, side: 'BUY', entry: 0, risk: 1, reward: 2 })
const row = computed(() => quote(plan.value.symbol, plan.value.period))
watch(row, (r) => {
  if (r && !plan.value.entry) plan.value.entry = Number(price(r.price))
})
const levels = computed(() => {
  const r = row.value
  if (!r || !plan.value.entry) return
  const atr = r.atr * r.price
  const sign = plan.value.side === 'BUY' ? 1 : -1
  return {
    atr,
    stop: plan.value.entry - sign * plan.value.risk * atr,
    target: plan.value.entry + sign * plan.value.reward * atr,
    ratio: plan.value.reward / plan.value.risk,
  }
})
</script>
<template>
  <div class="two">
    <section class="panel box">
      <h2><LogOut :size="20" class="blue-text" />Exit Planner · abiertas</h2>
      <p>
        Compara el precio de entrada con el último cierre. El resultado definitivo se conoce al vencimiento.
      </p>
      <div v-if="!open.length" class="state">No hay operaciones abiertas.</div>
      <div v-else class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Operación</th>
              <th class="num">Entrada</th>
              <th class="num">Último</th>
              <th>Estado</th>
              <th class="num">Vence en</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="t in open" :key="t.id">
              <td>
                {{ direction(t.side) }} {{ t.symbol }} · {{ timeLabel(t.period) }}<br /><small
                  >{{ sources[t.source] }} · {{ money(t.stake) }}</small
                >
              </td>
              <td class="num">{{ t.entry == null ? '—' : price(t.entry) }}</td>
              <td class="num">{{ t.last ? price(t.last) : '—' }}</td>
              <td>
                <span v-if="t.winning !== null" class="badge" :class="t.winning ? 'positive' : 'negative'">
                  {{ t.winning ? 'Gana ' + money(t.payout != null ? t.payout - t.stake : t.stake * PAYOUT, true) : 'Pierde ' + money(-t.stake) }}
                </span>
              </td>
              <td class="num">{{ t.left > 0 ? countdown(t.left) : 'Liquidando…' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section class="panel box">
      <h2>Plan de salida por ATR</h2>
      <p>
        Niveles de invalidación y objetivo a partir del ATR de 14 velas. Sirven de referencia para
        evaluar otra entrada. Los contratos siguen abiertos hasta el vencimiento.
      </p>
      <div class="fields">
        <label
          >Activo<select v-model="plan.symbol" @change="plan.entry = 0">
            <option v-for="s in symbolsFor(state)" :key="s">{{ s }}</option>
          </select></label
        >
        <label
          >Intervalo<select v-model="plan.period" @change="plan.entry = 0">
            <option v-for="p in periodsFor(state)" :key="p" :value="p">{{ timeLabel(p) }}</option>
          </select></label
        >
        <label
          >Dirección<select v-model="plan.side">
            <option value="BUY">Compra</option>
            <option value="SELL">Venta</option>
          </select></label
        >
        <label>Entrada<input type="number" step="any" min="0" v-model.number="plan.entry" /></label>
        <label>Stop (× ATR)<input type="number" step=".25" min=".25" max="10" v-model.number="plan.risk" /></label>
        <label>Objetivo (× ATR)<input type="number" step=".25" min=".25" max="20" v-model.number="plan.reward" /></label>
      </div>
      <div v-if="!levels" class="state">Cargando el ATR…</div>
      <template v-else>
        <div class="metric">ATR (14)<b>{{ price(levels.atr) }}</b></div>
        <div class="metric">Stop de invalidación<b class="negative">{{ price(levels.stop) }}</b></div>
        <div class="metric">Objetivo<b class="positive">{{ price(levels.target) }}</b></div>
        <div class="metric">Relación beneficio/riesgo<b>{{ levels.ratio.toFixed(2) }} : 1</b></div>
      </template>
    </section>
  </div>
</template>
