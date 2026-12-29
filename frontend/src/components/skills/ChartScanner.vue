<script setup lang="ts">
import { pathFor } from '../../data'
defineOptions({ inheritAttrs: false })
import { ref, computed } from 'vue'
import { ScanSearch, RefreshCw } from 'lucide-vue-next'
import { periodsFor, price, timeLabel, type State, type Market, type ScanRow } from '../../data'
import { useRemote } from './remote'
const props = defineProps<{ minute: number; state: State }>()
const emit = defineEmits<{ open: [Market] }>()
const period = ref<number | ''>('')
const { data, error, busy, load } = useRemote<ScanRow[]>(() => pathFor(props.state, 'scan'), [() => props.minute])
const rows = computed(() =>
  (data.value ?? [])
    .filter((r) => period.value === '' || r.period === period.value)
    .sort((a, b) => Math.abs(b.score) - Math.abs(a.score)),
)
const tone = (score: number) => (score >= 20 ? 'positive' : score <= -20 ? 'negative' : 'neutral')
</script>
<template>
  <section class="panel box">
    <div class="section-head">
      <h2><ScanSearch :size="20" class="blue-text" />Chart Scanner</h2>
      <button class="icon" aria-label="Actualizar" :disabled="busy" @click="load"><RefreshCw :size="18" /></button>
    </div>
    <p>
      Revisa los activos e intervalos disponibles y ordena por fuerza de la señal técnica. La puntuación
      combina medias móviles y MACD (60%) con el RSI (40%). Pulsa una fila para abrirla en la terminal.
    </p>
    <div class="fields">
      <label
        >Intervalo<select v-model="period">
          <option value="">Todos</option>
          <option v-for="p in periodsFor(state)" :key="p" :value="p">{{ timeLabel(p) }}</option>
        </select></label
      >
    </div>
    <p v-if="error" class="negative" role="alert">{{ error }}</p>
    <div v-else-if="!data" class="state" role="status">Escaneando gráficos…</div>
    <div v-else class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Activo</th>
            <th class="num">Precio</th>
            <th class="num">Cambio 20 velas</th>
            <th>Puntuación</th>
            <th>Estado</th>
            <th class="num">RSI</th>
            <th class="num">ADX</th>
            <th>Señales</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in rows"
            :key="r.symbol + r.period"
            class="clickable"
            tabindex="0"
            @click="emit('open', { symbol: r.symbol, period: r.period })"
            @keydown.enter="emit('open', { symbol: r.symbol, period: r.period })"
          >
            <td>
              <b>{{ r.symbol }}</b> · {{ timeLabel(r.period) }}
              <small v-if="state.account==='deriv' && r.time+120*r.period <= minute*60"> · Histórico</small>
            </td>
            <td class="num">{{ price(r.price) }}</td>
            <td class="num" :class="r.change >= 0 ? 'positive' : 'negative'">
              {{ (r.change >= 0 ? '+' : '') + (r.change * 100).toFixed(3) }}%
            </td>
            <td>
              <div class="actions">
                <div class="bar"><i :class="tone(r.score)" :style="{ width: Math.abs(r.score) + '%' }" /></div>
                <b :class="tone(r.score)">{{ r.score }}</b>
              </div>
            </td>
            <td><span class="badge" :class="tone(r.score)">{{ r.label }}</span></td>
            <td class="num">{{ r.rsi.toFixed(0) }}</td>
            <td class="num">{{ r.adx.toFixed(0) }}</td>
            <td>
              <div class="tags">
                <span v-for="f in r.flags" :key="f" class="badge neutral">{{ f }}</span>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="hint">{{ state.account === 'deriv' ? 'Últimos cierres de Deriv guardados en PostgreSQL.' : 'Precios sintéticos del simulador.' }} La puntuación no es una probabilidad.</p>
  </section>
</template>
