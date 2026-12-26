<script setup lang="ts">
import type { FishEntryRow, describeFish } from '~/utils/fishEntry'

defineProps<{ row: FishEntryRow; fish: ReturnType<typeof describeFish>; isShort?: boolean }>()
</script>

<template>
  <bdi class="font-mono text-slate-700">{{ fish.name }}</bdi>
  {{ ' ' }}
  <bdi v-if="fish.he" class="text-slate-600">{{ fish.he }}</bdi>
  {{ ' ' }}
  <span v-if="row.fish?.kind === 'proposed'" class="text-[10px] bg-amber-100 text-amber-800 rounded px-1.5 py-0.5"
    >not in list - will be pending review</span
  >
  <span v-else-if="row.fish?.kind === 'family'" class="text-[10px] bg-slate-100 text-slate-600 rounded px-1.5 py-0.5"
    >family level</span
  >
  <span v-if="fish.fishbaseId && !isShort" class="text-[10px] text-slate-400 font-mono" title="FishBase species code"
    >FB {{ fish.fishbaseId }}</span
  >
</template>
