<script setup lang="ts">
import Papa from 'papaparse'
import type { TableType } from 'nocodb-sdk'
// COLUMN MENUS (off): to bring them back, uncomment every part of this file marked COLUMN MENUS
// import FishQueryColumnMenu from '~/components/fish-query/ColumnMenu.vue'
import { useTopScrollbar } from '~/composables/useTopScrollbar'
import {
  countWaitingFish,
  emptyFishFilters,
  filterFishColumns,
  filtersForLevel,
  // fishColumnValues, // COLUMN MENUS
  fishQueryColumns,
  queryFishData,
} from '~/utils/fishQuery'
// import type { FishColumnFilter } from '~/utils/fishQuery' // COLUMN MENUS
import type { FishQueryData, FishQueryDrill, FishQueryLevel, FishQueryRow, SourceRow } from '~/utils/fishQuery'

definePageMeta({
  hideHeader: true,
  hasSidebar: true,
})

const { $api } = useNuxtApp()
const { base } = storeToRefs(useBase())
const { baseTables } = storeToRefs(useTablesStore())
const { loadProjectTables } = useTablesStore()
const { getMeta } = useMetas()

const PAGE_SIZE = 100

const levels: { value: FishQueryLevel; label: string }[] = [
  { value: 'survey', label: 'Surveys' },
  { value: 'transect', label: 'Transects' },
  { value: 'observation', label: 'Observations' },
  { value: 'coral', label: 'Coral counts' },
  { value: 'species', label: 'Species list' },
]

const isBusy = ref(true)
const isLoadingRows = ref(false)
const errorMsg = ref('')
const data = shallowRef<FishQueryData>({ transects: [], observations: [], coral: [], species: [] })

const level = ref<FishQueryLevel>('survey')
const drill = ref<FishQueryDrill>(null)
const drillHistory = ref<{ level: FishQueryLevel; drill: FishQueryDrill }[]>([])

// `filters` is what the controls show; the table, its totals and the CSV follow `applied`, which only Run query changes
const filters = ref(emptyFishFilters())
const applied = ref(emptyFishFilters())

const resultRows = shallowRef<FishQueryRow[]>([])
const waitingFish = ref(0)
const sortState = ref<{ column: string; direction: 'asc' | 'desc' } | null>(null)
const page = ref(1)

const showColumnsPanel = ref(false)
const hiddenColumns = reactive<Record<FishQueryLevel, string[]>>({
  survey: [],
  transect: [],
  observation: [],
  coral: [],
  species: [],
})

const { scrollerRef, barRef, thumb, update: updateScrollMetrics, onBarMouseDown, onThumbMouseDown } = useTopScrollbar()

const display = (value: unknown) => (value == null ? '' : String(value))
const formatDisplayValue = (value: unknown) => {
  if (value == null || value === '') return '—'
  return typeof value === 'number' && !Number.isInteger(value) ? String(Number(value.toFixed(4))) : value
}

