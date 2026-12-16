<script setup lang="ts">
import IQOptionLogin from './IQOptionLogin.vue'
import { ArrowLeft, ExternalLink, Unplug, Wallet, LogIn, LogOut } from 'lucide-vue-next'

document.title = 'Angelo · DEMO de IQ Option'
</script>

<template>
  <header>
    <div class="wrap top">
      <a class="brand" href="/"><img src="/mark.svg" alt="" />Angelo</a>
      <a class="link" href="/"><ArrowLeft :size="16" />Simulador local</a>
    </div>
  </header>
  <main>
    <article class="panel">
      <div class="eyebrow">
        <span>IQ Option</span>
        <span class="status neutral"><Unplug :size="14" />Sin vincular</span>
      </div>
      <h1>Cuenta de práctica</h1>
      <p>Usa tu cuenta habitual de IQ Option para operar con fondos virtuales en su plataforma.</p>
      <IQOptionLogin />
      <ol>
        <li>
          <LogIn :size="20" />
          <div>
            <h2>Inicia sesión en IQ Option</h2>
            <p>
              Abre <a href="https://iqoption.com/es/profile" target="_blank" rel="noopener noreferrer">tu perfil en IQ Option</a>.
              Si ves tus datos, ya iniciaste sesión. Si te pide iniciar sesión, hazlo en el sitio oficial.
            </p>
          </div>
        </li>
        <li>
          <Wallet :size="20" />
          <div>
            <h2>Selecciona el saldo de práctica</h2>
            <p>En la sala de trading, comprueba que el saldo seleccionado sea DEMO antes de operar.</p>
          </div>
        </li>
        <li>
          <LogOut :size="20" />
          <div>
            <h2>Cierra sesión en IQ Option</h2>
            <p>Volver a Angelo o cerrar esta página no cierra tu sesión en el bróker.</p>
          </div>
        </li>
      </ol>

      <a
        class="link"
        href="https://iqoption.com/es/demo-trading"
        target="_blank"
        rel="noopener noreferrer"
      >
        Guía de la cuenta DEMO <ExternalLink :size="14" />
      </a>
    </article>
    <p class="note">
      Este acceso abre el sitio oficial. Angelo no recibe tu sesión, saldo ni historial y no puede enviar
      órdenes a IQ Option. Si activaste el bot local, sigue trabajando solo en el simulador.
    </p>
  </main>
</template>

<style scoped>
a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
}
.top,
.eyebrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
main {
  width: min(92%, 550px);
  margin: clamp(20px, 6vh, 70px) auto 30px;
}
article {
  padding: clamp(20px, 4vw, 36px);
}
.eyebrow {
  margin-bottom: 16px;
  font-weight: 650;
  color: var(--blue);
}
p {
  color: #536179;
  line-height: 1.6;
  margin-top: 8px;
}
ol {
  padding: 22px 0;
  border-block: 1px solid var(--line);
  margin: 22px 0 0;
  display: grid;
  gap: 20px;
}
li {
  display: flex;
  align-items: flex-start;
  gap: 14px;
}
li svg {
  flex-shrink: 0;
  color: var(--blue);
}
h2 {
  font-size: 15px;
}
li p a {
  color: var(--blue);
  text-decoration: underline;
}
li p {
  margin-top: 4px;
  font-size: 13px;
}
article .login {
  margin-top: 20px;
}
article > a {
  width: 100%;
  height: 44px;
}
article .link {
  margin-top: 12px;
  height: 24px;
}
.note {
  font-size: 13px;
  padding: 8px;
}
</style>
