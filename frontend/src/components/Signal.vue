<script setup lang="ts">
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
import { color, direction, type Analysis } from '../data'
defineProps<{ data?: Analysis }>()
defineEmits(['info'])
const icons: Record<string, any> = { XGBoost: Layers, LightGBM: Leaf, 'Random Forest': Trees }
</script>
<template>
  <section class="panel signal">
    <div class="section-head">
      <h2><Sparkles class="blue-text" :size="20" />Señal de IA</h2>
      <button class="icon" aria-label="Cómo se calcula la señal" @click="$emit('info')">
        <Info :size="18" />
      </button>
    </div>
    <template v-if="data">
      <div class="meter" :class="color(data.side)">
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
      <div class="verdict" :class="color(data.side)">
        <component
          :is="data.side === 'BUY' ? ArrowUpRight : data.side === 'SELL' ? ArrowDownRight : Minus"
          :size="20"
          :stroke-width="2.5"
        />
        {{ direction(data.side).toUpperCase() }}
      </div>
      <div class="breakdown">
        <h3>Predicciones por modelo</h3>
        <div v-for="model in data.models" :key="model.name" class="row">
          <component :is="icons[model.name]" :size="18" :class="model.name.split(' ')[0]" />
          <span>{{ model.name }}</span>
          <small :class="color(model.side)">{{ direction(model.side) }}</small>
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
  width: 202px;
  margin: 12px auto 0;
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
  font-size: 34px;
  letter-spacing: -1.5px;
  line-height: 1.28;
  font-weight: 690;
}
.verdict {
  display: flex;
  align-items: center;
  gap: 6px;
  border-radius: 8px;
  font-size: 14px;
  letter-spacing: 0.4px;
  font-weight: 700;
  margin: 16px auto 20px;
  padding: 7px 17px;
  background: var(--soft);
}
.breakdown {
  border-top: 1px solid var(--line);
  padding-top: 18px;
}
h3 {
  font-size: 14px;
  font-weight: 620;
  margin-bottom: 10px;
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
