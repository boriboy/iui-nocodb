<script setup lang="ts">
import { onClickOutside, useEventListener } from '@vueuse/core'
import { fishColumnType } from '~/utils/fishQuery'
import type { FishColumnFilter } from '~/utils/fishQuery'

/** `values`: what the column holds under the other filters. `anchor`: the arrow that opened the menu. */
const props = defineProps<{ column: string; values: string[]; filter?: FishColumnFilter; anchor: HTMLElement }>()

/** `set`: the filter chosen for this column, or nothing to take it off */
const emit = defineEmits<{ set: [filter?: FishColumnFilter]; close: [] }>()

const WIDTH = 280
const type = fishColumnType(props.column)

const min = ref<number | ''>(props.filter?.min ?? '')
const max = ref<number | ''>(props.filter?.max ?? '')
const from = ref(props.filter?.from ?? '')
const to = ref(props.filter?.to ?? '')
const search = ref('')
const checked = ref(new Set(props.filter?.values ?? props.values))

const found = computed(() => {
  const query = search.value.trim().toLocaleLowerCase()
  return query ? props.values.filter((value) => (value || '(blank)').toLocaleLowerCase().includes(query)) : props.values
})
const isNothingChecked = computed(() => type !== 'number' && props.values.length > 0 && !checked.value.size)

function toggle(value: string) {
  if (!checked.value.delete(value)) checked.value.add(value)
}

/** Only the values that the search shows */
function checkFound(on: boolean) {
  for (const value of found.value) on ? checked.value.add(value) : checked.value.delete(value)
}

function confirm() {
  if (isNothingChecked.value) return
  const filter: FishColumnFilter = {}
  if (min.value !== '') filter.min = min.value
  if (max.value !== '') filter.max = max.value
  if (from.value) filter.from = from.value
  if (to.value) filter.to = to.value
  if (type !== 'number' && checked.value.size < props.values.length) {
    filter.values = props.values.filter((value) => checked.value.has(value))
  }
  emit('set', Object.keys(filter).length ? filter : undefined)
}

// The table scrolls sideways and would cut the menu off, so it lies over the page, on the side of the heading with more room
const box = props.anchor.getBoundingClientRect()
const below = window.innerHeight - box.bottom
const isBelow = below >= box.top || below >= 340
const position = {
  width: `${WIDTH}px`,
  left: `${Math.max(8, Math.min(box.left, window.innerWidth - WIDTH - 8))}px`,
  maxHeight: `${Math.min(420, (isBelow ? below : box.top) - 12)}px`,
  ...(isBelow ? { top: `${box.bottom + 4}px` } : { bottom: `${window.innerHeight - box.top + 4}px` }),
}

const menuRef = ref<HTMLElement | null>(null)
onClickOutside(menuRef, () => emit('close'), { ignore: ['.column-arrow'] })
useEventListener(window, 'resize', () => emit('close'))
useEventListener(
  window,
  'scroll',
  () => {
    // the end of a scroll from before the click can still arrive: only a heading that moved leaves the menu behind
    const now = props.anchor.getBoundingClientRect()
    if (Math.abs(now.left - box.left) > 2 || Math.abs(now.top - box.top) > 2) emit('close')
  },
  true,
)

function closeToArrow() {
  emit('close')
  props.anchor.focus()
}

onMounted(() => menuRef.value?.querySelector<HTMLElement>('input')?.focus({ preventScroll: true }))
</script>

<template>
  <Teleport to="body">
    <form
      ref="menuRef"
      role="dialog"
      :aria-label="`Filter ${column}`"
      data-testid="fish-column-menu"
      class="fixed z-50 flex flex-col bg-white border-1 border-slate-300 rounded shadow-lg p-2 text-slate-800"
      :style="position"
      @submit.prevent="confirm"
      @keydown.esc.stop.prevent="closeToArrow"
    >
      <div class="flex items-center justify-between mb-1">
        <b class="text-sm">{{ column }}</b>
        <button type="button" class="text-xs text-sky-700 underline" @click="emit('set')">clear</button>
      </div>

      <div v-if="type !== 'text'" class="grid grid-cols-2 gap-1 text-xs">
        <template v-if="type === 'number'">
          <label
            >from<input
              v-model="min"
              name="min"
              type="number"
              step="any"
              class="w-full border-1 border-slate-300 rounded px-1 py-0.5 text-xs"
          /></label>
          <label
            >to<input
              v-model="max"
              name="max"
              type="number"
              step="any"
              class="w-full border-1 border-slate-300 rounded px-1 py-0.5 text-xs"
          /></label>
        </template>
        <template v-else>
          <label
            >from<input
              v-model="from"
              name="from"
              type="date"
              class="w-full border-1 border-slate-300 rounded px-1 py-0.5 text-xs"
          /></label>
          <label
            >to<input v-model="to" name="to" type="date" class="w-full border-1 border-slate-300 rounded px-1 py-0.5 text-xs"
          /></label>
        </template>
      </div>

      <template v-if="type !== 'number'">
        <input
          v-model="search"
          type="text"
          name="search"
          dir="auto"
          placeholder="search"
          aria-label="Search the values"
          class="w-full border-1 border-slate-300 rounded px-2 py-1 text-xs mt-2"
          @keydown.enter.prevent
        />
        <div class="flex gap-2 text-xs mt-1">
          <button type="button" class="text-sky-700 underline" @click="checkFound(true)">select all</button>
          <button type="button" class="text-sky-700 underline" @click="checkFound(false)">select none</button>
        </div>
        <div class="mt-1 min-h-12 flex-1 overflow-y-auto">
          <label v-for="value in found" :key="value" class="flex items-center gap-2 py-0.5 text-xs" :title="value">
            <input type="checkbox" :checked="checked.has(value)" @change="toggle(value)" />
            <bdi class="truncate">{{ value || '(blank)' }}</bdi>
          </label>
          <div v-if="!found.length" class="text-xs text-slate-400">Nothing found.</div>
        </div>
      </template>

      <div class="mt-2 flex items-center justify-between gap-2">
        <span class="text-xs text-slate-500">{{
          isNothingChecked ? 'Tick at least one value.' : 'Takes effect with Run query.'
        }}</span>
        <button
          type="submit"
          class="px-3 py-1 bg-sky-600 text-white rounded text-xs disabled:opacity-50"
          :disabled="isNothingChecked"
        >
          OK
        </button>
      </div>
    </form>
  </Teleport>
</template>
