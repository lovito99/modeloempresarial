<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'

defineProps<{ compact?: boolean }>()
</script>

<template>
  <a
    :class="compact ? 'link' : 'primary login'"
    href="https://iqoption.com/es/login"
    target="_blank"
    rel="noopener noreferrer"
    title="Se abre iqoption.com en otra pestaña"
  >
    Iniciar sesión en IQ Option <ExternalLink :size="16" aria-hidden="true" />
  </a>
</template>

<style scoped>
a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  white-space: nowrap;
}
.login {
  width: 100%;
  height: 44px;
}
a:focus-visible {
  outline: 3px solid #6594f8;
  outline-offset: 2px;
}
</style>
