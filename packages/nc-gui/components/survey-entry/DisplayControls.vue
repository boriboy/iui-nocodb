<script setup lang="ts">
import { useNmpDisplay } from '~/composables/useNmpDisplay'

const { settings, canShrink, canGrow, resize } = useNmpDisplay()
</script>

<template>
  <div
    role="group"
    aria-label="Display settings"
    data-row-gate
    class="fixed right-3 bottom-3 z-50 flex items-center gap-1 rounded-full border-1 border-slate-400 bg-white px-1.5 py-1 text-xs font-semibold text-slate-900 shadow-lg"
  >
    <button type="button" class="nmp-display-btn" :disabled="!canShrink" aria-label="Smaller text" @click="resize(-1)">A-</button>
    <span class="min-w-10 text-center" aria-live="polite">{{ Math.round(settings.scale * 100) }}%</span>
    <button type="button" class="nmp-display-btn" :disabled="!canGrow" aria-label="Larger text" @click="resize(1)">A+</button>
    <button type="button" class="nmp-display-btn" :aria-pressed="settings.hc" @click="settings.hc = !settings.hc">
      {{ settings.hc ? 'Normal colours' : 'High contrast' }}
    </button>
  </div>
</template>

<style scoped>
.nmp-display-btn {
  border: 1px solid #94a3b8;
  border-radius: 9999px;
  background: #f8fafc;
  padding: 0.25rem 0.6rem;
}

.nmp-display-btn:hover {
  background: #e2e8f0;
}

.nmp-display-btn:disabled {
  opacity: 0.4;
}

.nmp-display-btn[aria-pressed='true'] {
  background: #000;
  color: #fff;
  border-color: #000;
}
</style>

<!-- not scoped: the windows of the page are drawn at the end of the body -->
<style>
.nmp-hc,
.nmp-hc label,
.nmp-hc .field-label,
.nmp-hc [class*='text-slate-'],
.nmp-hc input,
.nmp-hc select,
.nmp-hc textarea,
.nmp-hc th,
.nmp-hc td {
  color: #000 !important;
}

.nmp-hc [class*='text-cyan-'],
.nmp-hc [class*='text-indigo-'],
.nmp-hc [class*='text-sky-'],
.nmp-hc [class*='text-[#1'],
.nmp-hc [class*='text-teal-'] {
  color: #00307a !important;
}

.nmp-hc [class*='bg-slate-50'],
.nmp-hc [class*='bg-slate-100'],
.nmp-hc [class*='bg-cyan-50'],
.nmp-hc [class*='bg-indigo-50'],
.nmp-hc [class*='bg-[#eff6ff]'],
.nmp-hc [class*='bg-teal-50'] {
  background-color: #fff !important;
}

.nmp-hc [class*='border'],
.nmp-hc input,
.nmp-hc select,
.nmp-hc textarea {
  border-color: #000 !important;
}

.nmp-hc input,
.nmp-hc select,
.nmp-hc textarea {
  background-color: #fff !important;
}

.nmp-hc .fish-row-gap,
.nmp-hc .row-gap {
  border-color: #dc2626 !important;
}

.nmp-hc [class~='bg-cyan-500'],
.nmp-hc [class~='bg-cyan-600'],
.nmp-hc [class~='bg-cyan-700'],
.nmp-hc [class~='bg-cyan-900'],
.nmp-hc [class~='bg-sky-600'],
.nmp-hc [class*=' bg-[#1'],
.nmp-hc [class^='bg-[#1'],
.nmp-hc [class*=' bg-[#2563eb]'],
.nmp-hc [class*=' bg-[#3b82f6]'],
.nmp-hc [class^='bg-[#3b82f6]'] {
  background-color: #00307a !important;
}

.nmp-hc [class~='bg-green-600'],
.nmp-hc [class~='bg-green-700'],
.nmp-hc [class~='bg-emerald-600'],
.nmp-hc [class~='bg-teal-500'],
.nmp-hc [class~='bg-teal-600'],
.nmp-hc [class~='bg-teal-700'],
.nmp-hc [class~='bg-teal-900'] {
  background-color: #00562b !important;
}

.nmp-hc [class~='text-white'] {
  color: #fff !important;
}

.nmp-hc ::placeholder {
  color: #333 !important;
  opacity: 1;
}

.nmp-hc :focus-visible {
  outline: 3px solid #ff8c00 !important;
  outline-offset: 2px;
}
</style>