const options = (values: unknown[]) =>
  [...new Set(values.map(display).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

const methodLabel = (value: string) => (value === 'belt_transect' ? 'Belt transect' : 'Old method (box)')

const chipGroups = computed(() => [
  {
    key: 'methods' as const,
    label: 'Survey method',
    chips: options(data.value.transects.map((row) => row.method)).map((value) => ({ value, label: methodLabel(value) })),
  },
  {
    key: 'sites' as const,
    label: 'Site',
    chips: options(data.value.transects.map((row) => row.site)).map((value) => ({ value, label: value.replace('-', ' ') })),
  },
  {
    key: 'years' as const,
    label: 'Year',
    chips: options(data.value.transects.map((row) => row.survey_year)).map((value) => ({ value, label: value })),
  },
])

const rowChipGroups = [
  {
    key: 'parts' as const,
    label: 'Part of the belt transect',
    chips: [
      { value: 'T', label: 'Transient (T)' },
      { value: 'C', label: 'Cryptic (C)' },
    ],
  },
  {
    key: 'stages' as const,
    label: 'Adult or juvenile',
    chips: [
      { value: 'A', label: 'Adult (A)' },
      { value: 'J', label: 'Juvenile (J)' },
    ],
  },
]

const samplers = computed(() => options([...data.value.transects, ...data.value.observations].map((row) => row.sampler)))
const families = computed(() => options(data.value.species.map((row) => row.family)))
const speciesOptions = computed(() => options(data.value.species.map((row) => row.species)))

const hasTransectFilters = computed(() => level.value !== 'species')
const hasFishFilters = computed(() => level.value !== 'coral')
const hasRowFilters = computed(() => hasTransectFilters.value && hasFishFilters.value)

const canRunQuery = computed(() => !isLoadingRows.value && JSON.stringify(filters.value) !== JSON.stringify(applied.value))

const visibleColumns = computed(() =>
  fishQueryColumns[level.value].filter((column) => !hiddenColumns[level.value].includes(column)),
)

const compareCells = (left: unknown, right: unknown) =>
  typeof left === 'number' && typeof right === 'number'
    ? left - right
    : String(left).localeCompare(String(right), undefined, { numeric: true })

const sortedRows = computed(() => {
  const sort = sortState.value
  if (!sort) return resultRows.value
  const sign = sort.direction === 'asc' ? 1 : -1
  const isEmpty = (value: unknown) => value == null || value === ''
  return [...resultRows.value].sort((a, b) => {
    const left = a[sort.column]
    const right = b[sort.column]
    // blanks stay at the end in both directions
    if (isEmpty(left) || isEmpty(right)) return Number(isEmpty(left)) - Number(isEmpty(right))
    return compareCells(left, right) * sign
  })
})

const totalRows = computed(() => resultRows.value.length)
const totalPages = computed(() => Math.max(1, Math.ceil(totalRows.value / PAGE_SIZE)))
const pageRows = computed(() => sortedRows.value.slice((page.value - 1) * PAGE_SIZE, page.value * PAGE_SIZE))
const canDrill = computed(() => ['survey', 'transect', 'species'].includes(level.value))

const drillLabel = computed(() => {
  if (!drill.value) return ''
  if (drill.value.kind === 'transect') return `transect ${drill.value.code}`
  if (drill.value.kind === 'species') return drill.value.species
  return `${methodLabel(drill.value.method)}, ${drill.value.site.replace('-', ' ')}, ${drill.value.year}`
})

// The two survey methods are never added together
const totals = computed(() => {
  if (level.value !== 'survey' && level.value !== 'transect') return ''
  const parts = ['Belt transect', 'Old method (box)'].map((method) => {
    const total = resultRows.value
      .filter((row) => row['Survey method'] === method)
      .reduce((sum, row) => sum + Number(row['Fish counted'] || 0), 0)
    return `${method}: ${total.toLocaleString('en-US')} fish`
  })
  if (waitingFish.value) {
    parts.push(`Waiting for approval, not in the totals: ${waitingFish.value.toLocaleString('en-US')} fish`)
  }
  return parts.join(' · ')
})

async function loadRows() {
  isLoadingRows.value = true
  try {
    // let the browser paint the loading mark before the table is worked out
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve))
    const active = filtersForLevel(applied.value, level.value)
    const rows = filterFishColumns(queryFishData(data.value, active, level.value, drill.value), active.columns[level.value])
    resultRows.value = rows
    waitingFish.value =
      level.value === 'survey' || level.value === 'transect'
        ? countWaitingFish(data.value, active, level.value, drill.value, rows)
        : 0
  } catch (error) {
    errorMsg.value = await extractSdkResponseErrorMsg(error as any)
  } finally {
    isLoadingRows.value = false
  }
  await nextTick()
  updateScrollMetrics()
}

async function runQuery() {
  if (!canRunQuery.value) return
  applied.value = JSON.parse(JSON.stringify(filters.value))
  page.value = 1
  await loadRows()
}

async function showLevel(next: FishQueryLevel) {
  level.value = next
  sortState.value = null
  showColumnsPanel.value = false
  page.value = 1
  await loadRows()
}

