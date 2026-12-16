<script setup lang="ts">
import eu from 'flag-icons/flags/1x1/eu.svg'
import us from 'flag-icons/flags/1x1/us.svg'
import gb from 'flag-icons/flags/1x1/gb.svg'
import jp from 'flag-icons/flags/1x1/jp.svg'
import au from 'flag-icons/flags/1x1/au.svg'
defineProps<{ pair: string }>()
const flags: Record<string, string> = { EUR: eu, USD: us, GBP: gb, JPY: jp, AUD: au }
</script>
<template>
  <span class="flags"><img v-for="key in pair.split('/')" :key="key" :src="flags[key]" alt="" /></span>
</template>
<style scoped>
.flags {
  display: inline-flex;
  align-items: center;
  font-size: 24px;
}
img {
  width: 1em;
  height: 1em;
  box-shadow:
    0 0 0 1.5px white,
    0 0 0 2px #dce3ec;
  border-radius: 50%;
}
img + img {
  margin-left: -0.32em;
}
</style>
