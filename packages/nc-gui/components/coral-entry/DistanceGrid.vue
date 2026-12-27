<script setup lang="ts">
import { TAPE_METRES, isTapeDone, lengthReached, metres, tapeEnd, tapeStart, toCm } from '~/utils/coralEntry'
import type { CoralRow } from '~/utils/coralEntry'

/** `index`: the open row, or -1. A click sets its From or To, whichever box was used last. */
const props = defineProps<{ rows: CoralRow[]; index: number; target: 'from' | 'to' }>()
const emit = defineEmits<{ pick: [value: number] }>()

const VISIBLE = 2
const panelRef = ref<HTMLElement | null>(null)
const row = computed(() => props.rows[props.index])
const start = computed(() => tapeStart(props.rows))
const end = computed(() => tapeEnd(props.rows))
const firstMetre = computed(() => Math.floor(start.value + 1e-9))
const lastMetre = computed(() => Math.ceil(end.value - 1e-9) - VISIBLE)

const shown = ref(0)
/** The diver looked at other metres: the window stays there until another row is opened */
const isScrolled = ref(false)
function follow() {
  if (isScrolled.value) return
  const metre = row.value ? Math.floor(row.value.from + 1e-9) : shown.value
  shown.value = Math.max(firstMetre.value, Math.min(lastMetre.value, metre))
}
function step(by: number) {
  isScrolled.value = true
  shown.value = Math.max(firstMetre.value, Math.min(lastMetre.value, shown.value + by))
}
function snapBack() {
  isScrolled.value = false
  follow()
}
watch(() => [props.index, props.target], snapBack)
watch(() => [row.value?.from, start.value], follow, { immediate: true })

const reached = computed(() => lengthReached(props.rows))
const label = computed(() => (props.target === 'from' ? 'From' : 'To'))

interface Cell {
  cm: number
  value: number
  text: string
  /** blank: keeps its place, so the columns line up. off: shown, but it cannot be taken. */
  state: 'open' | 'off' | 'blank'
}

const blocks = computed(() => {
  const { rows, index, target } = props
  const open = row.value
  const previous = rows[index - 1]
  const limit = open && target === 'to' ? rows[index + 1]?.to ?? null : null
  return Array.from({ length: VISIBLE }, (_, offset) => shown.value + offset)
    .filter((metre) => metre < end.value - 1e-9)
    .map((metre) => {
      const cells = Array.from({ length: 100 }, (_, at): Cell => {
        const cm = at + 1
        const value = toCm(metre + cm / 100)
        let state: Cell['state'] = value <= end.value ? 'open' : 'blank'
        if (open && state === 'open' && target === 'from') {
          if ((open.to !== null && value >= open.to) || (previous && value <= previous.from)) state = 'blank'
        } else if (open && state === 'open') {
          if (value <= open.from) state = isScrolled.value ? 'off' : 'blank'
          else if (limit !== null && value >= limit) state = 'off'
        }
        return { cm, value, text: cm === 100 ? (metre + 1).toFixed(2) : String(cm), state }
      })
      const lines = Array.from({ length: 10 }, (_, line) => cells.slice(line * 10, line * 10 + 10))
      const isSwallowing = limit !== null && cells.every((cell) => cell.state === 'blank' || cell.value >= limit)
      return {
        metre,
        isActive: !!open && Math.floor(open.from + 1e-9) === metre,
        lines: lines.filter((line) => line.some((cell) => cell.state !== 'blank')),
        note: isSwallowing ? `past the end of row #${index + 2} (${metres(limit)} m) - a To here would swallow it` : '',
      }
    })
})

function onClick(event: MouseEvent) {
  const value = (event.target as HTMLElement).dataset.value
  if (value && row.value) emit('pick', Number(value))
}
</script>