async function changeLevel(next: FishQueryLevel) {
  // a species is not a place to look inside for coral counts, and the species list is always whole
  if (next === 'species' || (next === 'coral' && drill.value?.kind === 'species')) {
    drill.value = null
    drillHistory.value = []
  }
  await showLevel(next)
}

async function resetFilters() {
  filters.value = emptyFishFilters()
  applied.value = emptyFishFilters()
  drill.value = null
  drillHistory.value = []
  await showLevel('survey')
}

async function openDrillDown(row: FishQueryRow) {
  let next: FishQueryDrill = null
  if (level.value === 'survey') {
    next = {
      kind: 'survey',
      method: row['Survey method'] === 'Belt transect' ? 'belt_transect' : 'box_7m2_10min',
      site: display(row.Site).replace(' ', '-'),
      year: display(row.Year),
    }
  } else if (level.value === 'transect') {
    next = { kind: 'transect', code: display(row['Transect ID']) }
  } else if (level.value === 'species') {
    next = { kind: 'species', species: display(row.Species) }
  }
  if (!next) return
  drillHistory.value.push({ level: level.value, drill: drill.value })
  drill.value = next
  await showLevel(level.value === 'survey' ? 'transect' : 'observation')
}

async function goBack() {
  const previous = drillHistory.value.pop()
  drill.value = previous?.drill ?? null
  await showLevel(previous?.level ?? 'survey')
}

function toggleChip(collection: string[], value: string) {
  const index = collection.indexOf(value)
  if (index >= 0) collection.splice(index, 1)
  else collection.push(value)
}

function toggleColumn(column: string) {
  const hidden = hiddenColumns[level.value]
  hiddenColumns[level.value] = hidden.includes(column) ? hidden.filter((entry) => entry !== column) : [...hidden, column]
  nextTick(updateScrollMetrics)
}

// ---------- COLUMN MENUS: the menu on a column heading ----------
// const columnMenu = shallowRef<{ column: string; values: string[]; anchor: HTMLElement } | null>(null)
// const columnFilters = computed(() => filters.value.columns[level.value])
// const filteredColumns = computed(() => Object.keys(columnFilters.value))
//
// /** Offers what Run query would show in this column with everything else that is set now */
// function toggleColumnMenu(column: string, event: MouseEvent) {
//   if (columnMenu.value?.column === column) {
//     columnMenu.value = null
//     return
//   }
//   const { [column]: own, ...others } = columnFilters.value
//   const rows = queryFishData(data.value, filtersForLevel(filters.value, level.value), level.value, drill.value)
//   columnMenu.value = {
//     column,
//     values: fishColumnValues(filterFishColumns(rows, others), column, own?.values),
//     anchor: event.currentTarget as HTMLElement,
//   }
// }
//
// function setColumnFilter(column: string, filter?: FishColumnFilter) {
//   const next = { ...columnFilters.value, [column]: filter }
//   // always in the order of the columns, so that setting a filter back to what it was is no change
//   filters.value.columns[level.value] = Object.fromEntries(
//     fishQueryColumns[level.value].flatMap((name) => (next[name] ? [[name, next[name]]] : [])),
//   ) as Record<string, FishColumnFilter>
//   columnMenu.value = null
// }

function applySort(column: string) {
  const isAscending = sortState.value?.column === column && sortState.value.direction === 'asc'
  sortState.value = { column, direction: isAscending ? 'desc' : 'asc' }
  page.value = 1
}

function changePage(delta: number) {
  page.value = Math.max(1, Math.min(totalPages.value, page.value + delta))
  if (scrollerRef.value) scrollerRef.value.scrollTop = 0
}

