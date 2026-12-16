<script setup lang="ts">
import { computed } from 'vue'
import { Wallet, ChartNoAxesCombined, ArrowLeftRight, Crosshair } from 'lucide-vue-next'
import { money, type State } from '../data'
const props = defineProps<{ state: State }>()
const cards = computed(() => {
  const { trades, portfolio } = props.state
  const closed = trades.filter((t) => t.profit !== null).reverse()
  let wins = 0,
    value = 0
  const balance: number[] = [],
    rolling: number[] = [],
    accuracy: number[] = []
  closed.forEach((trade, i) => {
    value += trade.profit!
    wins += Number(trade.profit! > 0)
    balance.push(value)
    rolling.push(value - (balance[i - 12] ?? 0))
    accuracy.push((wins * 100) / (i + 1))
  })
  const buckets = Array(24).fill(0)
  const last = trades[0]?.started ?? 0
  trades.forEach((t) => {
    const i = Math.floor((last - t.started) / 28800)
    if (i < 24) buckets[23 - i]++
  })
  const net = portfolio.balance - 10000
  return [
    {
      label: 'Saldo simulado',
      icon: Wallet,
      value: money(portfolio.balance),
      line: balance.slice(-65),
      tone: 'blue',
      hint: 'Saldo inicial $10,000.00',
    },
    {
      label: 'Rentabilidad',
      icon: ChartNoAxesCombined,
      value: (net > 0 ? '+' : '') + (net / 100).toFixed(2) + '%',
      line: rolling.slice(-65),
      tone: net >= 0 ? 'green' : 'red',
      hint: money(net, true) + ' USD',
    },
    {
      label: 'Operaciones',
      icon: ArrowLeftRight,
      value: trades.length,
      line: buckets,
      tone: 'purple',
      hint: portfolio.open + ' abiertas',
    },
    {
      label: 'Tasa de acierto',
      icon: Crosshair,
      value: (accuracy.at(-1) ?? 0).toFixed(1) + '%',
      line: accuracy.slice(-65),
      tone: 'orange',
      hint: wins + ' de ' + closed.length + ' ganadas',
    },
  ]
})
function path(values: number[]) {
  const data = values.filter((_, i) => i % 2 === 0 || i === values.length - 1)
  const min = Math.min(...data),
    range = Math.max(...data) - min || 1
  return data
    .map(
      (v, i) =>
        (i ? 'L' : 'M') + (i * 108) / (data.length - 1 || 1) + ' ' + (35 - (31 * (v - min)) / range),
    )
    .join(' ')
}
</script>
<template>
  <section class="stats" aria-label="Resumen de la cuenta">
    <article v-for="(item, i) in cards" :key="item.label" class="panel stat" :class="item.tone">
      <h2>
        <span class="chip"><component :is="item.icon" :size="18" /></span>{{ item.label }}
      </h2>
      <strong :class="{ accent: i === 1 }">{{ item.value }}</strong>
      <div class="hint" :class="{ accent: i === 1 }">{{ item.hint }}</div>
      <svg v-if="i !== 2" aria-hidden="true" viewBox="0 0 108 48" preserveAspectRatio="none">
        <defs>
          <linearGradient :id="'fade' + i" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stop-color="currentColor" stop-opacity=".2" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path :d="path(item.line) + ' L108 48 H0 Z'" :fill="'url(#fade' + i + ')'" />
        <path
          :d="path(item.line)"
          fill="none"
          stroke="currentColor"
          stroke-width="2.1"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <svg v-else aria-hidden="true" viewBox="0 0 120 48" preserveAspectRatio="none">
        <rect
          v-for="(v, k) in item.line"
          :key="k"
          :x="k * 5"
          :y="46 - (v * 40) / Math.max(...item.line, 1)"
          width="3.3"
          :height="(v * 40) / Math.max(...item.line, 1)"
          rx="1.3"
          fill="currentColor"
          :opacity="0.48 + k * 0.02"
        />
      </svg>
    </article>
  </section>
</template>
<style scoped>
.stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--gap);
}
.stat {
  position: relative;
  padding: 18px 20px;
}
.stat h2 {
  font-size: 14px;
  color: #536179;
  font-weight: 550;
  display: flex;
  align-items: center;
  gap: 10px;
}
.chip {
  display: grid;
  place-items: center;
  width: 31px;
  height: 31px;
  background: var(--tint);
  color: var(--accent);
  border-radius: 9px;
}
.stat strong {
  display: block;
  font-size: clamp(24px, 2vw, 30px);
  letter-spacing: -1px;
  margin: 12px 0 5px;
  line-height: 1.15;
  font-weight: 680;
}
.accent {
  color: var(--accent);
}
.hint.accent {
  color: #007555;
}
.red .hint.accent {
  color: #c12840;
}
.stat > svg {
  width: 32%;
  height: 44px;
  position: absolute;
  bottom: 17px;
  right: 17px;
  color: var(--accent);
  overflow: visible;
}
.stat:first-child > svg {
  width: 29%;
}
@media (max-width: 1180px) {
  .stat {
    padding: 16px;
  }
  .stat > svg,
  .stat:first-child > svg {
    width: 24%;
    height: 33px;
    right: 12px;
  }
  .stat .hint {
    font-size: 11px;
  }
}
@media (max-width: 990px) {
  .stats {
    grid-template-columns: 1fr 1fr;
  }
  .stat > svg,
  .stat:first-child > svg {
    width: 32%;
    height: 38px;
  }
}
@media (max-width: 580px) {
  .stat {
    padding: 12px;
  }
  .stat h2 {
    gap: 6px;
    font-size: 12px;
  }
  .chip {
    height: 24px;
    width: 24px;
  }
  .stat strong {
    font-size: 21px;
  }
  .green strong.accent {
    color: #007555;
  }
  .stat > svg {
    display: none;
  }
}
@media (max-width: 370px) {
  .stat {
    padding: 10px 8px;
  }
  .stat h2 {
    font-size: 11px;
  }
  .stat strong {
    font-size: 18px;
  }
  .stat .hint {
    font-size: 10px;
  }
}
</style>
