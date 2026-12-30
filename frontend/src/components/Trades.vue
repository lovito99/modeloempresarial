<script setup lang="ts">
import { dateTime, zoneLabel } from '../time'
import { ref, computed } from 'vue'
import { ArrowRight, ArrowUpRight, ArrowDownRight, Download, History } from 'lucide-vue-next'
import { type State, type Trade, money, price, clock, day, timeLabel, symbolsFor, color, direction, sources } from '../data'
import Flags from './Flags.vue'
const props = defineProps<{ state: State; trades: Trade[]; all?: boolean }>()
defineEmits(['more'])
const filter = ref(''),
  source = ref(''),
  count = ref(20)
const filtered = computed(() =>
  props.trades.filter(
    (t) =>
      (!filter.value || t.symbol === filter.value) &&
      (!source.value || source.value === t.source),
  ),
)
function download() {
  const lines = filtered.value.map((t) =>
    [
      t.id,
      dateTime(t.started),
      t.symbol,
      t.period,
      t.side,
      t.entry,
      t.stake,
      t.profit,
      sources[t.source],
    ].join(','),
  )
  const url = URL.createObjectURL(
    new Blob(
      [['ID,Fecha ' + zoneLabel.value + ',Activo,Minutos,Señal,Entrada,Importe,Resultado,Origen', ...lines].join('\n')],
      { type: 'text/csv' },
    ),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'operaciones-' + props.state.account + '.csv'
  a.click()
  URL.revokeObjectURL(url)
}
</script>
<template>
  <section class="panel trades">
    <div class="section-head">
      <h2>
        <History :size="19" class="blue-text" />{{
          all ? 'Historial de operaciones' : 'Últimas operaciones'
        }}
      </h2>
      <button v-if="!all" class="link" @click="$emit('more')">
        Ver todas <ArrowRight :size="16" />
      </button>
      <div class="filters" v-else>
        <select v-model="filter" aria-label="Filtrar activo">
          <option value="">Todos los activos</option>
          <option v-for="s in symbolsFor(state)" :key="s">{{ s }}</option>
        </select>
        <select v-if="state.account==='local'" v-model="source"  aria-label="Filtrar origen">
          <option value="">Todo origen</option>
          <option value="sample">Ejemplo</option>
          <option value="bot">Bot</option>
          <option value="manual">Manual</option>
        </select>
        <button class="secondary" @click="download"><Download :size="16" />CSV</button>
      </div>
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="Tabla de operaciones">
      <table>
        <thead>
          <tr>
            <th>Activo</th>
            <th>Dirección</th>
            <th>Hora ({{ zoneLabel }})</th>
            <th>Duración</th>
            <th>Entrada</th>
            <th>Importe</th>
            <th>Resultado</th>
            <th>Estado</th>
            <th v-if="all">Origen</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="t in filtered.slice(0, all ? count : 5)" :key="t.id">
            <td>
              <div class="asset"><Flags v-if="state.account==='local'" :pair="t.symbol" />{{ t.symbol }}</div>
            </td>
            <td>
              <span class="side" :class="color(t.side)"
                ><component :is="t.side === 'BUY' ? ArrowUpRight : ArrowDownRight" :size="16" />{{
                  direction(t.side)
                }}</span
              >
            </td>
            <td>{{ all ? day(t.started) + ' · ' : '' }}{{ clock(t.started) }}</td>
            <td>{{ timeLabel(t.period) }}</td>
            <td>{{ t.entry == null ? '—' : price(t.entry) }}</td>
            <td>{{ money(t.stake) }}</td>
            <td :class="!t.profit ? '' : t.profit > 0 ? 'positive' : 'negative'">
              {{ t.profit === null ? '—' : money(t.profit, true) }}
            </td>
            <td>
              <span
                class="badge"
                :class="!t.profit ? 'neutral' : t.profit > 0 ? 'positive' : 'negative'"
                >{{ t.profit === null ? 'Abierta' : t.profit === 0 ? 'Sin cambio' : t.profit > 0 ? 'Ganada' : 'Perdida' }}</span
              >
            </td>
            <td v-if="all">{{ sources[t.source] }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="empty" v-if="!filtered.length">No hay operaciones para esta selección.</p>
    <button v-if="all && count < filtered.length" class="link more" @click="count += 20">
      Mostrar más operaciones
    </button>
  </section>
</template>
<style scoped>
.section-head {
  padding: 18px 22px;
  flex-wrap: wrap;
  gap: 12px;
}
.scroll {
  overflow-x: auto;
}
table {
  border-collapse: collapse;
  width: 100%;
  text-align: left;
  white-space: nowrap;
  font-size: 13px;
  color: #455570;
}
td,
th {
  padding: 13px 22px;
  border-top: 1px solid #edf0f5;
}
th {
  font-weight: 500;
  color: #5d6c83;
  background: #f9fbfe;
  font-size: 12px;
}
.asset,
.side,
.filters {
  display: flex;
  align-items: center;
  gap: 10px;
}
.asset {
  color: var(--ink);
  font-weight: 600;
}
.flags {
  font-size: 19px;
}
.side {
  gap: 4px;
  font-weight: 550;
}
td.positive,
td.negative {
  font-weight: 600;
}
.filters {
  flex-wrap: wrap;
}
.more,
.empty {
  margin: 18px auto;
  text-align: center;
}
@media (max-width: 780px) {
  td,
  th {
    padding: 12px;
  }
  .section-head {
    padding: 16px 12px;
  }
  .section-head h2 {
    font-size: 15px;
  }
  .link {
    font-size: 12px;
  }
  .filters {
    gap: 6px;
  }
}
</style>