function exportCurrentCsv() {
  const columns = visibleColumns.value
  const content = Papa.unparse(
    { fields: columns, data: sortedRows.value.map((row) => columns.map((column) => row[column] ?? '')) },
    { escapeFormulae: true },
  )
  const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `nmp-fish-${level.value}-${new Date().toISOString().slice(0, 10)}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

async function listAllRows(baseId: string, meta: TableType, sort: string) {
  if (!meta.columns?.some((column) => column.title === sort)) {
    throw new Error(`Metadata for ${meta.title || meta.table_name} is missing ${sort}. Synchronize this base’s metadata.`)
  }
  const fetchPage = async (offset: number, limit: number) => {
    const response = await $api.dbTableRow.list('noco', baseId, meta.id as string, { limit, offset, sort })
    if (!Array.isArray(response?.list)) throw new Error(`Could not read ${meta.title || meta.table_name}`)
    return response
  }
  // the server may hold a page to fewer rows than asked for: the first page says how many it gives
  const first = await fetchPage(0, 10000)
  const size = first.list.length
  const total = Number(first.pageInfo?.totalRows ?? size)
  const offsets: number[] = []
  if (size) for (let offset = size; offset < total; offset += size) offsets.push(offset)
  const rest = await Promise.all(offsets.map((offset) => fetchPage(offset, size)))
  return [first, ...rest].flatMap((response) => response.list as SourceRow[])
}

async function init() {
  isBusy.value = true
  errorMsg.value = ''
  try {
    // opened by its address or reloaded, the page is there before the base is
    await until(() => base.value?.id).toBeTruthy({ timeout: 20000 })
    const baseId = base.value?.id
    if (!baseId) throw new Error('The current base is not available.')
    await loadProjectTables(baseId)
    const tables = (baseTables.value.get(baseId) || []) as TableType[]
    const loadView = async (name: string, sort: string) => {
      const table = tables.find((entry) => [entry.table_name, entry.title].some((title) => title?.toLowerCase() === name))
      if (!table?.id) {
        throw new Error('Fish search views are missing. Apply the database migrations and synchronize this base’s metadata.')
      }
      const meta = await getMeta(baseId, table.id)
      if (!meta?.id) throw new Error(`Metadata for ${name} is unavailable. Synchronize this base’s metadata.`)
      return listAllRows(baseId, meta as TableType, sort)
    }
    const [transects, observations, coral, species] = await Promise.all([
      loadView('v_fish_search_transects', 'transect_code'),
      loadView('v_fish_search_observations', 'observation_id'),
      loadView('v_fish_search_coral', 'occupancy_id'),
      loadView('v_fish_search_species', 'species'),
    ])
    // T2 before T10
    transects.sort((a, b) => String(a.transect_code).localeCompare(String(b.transect_code), undefined, { numeric: true }))
    data.value = { transects, observations, coral, species }
    await loadRows()
  } catch (error) {
    errorMsg.value = await extractSdkResponseErrorMsg(error as any)
  } finally {
    isBusy.value = false
    await nextTick()
    updateScrollMetrics()
  }
}

onMounted(init)
</script>

<template>
  <div class="h-full overflow-auto bg-slate-200 text-slate-800">
    <header class="bg-slate-800 text-white px-6 py-3 flex items-center justify-between border-b-4 border-cyan-500">
      <div>
        <div class="font-semibold text-lg">NMP - Fish Query & Browse</div>
        <div class="text-xs opacity-80">Read-only fish surveys of both methods with filtering, pagination, and CSV download</div>
      </div>
    </header>

    <main class="p-4 space-y-4">
      <section v-if="errorMsg" class="rounded-lg border border-rose-300 bg-rose-50 text-rose-700 p-3 text-sm" role="alert">
        {{ errorMsg }}
        <button type="button" class="ml-3 underline" @click="init">Try again</button>
      </section>

      <section v-if="isBusy" class="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
        Loading fish query interface...
      </section>

      <template v-else-if="!errorMsg">
        <section class="bg-white border border-slate-200 rounded-lg shadow-sm p-3">
          <div class="mt-4 inline-flex rounded-lg border border-slate-400 overflow-hidden bg-white shadow-sm">
            <button
              v-for="(item, index) in levels"
              :key="item.value"
              type="button"
              class="px-4 py-2 text-sm font-medium transition-colors duration-150"
              :class="[
                level === item.value ? 'bg-sky-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200',
                index ? 'border-l border-slate-300' : '',
              ]"
              @click="changeLevel(item.value)"
            >
              {{ item.label }}
            </button>
          </div>

          <form class="mt-3 bg-white rounded-lg border border-slate-200 p-3 space-y-3" @submit.prevent="runQuery">
            <div v-if="hasTransectFilters" class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div v-for="group in chipGroups" :key="group.key">
                <div class="text-xs font-medium text-slate-500 mb-1">{{ group.label }}</div>
                <div class="flex flex-wrap gap-1.5">
                  <button
                    v-for="chip in group.chips"
                    :key="chip.value"
                    type="button"
                    class="chip"
                    :class="{ active: filters[group.key].includes(chip.value) }"
                    :aria-pressed="filters[group.key].includes(chip.value)"
                    @click="toggleChip(filters[group.key], chip.value)"
                  >
                    {{ chip.label }}
                  </button>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-2 md:grid-cols-4 gap-3 items-end">
              <label v-if="hasTransectFilters" class="text-xs"
                >Sampler
                <select v-model="filters.sampler" class="mt-1 w-full border rounded px-2 py-1 text-sm">
                  <option value="">Any sampler</option>
                  <option v-for="value in samplers" :key="value">{{ value }}</option>
                </select>
              </label>
              <template v-if="hasFishFilters">
                <label class="text-xs"
                  >Family
                  <select v-model="filters.family" class="mt-1 w-full border rounded px-2 py-1 text-sm">
                    <option value="">Any family</option>
                    <option v-for="value in families" :key="value">{{ value }}</option>
                  </select>
                </label>
                <label class="text-xs"
                  >Species (English or Hebrew)
                  <input
                    v-model="filters.species"
                    type="text"
                    list="fish-species-options"
                    dir="auto"
                    class="mt-1 w-full border border-slate-200 rounded px-2 py-1 text-sm"
                    placeholder="type or pick"
                  />
                  <datalist id="fish-species-options">
                    <option v-for="value in speciesOptions" :key="value" :value="value" />
                  </datalist>
                </label>
              </template>
            </div>

            <div v-if="hasTransectFilters" class="flex flex-wrap items-end gap-6">
              <template v-if="hasRowFilters">
                <div v-for="group in rowChipGroups" :key="group.key">
                  <div class="text-xs font-medium text-slate-500 mb-1">{{ group.label }}</div>
                  <div class="flex flex-wrap gap-1.5">
                    <button
                      v-for="chip in group.chips"
                      :key="chip.value"
                      type="button"
                      class="chip"
                      :class="{ active: filters[group.key].includes(chip.value) }"
                      :aria-pressed="filters[group.key].includes(chip.value)"
                      @click="toggleChip(filters[group.key], chip.value)"
                    >
                      {{ chip.label }}
                    </button>
                  </div>
                </div>
              </template>
              <label class="text-xs flex items-center gap-2">
                <input v-model="filters.excludeFlagged" type="checkbox" /> Leave out flagged rows (also from the CSV)
              </label>
            </div>
          </form>

          <div class="mt-2 flex gap-2 flex-wrap items-center">
            <button
              type="button"
              class="px-4 py-2 rounded text-sm font-medium disabled:cursor-not-allowed"
              :class="canRunQuery ? 'bg-sky-600 text-white' : 'bg-slate-300 text-slate-600'"
              :disabled="!canRunQuery"
              data-testid="fish-run-query"
              @click="runQuery"
            >
              Run query
            </button>
            <span
              v-if="isLoadingRows"
              class="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-sky-50 text-sky-700 text-xs font-medium"
            >
              <span class="mini-spinner"></span>
              Loading...
            </span>
            <button type="button" class="px-4 py-2 bg-slate-200 rounded text-sm" @click="exportCurrentCsv">Export CSV</button>
            <button type="button" class="px-4 py-2 bg-slate-100 rounded text-sm text-slate-600" @click="resetFilters">
              Reset filters
            </button>
            <div class="relative">
              <button
                type="button"
                class="px-4 py-2 bg-white border border-slate-300 rounded text-sm"
                :aria-expanded="showColumnsPanel"
                @click="showColumnsPanel = !showColumnsPanel"
              >
                Columns &#9662;
              </button>
              <div
                v-if="showColumnsPanel"
                class="absolute z-30 mt-1 bg-white border border-slate-300 rounded shadow-lg p-2 w-72 max-h-80 overflow-y-auto"
              >
                <div class="text-xs text-slate-500 mb-1">Uncheck a column to hide it from this view</div>
                <div class="space-y-1">
                  <label v-for="column in fishQueryColumns[level]" :key="column" class="flex items-center gap-2 text-xs">
                    <input type="checkbox" :checked="!hiddenColumns[level].includes(column)" @change="toggleColumn(column)" />
                    {{ column }}
                  </label>
                </div>
                <button type="button" class="mt-2 text-xs text-sky-700 underline" @click="hiddenColumns[level] = []">
                  select all
                </button>
              </div>
            </div>
            <span class="ml-auto text-sm text-slate-500" data-testid="fish-record-count"
              >{{ totalRows.toLocaleString('en-US') }} record{{ totalRows === 1 ? '' : 's' }}</span
            >
          </div>
          <p v-if="totals" class="mt-2 text-xs text-slate-600">{{ totals }}</p>
          <!-- COLUMN MENUS
          <p v-if="filteredColumns.length" class="mt-2 text-xs text-slate-600" data-testid="fish-filtered-columns">
            Filtered columns: <b>{{ filteredColumns.join(', ') }}</b>
            <button type="button" class="ml-2 text-sky-700 underline" @click="filters.columns[level] = {}">clear</button>
          </p>
          -->

          <div v-if="drill" class="mt-3 bg-sky-100 border border-sky-300 rounded px-3 py-2 text-sm flex items-center gap-2">
            <span
              >Showing only <b>{{ drillLabel }}</b></span
            >
            <button type="button" class="ml-auto px-2 py-0.5 bg-white border border-sky-300 rounded text-xs" @click="goBack">
              Back
            </button>
          </div>
        </section>

        <div class="flex items-center justify-between gap-3 text-xs text-slate-500 px-1">
          <div class="flex items-center gap-2">
            <button type="button" class="pager" :disabled="page <= 1 || isLoadingRows" @click="changePage(-1)">prev</button>
            <span class="px-3 py-1 border rounded bg-white whitespace-nowrap">{{ page }} / {{ totalPages }}</span>
            <button type="button" class="pager" :disabled="page >= totalPages || isLoadingRows" @click="changePage(1)">
              next
            </button>
          </div>
          <span
            >Click a column heading to sort. In "Surveys", "Transects" and "Species list", click a row to see what is inside
            it.</span
          >
        </div>

        <section class="relative bg-white rounded-lg border border-slate-200">
          <div v-show="thumb.visible" ref="barRef" class="top-bar" @mousedown="onBarMouseDown">
            <div
              class="top-thumb"
              :style="{ width: `${thumb.width}px`, left: `${thumb.left}px` }"
              @mousedown.stop.prevent="onThumbMouseDown"
            ></div>
          </div>
          <div ref="scrollerRef" class="report-scroll overflow-auto rounded-lg" @scroll="updateScrollMetrics">
            <table class="results min-w-full">
              <thead class="bg-slate-50 text-slate-600">
                <tr>
                  <th
                    v-for="column in visibleColumns"
                    :key="column"
                    class="text-left cursor-pointer"
                    :class="{ long: ['Flag', 'Note'].includes(column) }"
                    @click="applySort(column)"
                  >
                    {{ column }}<span v-if="sortState?.column === column">{{ sortState.direction === 'asc' ? ' ↑' : ' ↓' }}</span>
                    <!-- COLUMN MENUS
                    <button
                      type="button"
                      class="column-arrow"
                      :class="{ active: columnFilters[column] }"
                      :aria-label="`Filter ${column}`"
                      :aria-expanded="columnMenu?.column === column"
                      title="Filter this column"
                      @click.stop="toggleColumnMenu(column, $event)"
                    >
                      &#9662;
                    </button>
                    -->
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="!pageRows.length">
                  <td class="px-3 py-4 text-slate-400" :colspan="visibleColumns.length">
                    {{ isLoadingRows ? 'Loading records...' : 'No records match the filters.' }}
                  </td>
                </tr>
                <tr
                  v-for="(row, index) in pageRows"
                  :key="index"
                  :class="[index % 2 ? 'bg-slate-50' : '', canDrill ? 'drill' : '']"
                  @click="canDrill && openDrillDown(row)"
                >
                  <td
                    v-for="column in visibleColumns"
                    :key="column"
                    :class="{ 'long': ['Flag', 'Note'].includes(column), 'bg-amber-100': column === 'Flag' && row[column] }"
                    :title="display(row[column])"
                  >
                    <bdi>{{ formatDisplayValue(row[column]) }}</bdi>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-show="thumb.visible" class="scroll-hint"></div>
        </section>

        <div class="flex items-center gap-2 text-xs text-slate-500 px-1">
          <button type="button" class="pager" :disabled="page <= 1 || isLoadingRows" @click="changePage(-1)">prev</button>
          <span class="px-3 py-1 border rounded bg-white whitespace-nowrap">{{ page }} / {{ totalPages }}</span>
          <button type="button" class="pager" :disabled="page >= totalPages || isLoadingRows" @click="changePage(1)">next</button>
        </div>

        <!-- COLUMN MENUS
        <FishQueryColumnMenu
          v-if="columnMenu"
          :key="columnMenu.column"
          :column="columnMenu.column"
          :values="columnMenu.values"
          :filter="columnFilters[columnMenu.column]"
          :anchor="columnMenu.anchor"
          @set="setColumnFilter(columnMenu.column, $event)"
          @close="columnMenu = null"
        />
        -->
      </template>
    </main>
  </div>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.1rem 0.5rem;
  border: 1px solid #cbd5e1;
  border-radius: 9999px;
  font-size: 0.75rem;
  cursor: pointer;
  background: #fff;
}

.chip.active {
  background: #e0f2fe;
  border-color: #38bdf8;
}

.pager {
  padding: 0.25rem 0.5rem;
  border-width: 1px;
  border-radius: 0.25rem;
  background: #fff;
}

.pager:disabled {
  opacity: 0.5;
}

.results td,
.results th {
  padding: 0.2rem 0.5rem;
  white-space: nowrap;
  font-size: 0.8rem;
}

.results thead th {
  position: sticky;
  top: 0;
  z-index: 12;
  background: #f8fafc;
  box-shadow: inset 0 -1px 0 #e2e8f0;
}

/* COLUMN MENUS
.column-arrow {
  margin-left: 0.15rem;
  padding: 0 0.25rem;
  border-radius: 0.25rem;
  color: #64748b;
  line-height: 1.2;
}

.column-arrow:hover {
  background: #e2e8f0;
}

.column-arrow.active {
  background: #0284c7;
  color: #fff;
}
*/

.results .long {
  max-width: 15rem;
  overflow: hidden;
  text-overflow: ellipsis;
}

.results tbody tr.drill {
  cursor: pointer;
}

.results tbody tr.drill:hover {
  background: #e0f2fe;
}

.report-scroll {
  max-height: 65vh;
  scrollbar-width: thin;
  scrollbar-color: #94a3b8 #f1f5f9;
}

.top-bar {
  height: 10px;
  margin: 6px 8px;
  background: #e2e8f0;
  border-radius: 5px;
  position: relative;
}

.top-thumb {
  position: absolute;
  top: 0;
  bottom: 0;
  background: #94a3b8;
  border-radius: 5px;
}

.scroll-hint {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 3rem;
  pointer-events: none;
  background: linear-gradient(to right, rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.95));
}

.mini-spinner {
  width: 0.8rem;
  height: 0.8rem;
  border: 2px solid #bae6fd;
  border-top-color: #0284c7;
  border-radius: 9999px;
  animation: spin 0.75s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