<template>
  <aside ref="panelRef" class="bg-white border-1 border-slate-200 rounded-lg shadow-sm" data-testid="distance-grid">
    <div class="px-3 py-2 bg-[#eff6ff] border-b border-[#bfdbfe] text-sm font-semibold text-[#1e3a8a]">Distance grid</div>
    <div
      class="sticky top-0 z-3 px-3 py-2 text-xs border-b"
      :class="row ? 'bg-amber-100 text-amber-900 border-amber-200' : 'bg-slate-100 text-slate-500 border-slate-200'"
    >
      <template v-if="row">
        Setting <b>{{ label }}</b> for row #{{ index + 1 }} ({{
          target === 'from' ? `To = ${row.to === null ? '-' : `${metres(row.to)}m`}` : `From = ${metres(row.from)}m`
        }}).
      </template>
      <template v-else>
        No row selected - a click here changes nothing. Open a row (click its line, or + Add Row), then click its <b>From</b> or
        <b>To</b> field to bind the grid.
      </template>
    </div>
    <div class="p-3">
      <p class="text-xs text-slate-600 mb-2 leading-snug">
        Each cell is one cm of the metre: "47" in Meter 2-3 is 2.47 m, and the last cell shows the whole metre ("3.00"). Click a
        cell to set the open row's <b>{{ label }}</b
        >{{ target === 'to' ? " (click the row's From box to set From instead)" : '' }}. You can also type the value.
      </p>
      <div class="mb-3 p-3 bg-[#eff6ff] border-1 border-[#bfdbfe] rounded-lg">
        <div class="text-xs text-[#1e3a8a] font-semibold mb-2 flex flex-wrap justify-between items-baseline gap-x-2">
          <span class="uppercase tracking-wide">Length surveyed</span>
          <span class="font-mono text-xl font-bold text-[#1d4ed8]">{{ metres(reached) }} / {{ TAPE_METRES }}.00 m</span>
        </div>
        <div class="relative bg-slate-200 rounded h-4 overflow-hidden">
          <div
            class="absolute inset-y-0 left-0"
            :class="isTapeDone(rows) ? 'bg-green-500' : 'bg-slate-400'"
            :style="{ width: `${Math.min(100, (reached / TAPE_METRES) * 100)}%` }"
          ></div>
          <div
            class="absolute inset-y-0 bg-amber-300 opacity-80"
            :style="{
              left: `${(Math.max(0, shown - start) / TAPE_METRES) * 100}%`,
              width: `${(VISIBLE / TAPE_METRES) * 100}%`,
            }"
          ></div>
        </div>
        <div class="text-[11px] text-slate-600 mt-1.5">
          Amber band = the metres shown below ({{ shown }}-{{ shown + VISIBLE }} m). The tape runs from {{ metres(start) }} m to
          {{ metres(end) }} m ({{ TAPE_METRES }} m).
          <button v-if="isScrolled" type="button" class="text-[#1d4ed8] underline font-semibold" @click="snapBack">
            snap back to active row
          </button>
        </div>
      </div>
      <div class="flex items-stretch gap-1.5 mb-3 whitespace-nowrap">
        <button type="button" class="step" :disabled="shown <= firstMetre" @click="step(-1)">&#9664; prev m</button>
        <div class="px-2 py-1.5 rounded bg-[#eff6ff] border-1 border-[#bfdbfe] text-xs text-[#1e3a8a] font-semibold">
          {{ shown }}-{{ shown + VISIBLE }} m
        </div>
        <button type="button" class="step" :disabled="shown >= lastMetre" @click="step(1)">next m &#9654;</button>
      </div>
      <div v-for="block in blocks" :key="block.metre" class="mb-3">
        <div class="text-[11px] text-slate-600 pt-1 pb-0.5 flex items-center justify-between">
          <span class="font-semibold">
            Meter {{ block.metre }}-{{ block.metre + 1
            }}{{ block.isActive && row && target === 'to' && row.from > block.metre ? `, from ${metres(row.from)} m` : '' }}
          </span>
          <span v-if="block.isActive" class="px-1.5 rounded-full text-[10px] bg-amber-100 text-amber-800">active</span>
        </div>
        <div v-if="block.note || !block.lines.length" class="text-[11px] text-slate-500 italic">
          {{ block.note || 'already passed (prev m shows these cells)' }}
        </div>
        <div v-else class="cells" :class="{ 'ring-2 ring-amber-400': block.isActive }" @click="onClick">
          <template v-for="line in block.lines" :key="line[0].cm">
            <div
              v-for="cell in line"
              :key="cell.cm"
              class="cell"
              :class="[cell.state, { tenth: cell.cm % 10 === 0, metre: cell.cm === 100 }]"
              :data-value="cell.state === 'open' && row ? cell.value : undefined"
              :title="cell.state === 'blank' ? undefined : `${metres(cell.value)} m`"
            >
              {{ cell.state === 'blank' ? '' : cell.text }}
            </div>
          </template>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped lang="scss">
.step {
  @apply flex-1 px-1 py-1.5 rounded border-1 border-[#93c5fd] bg-white text-[#1d4ed8] text-xs font-semibold hover:bg-[#eff6ff];

  &:disabled {
    @apply bg-slate-100 border-slate-200 text-slate-300 cursor-not-allowed;
  }
}

.cells {
  display: grid;
  grid-template-columns: repeat(9, minmax(0, 1fr)) minmax(max-content, 1fr);
  gap: 1px;
  padding: 2px;
  border-radius: 4px;
}

.cell {
  padding: 3px 1px;
  border-radius: 2px;
  background: #f1f5f9;
  color: #475569;
  font-size: 10px;
  line-height: 1.35;
  text-align: center;
  white-space: nowrap;
  user-select: none;
  cursor: pointer;

  &.tenth {
    background: #e0f2fe;
    font-weight: 600;
  }

  &.metre {
    background: #bae6fd;
    color: #0c4a6e;
    font-weight: 700;
    padding: 3px 2px;
  }

  &.open:hover {
    background: #fbbf24;
    color: #78350f;
  }

  &.off {
    background: #cbd5e1;
    color: #94a3b8;
    cursor: not-allowed;
    text-decoration: line-through;
  }

  &.blank {
    background: transparent;
    cursor: default;
  }
}
</style>
