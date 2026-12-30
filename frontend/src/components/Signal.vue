<script setup lang="ts">
import { computed } from 'vue'
import {
  Sparkles,
  Info,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  Layers,
  Leaf,
  Trees,
} from 'lucide-vue-next'
import { color, type Analysis } from '../data'
const props = defineProps<{ data?: Analysis; threshold: number }>()
defineEmits(['info'])
const icons: Record<string, any> = { XGBoost: Layers, LightGBM: Leaf, 'Random Forest': Trees }
const movement = (side: string) => side === 'BUY' ? 'Subida' : side === 'SELL' ? 'Bajada' : 'Neutral'
const verdict = computed(() => {
  const { data, threshold } = props
  if (!data) return
  if (data.stale) {
    return { side: 'HOLD', icon: Minus, title: 'Sin señal actual', detail: 'Falta un cierre reciente. Los datos son históricos.' }
  }
  const { side, confidence } = data
  if (side === 'BUY' || side === 'SELL') {
    return {
      side,
      icon: side === 'BUY' ? ArrowUpRight : ArrowDownRight,
      title: movement(side),
      detail: side === 'BUY'
        ? 'La IA prevé un cierre más alto en la próxima vela.'
        : 'La IA prevé un cierre más bajo en la próxima vela.',
    }
  }
  const minimum = Math.round(threshold * 100)
  return {
    side,
    icon: Minus,
    title: 'Esperar · Sin entrada',
    detail: confidence < minimum
      ? `La confianza no alcanza el mínimo del ${minimum}%.`
      : 'No hay una señal clara de subida ni de bajada.',
  }
})
</script>
<template>
  <section class="panel signal">
    <div class="section-head">
      <h2><Sparkles class="blue-text" :size="20" />Señal de IA</h2>
      <button class="icon" aria-label="Cómo se calcula la señal" @click="$emit('info')">
        <Info :size="18" />
      </button>
    </div>
    <template v-if="data && verdict">
      <div class="verdict" :class="color(verdict.side)" role="status" aria-atomic="true">
        <strong>
          <component :is="verdict.icon" :size="21" :stroke-width="2.5" aria-hidden="true" />
          {{ verdict.title }}
        </strong>
        <p>{{ verdict.detail }}</p>
      </div>
      <div class="meter" :class="color(verdict.side)">
        <svg viewBox="0 0 224 122" aria-hidden="true">
          <path
            d="M12 112 A100 100 0 0 1 212 112"
            fill="none"
            stroke="#eaf0f6"
            stroke-width="16"
            stroke-linecap="round"
          />
          <path
            d="M12 112 A100 100 0 0 1 212 112"
            fill="none"
            stroke="currentColor"
            stroke-width="16"
            stroke-linecap="round"
            pathLength="100"
            :stroke-dasharray="data.confidence + ' 100'"
          />
        </svg>
        <div>
          <strong>{{ data.confidence.toFixed(1) }}%</strong><span>Confianza</span>
        </div>
      </div>
      <div class="breakdown">
        <h3>Predicciones por modelo</h3>
        <div v-for="model in data.models" :key="model.name" class="row">
          <component :is="icons[model.name]" :size="18" :class="model.name.split(' ')[0]" />
          <span>{{ model.name }}</span>
          <small :class="color(model.side)">{{ movement(model.side) }}</small>
          <b>{{ model.confidence.toFixed(1) }}%</b>
        </div>
      </div>
    </template>
    <div v-else class="loading" role="status">Calculando señal…</div>
  </section>
</template>
<style scoped>
.signal {
  padding: 16px 22px 14px;
  display: flex;
  flex-direction: column;
}
.section-head {
  min-height: 32px;
}
.meter {
  position: relative;
  width: 184px;
  margin: 16px auto;
  text-align: center;
}
.meter svg {
  display: block;
  width: 100%;
  color: var(--stroke);
}
.meter div {
  position: absolute;
  bottom: 2%;
  width: 100%;
  color: var(--muted);
  font-size: 13px;
}
.meter strong {
  display: block;
  color: var(--ink);
  font-size: 30px;
  letter-spacing: -1.5px;
  line-height: 1.28;
  font-weight: 690;
}
.verdict {
  margin-top: 12px;
  padding: 12px;
  text-align: center;
  border-radius: 8px;
  background: var(--soft);
}
.verdict strong {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  font-size: 17px;
  letter-spacing: 0.4px;
  text-transform: uppercase;
}
.verdict p {
  margin: 4px 0 0;
  color: inherit;
  font-size: 13px;
  line-height: 1.4;
  text-wrap: balance;
}
.breakdown {
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
.breakdown h3 {
  font-size: 14px;
  font-weight: 620;
  color: var(--ink);
  margin: 0 0 10px;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  font-weight: 520;
  height: 37px;
}
.row span {
  flex: 1;
}
.row small {
  background: var(--soft);
  padding: 4px 9px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
}
.row b {
  width: 49px;
  text-align: right;
  font-size: 13px;
  font-weight: 630;
}
.XGBoost {
  color: #f1842a;
}
.LightGBM {
  color: #0daa7e;
}
.Random {
  color: #8454ee;
}
@media (max-width: 1100px) {
  .signal {
    padding: 15px;
  }
  .row {
    gap: 6px;
  }
}
</style>
