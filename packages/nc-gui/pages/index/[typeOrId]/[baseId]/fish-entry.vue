<script setup lang="ts">
import { useFishEntry } from '~/composables/useFishEntry'
import type { NewFishTransect } from '~/composables/useFishEntry'
import { useNmpDisplay } from '~/composables/useNmpDisplay'
import {
  FISH_PARTS,
  FISH_PART_NAMES,
  describeFish,
  fishBoxOptions,
  fishGapWords,
  fishNameKey,
  fishRowGap,
  fishRowHolds,
  fishTransectProblems,
  fishTransectStatus,
  isEmptyFishRow,
  parseFishCount,
  resolveFish,
  waitingFishNames,
} from '~/utils/fishEntry'
import type { FishEntryProblem, FishEntryRow, FishEntryTransect, FishPart } from '~/utils/fishEntry'
import { vHeld } from '~/utils/heldValue'

definePageMeta({
  hideHeader: true,
  hasSidebar: true,
})

const entry = useFishEntry()
const { catalog, sites, samplers, transects, current, isUnsaved, saveError, canManageSpecies } = entry
const { themeClass, themeStyle } = useNmpDisplay()

const isBusy = ref(true)
const errorMsg = ref('')
/** A click that waits for the database: the page takes no other one meanwhile */
const isOperating = ref(false)

const tab = ref<FishPart>('T')
/** One row of a part is open at a time; every other row is a closed line */
const openRowKey = ref<number | null>(null)
const fishHint = ref('')

const rowsRef = ref<HTMLElement | null>(null)
const addButtonRef = ref<HTMLElement | null>(null)
const samplerRef = ref<HTMLSelectElement | null>(null)

const part = computed(() => current.value?.parts[tab.value] ?? null)
const openRow = computed(() => part.value?.rows.find((row) => row.key === openRowKey.value) ?? null)
const fishOptions = computed(() => fishBoxOptions(catalog.value, tab.value))
const samplerName = (id: number | null) => samplers.value.find((sampler) => sampler.id === id)?.name ?? ''
const siteLabel = (id: string) => id.replace('-', ' ')
const offeredSamplers = computed(() => samplers.value.filter((sampler) => sampler.offered))
/** A name that is no longer offered still shows on the transect it belongs to (R5) */
const currentSamplers = computed(() =>
  samplers.value.filter((sampler) => sampler.offered || sampler.id === current.value?.samplerId),
)
const statusOf = (transect: FishEntryTransect) => fishTransectStatus(transect, catalog.value)
const rowsNotComplete = (transect: FishEntryTransect) =>
  FISH_PARTS.flatMap((key) => transect.parts[key].rows).filter((row) => fishRowGap(row)).length
const fishOf = (row: FishEntryRow) => describeFish(row.fish, catalog.value)
const isCoral = (row: FishEntryRow) => row.fish?.kind === 'coral'
const density = (count: number | null, area: number) => (count && area ? (count / area).toFixed(3) : '-')

const summary = computed(() => {
  if (!part.value) return ''
  const { rows, area } = part.value
  // coral counts are colonies, not fish: they never enter a fish total (R6)
  const sum = (coral: boolean) => rows.filter((row) => isCoral(row) === coral).reduce((total, row) => total + (row.count ?? 0), 0)
  const fish = sum(false)
  const colonies = rows.some(isCoral) ? `; ${sum(true)} coral colonies` : ''
  return `${rows.length} rows, ${fish} individuals, area ${area} m2 -> ${(fish / area).toFixed(3)} ind/m2 total${colonies}`
})

const proposals = computed(() => {
  const groups = new Map<string, { name: string; rows: number; codes: Set<string> }>()
  for (const transect of transects.value) {
    for (const row of FISH_PARTS.flatMap((key) => transect.parts[key].rows)) {
      if (row.fish?.kind !== 'proposed') continue
      const key = fishNameKey(row.fish.name)
      const group = groups.get(key) ?? { name: row.fish.name, rows: 0, codes: new Set<string>() }
      group.rows += 1
      group.codes.add(transect.code)
      groups.set(key, group)
    }
  }
  return [...groups.values()].map((group) => ({ ...group, codes: [...group.codes] }))
})

// ---------- the boxes of the open row ----------
const rowBox = (name: 'fish' | 'count') => rowsRef.value?.querySelector<HTMLInputElement>(`[data-box="${name}"]`)

async function focusRow(row: FishEntryRow) {
  await nextTick()
  const box = rowBox(fishRowGap(row) === 'count' ? 'count' : 'fish')
  box?.focus()
  // what is typed first replaces the old text
  box?.select()
  addButtonRef.value?.scrollIntoView({ block: 'nearest' })
}

/** A name still being typed is taken before the row is closed or the transect is left */
function commitActiveBox() {
  const active = document.activeElement as HTMLElement | null
  if (active && rowsRef.value?.contains(active)) active.blur()
}

function rowChanged(row: FishEntryRow) {
  row.leftForNow = false
  entry.changed()
}

function onFishChange(row: FishEntryRow, event: Event) {
  row.raw = (event.target as HTMLInputElement).value
  const wasCoral = isCoral(row)
  const { fish, hint } = resolveFish(row.raw, tab.value, catalog.value)
  row.fish = fish
  fishHint.value = hint
  // a coral count has no adult or juvenile; going back to a fish starts at A
  if (isCoral(row)) row.stage = null
  else if (wasCoral) row.stage = 'A'
  rowChanged(row)
}

function onCountBeforeInput(event: Event) {
  const { data, inputType } = event as InputEvent
  const box = event.target as HTMLInputElement
  if (data == null || !inputType.startsWith('insert')) return
  const start = box.selectionStart ?? box.value.length
  const next = box.value.slice(0, start) + data.trim() + box.value.slice(box.selectionEnd ?? start)
  // refused whole: a pasted 2.5 must not become 25
  if (parseFishCount(next) === null) event.preventDefault()
}

function onCountInput(row: FishEntryRow, event: Event) {
  const box = event.target as HTMLInputElement
  row.count = parseFishCount(box.value)
  // digits deleted from the middle can leave a 0 in front
  if (row.count === null && box.value) box.value = ''
  rowChanged(row)
}

function setStage(row: FishEntryRow, stage: 'A' | 'J') {
  if (row.stage === stage) return
  row.stage = stage
  rowChanged(row)
}

function onNoteInput(row: FishEntryRow, event: Event) {
  row.note = (event.target as HTMLInputElement).value
  rowChanged(row)
}

function onAreaChange(event: Event) {
  const box = event.target as HTMLInputElement
  const area = Number(box.value)
  if (!part.value) return
  // density needs an area: a box left empty goes back to what it was
  if (box.value === '' || !(area > 0) || area > 9999.99) {
    box.value = String(part.value.area)
    message.warning('The area is a number of m2 above 0.')
    return
  }
  part.value.area = Math.round(area * 100) / 100
  box.value = String(part.value.area)
  entry.changed()
}

function onSamplerChange(event: Event) {
  if (!current.value) return
  current.value.samplerId = Number((event.target as HTMLSelectElement).value) || null
  entry.changed()
}

// ---------- leaving a row that is not complete (R4) ----------
const rowWarning = ref<{ title: string; text: string; row: FishEntryRow; then: () => void } | null>(null)

/** A name was typed that does not say which fish it is, and there is no count: nothing of the row can be stored */
const isRefusedName = (row: FishEntryRow) => isEmptyFishRow(row) && !!row.raw.trim()

/** Closes the open row and goes on, or first asks about a row with a fish and no count, or a count and no fish */
function leaveRow(then: () => void) {
  commitActiveBox()
  const row = openRow.value
  const gap = row && !row.leftForNow ? fishRowGap(row) || (isRefusedName(row) ? 'refused' : '') : ''
  if (!row || !gap) {
    openRowKey.value = null
    then()
    return
  }
  const index = part.value!.rows.indexOf(row)
  rowWarning.value = {
    title: `Row #${index + 1} (${FISH_PART_NAMES[tab.value]}) is not complete`,
    text: {
      count: `${fishOf(row).name} has no count.`,
      name: `The count ${row.count} has no fish name.`,
      refused: `"${row.raw.trim()}" does not say which fish it is. The row is not saved until a fish is picked.`,
    }[gap],
    row,
    then,
  }
}

function leaveForNow() {
  const warning = rowWarning.value
  if (!warning) return
  rowWarning.value = null
  warning.row.leftForNow = true
  openRowKey.value = null
  warning.then()
}

function goBackToRow() {
  const row = rowWarning.value?.row
  rowWarning.value = null
  if (row) focusRow(row)
}

let pointerTarget: Element | null = null
useEventListener(document, 'pointerdown', (event: PointerEvent) => (pointerTarget = event.target as Element), true)
useEventListener(document, 'keydown', () => (pointerTarget = null), true)

// Leaving the row for another box of the page, by mouse or by Tab. The buttons marked data-row-gate ask by themselves.
function onRowFocusOut(row: FishEntryRow, event: FocusEvent) {
  const card = event.currentTarget as HTMLElement
  const to = (pointerTarget ?? event.relatedTarget) as HTMLElement | null
  if (!to || !document.hasFocus() || isOperating.value || rowWarning.value) return
  if (card.contains(to) || to.closest('[data-row-gate]') || openRowKey.value !== row.key) return
  if ((!fishRowGap(row) && !isRefusedName(row)) || row.leftForNow) return
  const next = event.relatedTarget as HTMLElement | null
  // after the browser has finished moving the focus
  setTimeout(() => {
    if (openRowKey.value === row.key && !rowWarning.value) leaveRow(() => nextTick(() => next?.focus?.()))
  })
}

const closeRow = () => leaveRow(() => nextTick(() => addButtonRef.value?.focus()))

function openRowOf(row: FishEntryRow) {
  leaveRow(() => {
    openRowKey.value = row.key
    fishHint.value = row.raw && !row.fish ? resolveFish(row.raw, tab.value, catalog.value).hint : ''
    focusRow(row)
  })
}

function addFish() {
  leaveRow(() => {
    const row = entry.addRow(tab.value)
    // an empty row is not stored, but a finished transect with a new row is not finished any more
    entry.changed()
    openRowKey.value = row.key
    fishHint.value = ''
    focusRow(row)
  })
}

const setTab = (next: FishPart) =>
  leaveRow(() => {
    tab.value = next
  })

// ---------- delete row ----------
const deletingRow = ref<{ index: number; row: FishEntryRow } | null>(null)

function askDeleteRow(row: FishEntryRow) {
  commitActiveBox()
  deletingRow.value = { index: part.value!.rows.indexOf(row), row }
}

function confirmDeleteRow() {
  const row = deletingRow.value?.row
  deletingRow.value = null
  if (!row) return
  openRowKey.value = null
  entry.deleteRow(tab.value, row)
  nextTick(() => addButtonRef.value?.focus())
}

// ---------- the clicks that wait for the database ----------
async function run(operation: () => Promise<void>) {
  if (isOperating.value) return false
  isOperating.value = true
  try {
    await operation()
    return true
  } catch (error) {
    message.error(await extractSdkResponseErrorMsg(error as any))
    return false
  } finally {
    isOperating.value = false
  }
}

const retrySave = () => run(entry.flush)

function openTransect(id: number) {
  return run(async () => {
    await entry.open(id)
    tab.value = 'T'
    openRowKey.value = null
  })
}

const backToTransects = () =>
  leaveRow(() =>
    run(async () => {
      await entry.close()
      await entry.loadTransects()
    }),
  )

// ---------- new transect ----------
const today = () => {
  const now = new Date()
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((value) => String(value).padStart(2, '0')).join('-')
}
const newTransect = ref<NewFishTransect | null>(null)
const newTransectError = ref('')
const nextCode = ref<{ no: number; code: string } | null>(null)

function openNewTransect(from?: FishEntryTransect) {
  newTransectError.value = ''
  nextCode.value = null
  const isOffered = offeredSamplers.value.some((sampler) => sampler.id === from?.samplerId)
  newTransect.value = {
    date: from?.date ?? today(),
    siteId: from?.siteId ?? '',
    samplerId: isOffered ? from!.samplerId : null,
    buddy: from?.buddy ?? '',
    notes: '',
    isTest: from?.isTest ?? false,
  }
}

// the number is only shown here: it is given when the transect is made
watch(
  () => newTransect.value && [newTransect.value.siteId, newTransect.value.date, newTransect.value.isTest].join('|'),
  async (key) => {
    nextCode.value = null
    const values = newTransect.value
    if (!key || !values?.siteId || !values.date) return
    try {
      const next = await entry.previewCode(values)
      const { siteId, date, isTest } = newTransect.value ?? {}
      if (key === [siteId, date, isTest].join('|')) nextCode.value = next
    } catch (error) {
      newTransectError.value = await extractSdkResponseErrorMsg(error as any)
    }
  },
)

async function confirmNewTransect() {
  const values = newTransect.value
  if (!values) return
  if (!values.siteId || !values.date) {
    newTransectError.value = values.siteId ? 'Fill in the date first.' : 'Pick the site first.'
    return
  }
  await run(async () => {
    await entry.close()
    await entry.createTransect(values)
    newTransect.value = null
    tab.value = 'T'
    openRowKey.value = null
  })
}

// ---------- finish transect (R1) ----------
const finishWindow = ref<{ mode: 'problems' | 'done'; problems: FishEntryProblem[] } | null>(null)
const hasNoRows = computed(() => !!current.value && FISH_PARTS.every((key) => !current.value!.parts[key].rows.length))
const waitingLine = computed(() => {
  const count = current.value ? waitingFishNames(current.value).length : 0
  return count ? `${count} proposed name${count === 1 ? ' is' : 's are'} waiting for approval; the rows are kept.` : ''
})

async function completeFinish() {
  if (await run(entry.finish)) {
    finishWindow.value = { mode: 'done', problems: fishTransectProblems(current.value!, catalog.value) }
  }
}

async function finishTransect() {
  if (!current.value) return
  // it closes the open row itself and lists what is missing: no window for the row
  commitActiveBox()
  openRowKey.value = null
  const problems = fishTransectProblems(current.value, catalog.value)
  if (current.value.finished) finishWindow.value = { mode: 'done', problems }
  else if (problems.length) finishWindow.value = { mode: 'problems', problems }
  else await completeFinish()
}

async function goToProblem(problem: FishEntryProblem) {
  finishWindow.value = null
  await nextTick()
  if (problem.field) {
    samplerRef.value?.scrollIntoView({ block: 'nearest' })
    samplerRef.value?.focus()
    return
  }
  tab.value = problem.part!
  const row = part.value?.rows.find((item) => item.key === problem.rowKey)
  if (row) openRowOf(row)
  else nextTick(() => addButtonRef.value?.focus())
}

function startNext() {
  finishWindow.value = null
  if (current.value) openNewTransect(current.value)
}

function finishToList() {
  finishWindow.value = null
  backToTransects()
}

// ---------- practice transects ----------
const deletingTransect = ref<FishEntryTransect | null>(null)

const confirmDeleteTransect = () =>
  run(async () => {
    await entry.deletePractice(deletingTransect.value!)
    deletingTransect.value = null
  })

// ---------- species ----------
const speciesWindow = ref<'' | 'list' | 'proposals'>('')
const openSpeciesWindow = (name: 'list' | 'proposals') =>
  leaveRow(() =>
    run(async () => {
      await entry.flush()
      speciesWindow.value = name
    }),
  )

// ---------- keyboard ----------
let isFishListOpen = false
function onRowKeydown(event: KeyboardEvent) {
  const box = event.target as HTMLInputElement
  if (event.key === 'Escape' && !event.isComposing) {
    // the first Escape belongs to the open list of the Fish box
    if (isFishListOpen) isFishListOpen = false
    else {
      event.preventDefault()
      closeRow()
    }
    return
  }
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  if (box.tagName !== 'INPUT') return
  // from the edge of a box the arrows go to the next one
  const edge = event.key === 'ArrowLeft' ? 0 : box.value.length
  if (box.selectionStart !== edge || box.selectionEnd !== edge) return
  const boxes = [...(event.currentTarget as HTMLElement).querySelectorAll('input')]
  const next = boxes[boxes.indexOf(box) + (event.key === 'ArrowLeft' ? -1 : 1)]
  if (!next) return
  event.preventDefault()
  next.focus()
  next.select()
}

// ---------- the page ----------
async function init() {
  isBusy.value = true
  errorMsg.value = ''
  try {
    await entry.load()
  } catch (error) {
    errorMsg.value = await extractSdkResponseErrorMsg(error as any)
  } finally {
    isBusy.value = false
  }
}

useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  commitActiveBox()
  if (!isUnsaved.value) return
  event.preventDefault()
  event.returnValue = ''
})

onBeforeRouteLeave(async () => {
  commitActiveBox()
  return await run(entry.flush)
})

onMounted(init)
</script>

<template>
  <div class="relative h-full bg-white text-slate-800 text-sm" :class="themeClass">
    <div class="h-full overflow-auto">
      <div :style="themeStyle" class="pb-14">
        <header class="bg-cyan-900 text-white px-6 py-3 flex items-center justify-between border-b-4 border-cyan-500">
          <div>
            <div class="text-base font-semibold flex items-center gap-2">
              <span class="bg-cyan-500 text-white text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider">Fish</span>
              NMP - Fish Visual Census (new method) - Data Entry
            </div>
            <div class="text-xs opacity-75">
              Belt transect - Transient (wide belt, way out) + Cryptic (narrow belt, way back) - two parts of one transect
            </div>
          </div>
          <div v-if="!isBusy && !errorMsg" class="flex items-center gap-2" data-row-gate>
            <button
              v-if="proposals.length"
              type="button"
              class="text-xs bg-amber-400 text-amber-900 rounded px-2 py-1 font-semibold"
              @click="openSpeciesWindow('proposals')"
            >
              Proposed fish ({{ proposals.length }})
            </button>
            <button
              type="button"
              class="text-xs bg-white/15 hover:bg-white/25 text-white rounded px-2 py-1 font-semibold"
              @click="openSpeciesWindow('list')"
            >
              {{ canManageSpecies ? 'Edit species list' : 'Species list' }}
            </button>
          </div>
        </header>

        <main class="p-4 space-y-4">
          <section v-if="errorMsg" class="rounded-lg border-1 border-rose-300 bg-rose-50 text-rose-700 p-3" role="alert">
            {{ errorMsg }}
            <button type="button" class="ml-3 underline" @click="init">Try again</button>
          </section>
          <section v-else-if="isBusy" class="rounded-lg border-1 border-slate-200 bg-white p-4 text-slate-600">
            Loading fish entry...
          </section>

          <!-- the list of transects -->
          <section v-else-if="!current" class="bg-white border-1 border-slate-200 rounded-lg shadow-sm">
            <div
              class="px-4 py-2 bg-cyan-50 border-b border-cyan-200 font-semibold text-cyan-900 flex items-center justify-between"
            >
              <span>Fish transects</span>
              <button
                type="button"
                class="px-3 py-1 bg-cyan-600 text-white rounded text-sm hover:bg-cyan-700"
                @click="openNewTransect()"
              >
                + New transect
              </button>
            </div>
            <div class="p-3 overflow-x-auto">
              <table class="w-full text-xs">
                <thead>
                  <tr class="text-left text-slate-500 border-b border-slate-200">
                    <th
                      v-for="title in [
                        'Date',
                        'Site',
                        'Depth',
                        'Transect ID',
                        'Transect # (site)',
                        'Sampler',
                        'Buddy',
                        'T fish',
                        'C fish',
                        'Status',
                        '',
                      ]"
                      :key="title"
                      class="px-2 py-1"
                    >
                      {{ title }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="!transects.length">
                    <td colspan="11" class="px-2 py-6 text-center text-slate-400 italic">
                      No transects yet - click "+ New transect".
                    </td>
                  </tr>
                  <tr
                    v-for="transect in transects"
                    :key="transect.id"
                    class="border-b border-slate-100 hover:bg-slate-50"
                    :data-transect="transect.code"
                  >
                    <td class="px-2 py-1 font-mono">{{ transect.date }}</td>
                    <td class="px-2 py-1">{{ siteLabel(transect.siteId) }}</td>
                    <td class="px-2 py-1">{{ transect.depth }}</td>
                    <td class="px-2 py-1 font-mono">
                      {{ transect.code }}
                      <div v-if="rowsNotComplete(transect)" class="text-red-700 font-semibold font-sans">
                        {{ rowsNotComplete(transect) }} row{{ rowsNotComplete(transect) === 1 ? '' : 's' }} not complete
                      </div>
                    </td>
                    <td class="px-2 py-1">
                      #{{ transect.transectNo }}
                      <span v-if="transect.isTest" class="bg-amber-100 text-amber-800 rounded px-1.5 py-0.5">practice</span>
                    </td>
                    <td class="px-2 py-1">{{ samplerName(transect.samplerId) }}</td>
                    <td class="px-2 py-1">{{ transect.buddy }}</td>
                    <td class="px-2 py-1">{{ transect.parts.T.rows.length }}</td>
                    <td class="px-2 py-1">{{ transect.parts.C.rows.length }}</td>
                    <td class="px-2 py-1">
                      <span class="status" :class="statusOf(transect).kind">{{ statusOf(transect).text }}</span>
                    </td>
                    <td class="px-2 py-1 whitespace-nowrap text-right">
                      <button
                        v-if="entry.canDelete(transect)"
                        type="button"
                        class="mr-1 px-2 py-0.5 rounded border-1 border-red-300 bg-white text-red-700 text-xs hover:bg-red-50"
                        @click="deletingTransect = transect"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        class="px-2 py-0.5 rounded border-1 border-cyan-300 bg-cyan-50 text-cyan-700 hover:bg-cyan-100 text-xs font-semibold disabled:opacity-50"
                        :disabled="isOperating"
                        @click="openTransect(transect.id)"
                      >
                        Open &raquo;
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- the open transect -->
          <fieldset v-else :disabled="isOperating" class="bg-white border-1 border-slate-200 rounded-lg shadow-sm min-w-0">
            <div class="px-4 py-3 bg-cyan-50 border-b border-cyan-200 flex items-center gap-4 flex-wrap text-xs text-cyan-900">
              <button
                type="button"
                data-row-gate
                class="px-3 py-1 rounded border-1 border-cyan-300 bg-white text-cyan-700 hover:bg-cyan-100 font-semibold"
                @click="backToTransects"
              >
                &laquo; Back to transects
              </button>
              <span>
                <b data-testid="fish-transect-code">{{ current.code }}</b> - transect #{{ current.transectNo }} at
                {{ siteLabel(current.siteId) }} ({{ current.depth }} m) &middot; {{ current.date }} &middot; sampler
                {{ samplerName(current.samplerId) || '-' }} &middot; buddy {{ current.buddy || '-' }}
              </span>
              <span class="status" :class="statusOf(current).kind" data-testid="fish-transect-status">{{
                statusOf(current).text
              }}</span>
              <span v-if="current.isTest" class="bg-amber-100 text-amber-800 rounded px-2 py-0.5 font-semibold">practice</span>
              <label class="flex items-center gap-1"
                >Sampler
                <select
                  ref="samplerRef"
                  :value="current.samplerId ?? ''"
                  class="border-1 border-slate-300 rounded pl-1 pr-7 py-0.5 text-xs bg-white"
                  data-testid="fish-sampler"
                  @change="onSamplerChange"
                >
                  <option value="">- pick -</option>
                  <option v-for="sampler in currentSamplers" :key="sampler.id" :value="sampler.id">{{ sampler.name }}</option>
                </select>
              </label>
              <span v-if="saveError" role="alert" class="ml-auto text-red-700 font-semibold">
                Not saved: {{ saveError }}
                <button type="button" class="underline" data-row-gate @click="retrySave">Try again</button>
              </span>
              <span v-else class="ml-auto text-slate-500" data-testid="fish-save-state">{{
                isUnsaved ? 'Saving…' : 'Saved as you type'
              }}</span>
            </div>
            <p
              v-if="current.notes"
              dir="auto"
              class="px-4 pt-2 text-xs text-slate-600 whitespace-pre-line"
              v-text="current.notes"
            ></p>

            <div class="px-4 pt-3 flex gap-2" data-row-gate>
              <button
                v-for="key in FISH_PARTS"
                :key="key"
                type="button"
                class="px-4 py-1.5 rounded-t text-sm font-semibold border-1 border-b-0"
                :class="tab === key ? 'bg-cyan-600 text-white border-cyan-600' : 'bg-white border-slate-200 text-slate-500'"
                :aria-pressed="tab === key"
                @click="setTab(key)"
              >
                {{ FISH_PART_NAMES[key] }} ({{ key }}) - {{ current.parts[key].rows.length }}
              </button>
            </div>

            <div v-if="part" class="p-4 border-t border-slate-200">
              <div class="flex items-end gap-3 mb-3 p-3 bg-indigo-50 border-1 border-indigo-200 rounded">
                <label class="block text-[11px] font-semibold text-indigo-900 uppercase"
                  >Area surveyed (m2) [{{ tab }}]
                  <input
                    :key="tab"
                    v-held="part.area"
                    type="number"
                    min="0"
                    step="any"
                    class="block mt-1 w-28 border-1 border-slate-300 rounded px-2 py-1 font-mono text-sm font-normal"
                    data-testid="fish-area"
                    @change="onAreaChange"
                  />
                </label>
                <div class="text-[11px] text-indigo-800 leading-snug">
                  {{
                    tab === 'T'
                      ? 'Transient: wide belt (2 m, 1 m each side) counted on the way out.'
                      : 'Cryptic: narrow belt (1 m) counted on the way back.'
                  }}
                  Density per m2 for each fish = count / area. Adjust the area if the belt length differed for this transect.
                </div>
              </div>

              <datalist id="fish-entry-options">
                <option v-for="option in fishOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
              </datalist>

              <div ref="rowsRef" class="space-y-2">
                <div v-if="!part.rows.length" class="text-xs text-slate-400 italic py-3">
                  No {{ tab }} fish yet. Click "+ Add fish".
                </div>
                <template v-for="(row, index) in part.rows" :key="row.key">
                  <!-- the open row -->
                  <div
                    v-if="row.key === openRowKey"
                    class="rounded-lg border-1 border-slate-300 bg-white p-3 ring-1 ring-slate-200"
                    data-testid="fish-open-row"
                    tabindex="-1"
                    @focusout="onRowFocusOut(row, $event)"
                    @keydown="onRowKeydown"
                  >
                    <div class="grid grid-cols-12 gap-2 items-start">
                      <div class="col-span-1 text-[10px] text-slate-500 uppercase">#{{ index + 1 }}</div>
                      <div class="col-span-11 flex justify-end -mb-1">
                        <button
                          type="button"
                          class="px-3 py-1 rounded border-1 border-slate-400 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100"
                          title="Close this row (Esc)"
                          @click="closeRow"
                        >
                          Close &#9650;
                        </button>
                      </div>
                      <div class="col-span-12 md:col-span-4">
                        <label class="block text-[10px] text-slate-500 uppercase"
                          >Fish <span class="text-slate-400 normal-case">- type Hebrew or English or family</span>
                          <input
                            v-held="row.raw"
                            type="text"
                            list="fish-entry-options"
                            data-box="fish"
                            dir="auto"
                            autocomplete="off"
                            placeholder="acanthurus / בתרן / Acanthuridae"
                            class="mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-xs normal-case"
                            @input="isFishListOpen = true"
                            @blur="isFishListOpen = false"
                            @change="onFishChange(row, $event)"
                          />
                        </label>
                        <div class="mt-1 text-[11px] leading-tight min-h-[1rem]">
                          <FishEntryRowName :row="row" :fish="fishOf(row)" />
                          <span v-if="fishHint" role="alert" class="text-red-700 font-semibold">{{ fishHint }}</span>
                        </div>
                      </div>
                      <div class="col-span-4 md:col-span-2">
                        <label class="block text-[10px] text-slate-500 uppercase"
                          >Count
                          <input
                            v-held="row.count"
                            data-box="count"
                            type="text"
                            inputmode="numeric"
                            autocomplete="off"
                            title="Whole numbers from 1, up to 6 digits"
                            class="mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-xs font-mono"
                            @beforeinput="onCountBeforeInput"
                            @input="onCountInput(row, $event)"
                          />
                        </label>
                      </div>
                      <div class="col-span-4 md:col-span-2" :class="{ invisible: isCoral(row) }">
                        <div class="text-[10px] text-slate-500 uppercase mb-1">Adult / Juvenile</div>
                        <div class="flex gap-1">
                          <button
                            v-for="stage in (['A', 'J'] as const)"
                            :key="stage"
                            type="button"
                            class="flex-1 text-xs rounded border-1 px-1 py-1"
                            :class="row.stage === stage ? 'bg-cyan-600 text-white border-cyan-600' : 'border-slate-300'"
                            :aria-pressed="row.stage === stage"
                            @click="setStage(row, stage)"
                          >
                            {{ stage }}
                          </button>
                        </div>
                      </div>
                      <div class="col-span-4 md:col-span-3">
                        <div class="text-[10px] text-slate-500 uppercase mb-1">Traits (from list)</div>
                        <div class="text-[11px] text-slate-600 leading-tight">
                          {{
                            [
                              fishOf(row).habitat && `hab: ${fishOf(row).habitat}`,
                              fishOf(row).schooling,
                              fishOf(row).diet && `diet ${fishOf(row).diet}`,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          }}
                          <span v-if="fishOf(row).tc && fishOf(row).tc !== tab" class="text-amber-600"
                            >usually {{ fishOf(row).tc }}</span
                          >
                          <div class="text-slate-400">density: {{ density(row.count, part.area) }} ind/m2</div>
                        </div>
                      </div>
                      <input
                        v-held="row.note"
                        type="text"
                        dir="auto"
                        placeholder="Note - anything to say about this fish"
                        aria-label="Note"
                        class="col-span-12 border-1 border-slate-200 rounded px-2 py-1 text-xs"
                        @input="onNoteInput(row, $event)"
                      />
                      <div class="col-span-12 flex justify-end">
                        <button
                          type="button"
                          class="px-2 py-0.5 rounded border-1 border-red-300 bg-white text-red-700 text-xs hover:bg-red-50"
                          @click="askDeleteRow(row)"
                        >
                          Delete row
                        </button>
                      </div>
                    </div>
                  </div>

                  <!-- a closed line -->
                  <div
                    v-else
                    role="button"
                    tabindex="0"
                    data-row-gate
                    data-testid="fish-closed-row"
                    title="Open this row"
                    class="rounded-lg border-1 bg-slate-50 hover:bg-slate-100 px-3 py-2 flex items-center gap-3 text-xs cursor-pointer"
                    :class="fishRowGap(row) ? 'fish-row-gap border-red-600' : 'border-slate-200'"
                    @click="openRowOf(row)"
                    @keydown.enter.self.prevent="openRowOf(row)"
                    @keydown.space.self.prevent="openRowOf(row)"
                  >
                    <span class="font-bold text-slate-500 w-8 shrink-0">#{{ index + 1 }}</span>
                    <span v-if="isEmptyFishRow(row)" class="italic text-slate-400 flex-1">empty row</span>
                    <template v-else>
                      <span class="flex-1 min-w-0 leading-tight"
                        ><FishEntryRowName :row="row" :fish="fishOf(row)" is-short
                      /></span>
                      <span class="font-mono w-14 text-right">{{ row.count ?? '' }}</span>
                      <span class="w-5 text-center font-semibold text-slate-600">{{ row.fish ? row.stage ?? '' : '' }}</span>
                      <span class="text-slate-400 whitespace-nowrap">{{ density(row.count, part.area) }} ind/m2</span>
                    </template>
                    <span v-if="fishRowGap(row)" class="text-red-700 font-bold whitespace-nowrap">{{
                      fishGapWords(fishRowGap(row) as 'count' | 'name')
                    }}</span>
                  </div>
                </template>
              </div>

              <div class="mt-3" data-row-gate>
                <button
                  ref="addButtonRef"
                  type="button"
                  class="px-3 py-1 bg-cyan-600 text-white rounded text-xs hover:bg-cyan-700"
                  @click="addFish"
                >
                  + Add fish
                </button>
                <button
                  type="button"
                  class="ml-1 px-3 py-1 bg-green-600 text-white rounded text-xs font-semibold hover:bg-green-700"
                  title="The transect is done: close the open row, list anything still missing, then mark the transect Finished"
                  @click="finishTransect"
                >
                  &#10003; Finish transect
                </button>
                <span class="ml-3 text-xs text-slate-500" data-testid="fish-summary">{{ summary }}</span>
              </div>
            </div>
          </fieldset>
        </main>
      </div>
    </div>

    <SurveyEntryDisplayControls />

    <SurveyEntryDialog v-if="newTransect" title="Start new fish transect" @close="newTransect = null">
      <form id="fish-new-transect" class="grid grid-cols-2 gap-3 text-xs text-slate-600" @submit.prevent="confirmNewTransect">
        <label
          >Date
          <input v-model="newTransect.date" name="date" type="date" class="field font-mono" />
        </label>
        <label
          >Site
          <select v-model="newTransect.siteId" name="site" data-autofocus class="field">
            <option value="">- pick -</option>
            <option v-for="site in sites" :key="site.id" :value="site.id">{{ site.label }}</option>
          </select>
        </label>
        <label
          >Sampler
          <select v-model="newTransect.samplerId" name="sampler" class="field">
            <option :value="null">- pick -</option>
            <option v-for="sampler in offeredSamplers" :key="sampler.id" :value="sampler.id">{{ sampler.name }}</option>
          </select>
        </label>
        <label
          >Buddy
          <select v-model="newTransect.buddy" name="buddy" class="field">
            <option value="">- pick -</option>
            <option v-for="sampler in offeredSamplers" :key="sampler.id">{{ sampler.name }}</option>
          </select>
        </label>
        <div>
          Transect # <span class="text-slate-400">(this site, this year)</span>
          <div class="field font-mono bg-slate-50 min-h-[1.75rem]">{{ nextCode?.no }}</div>
        </div>
        <div>
          Transect ID
          <div class="field font-mono bg-slate-50 min-h-[1.75rem]" data-testid="fish-next-code">{{ nextCode?.code }}</div>
        </div>
        <p class="col-span-2">The system gives the number, in the order of entry.</p>
        <label class="col-span-2"
          >Notes
          <textarea v-model="newTransect.notes" name="notes" rows="2" dir="auto" class="field"></textarea>
        </label>
        <label class="col-span-2 flex items-center gap-2">
          <input v-model="newTransect.isTest" name="isTest" type="checkbox" />
          This is practice (TEST) data: it reaches no report and takes no real number
        </label>
        <p v-if="newTransectError" role="alert" class="col-span-2 text-red-700 font-semibold">{{ newTransectError }}</p>
      </form>
      <template #buttons>
        <button type="button" class="btn-plain" @click="newTransect = null">Cancel</button>
        <button type="submit" form="fish-new-transect" class="btn-main bg-cyan-700 hover:bg-cyan-800" :disabled="isOperating">
          Create
        </button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog v-if="rowWarning" :title="rowWarning.title" role="alertdialog" @close="leaveForNow">
      <p>{{ rowWarning.text }}</p>
      <template #buttons>
        <button type="button" class="btn-plain" @click="leaveForNow">Leave it for now</button>
        <button type="button" class="btn-main bg-cyan-700 hover:bg-cyan-800" @click="goBackToRow">Go back to the row</button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog
      v-if="deletingRow"
      :title="`Delete row #${deletingRow.index + 1} (${FISH_PART_NAMES[tab]})?`"
      role="alertdialog"
      @close="deletingRow = null"
    >
      <p>{{ fishRowHolds(deletingRow.row, catalog) }}</p>
      <template #buttons>
        <button type="button" data-autofocus class="btn-main bg-cyan-700 hover:bg-cyan-800" @click="deletingRow = null">
          Keep the row
        </button>
        <button type="button" class="btn-main bg-red-600 hover:bg-red-700" @click="confirmDeleteRow">Delete row</button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog
      v-if="deletingTransect"
      :title="`Delete practice transect ${deletingTransect.code}?`"
      role="alertdialog"
      @close="deletingTransect = null"
    >
      <p>Its {{ deletingTransect.parts.T.rows.length + deletingTransect.parts.C.rows.length }} rows are deleted with it.</p>
      <template #buttons>
        <button type="button" data-autofocus class="btn-main bg-cyan-700 hover:bg-cyan-800" @click="deletingTransect = null">
          Keep it
        </button>
        <button type="button" class="btn-main bg-red-600 hover:bg-red-700" :disabled="isOperating" @click="confirmDeleteTransect">
          Delete transect
        </button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog
      v-if="finishWindow && current"
      :key="finishWindow.mode"
      :title="finishWindow.mode === 'done' ? 'Transect finished' : 'Finish transect'"
      tone="green"
      width="600px"
      @close="finishWindow = null"
    >
      <p v-if="finishWindow.mode === 'done'" class="font-semibold mb-2">
        {{ current.code }} is finished{{
          finishWindow.problems.length
            ? ` with ${finishWindow.problems.length} open item${finishWindow.problems.length === 1 ? '' : 's'}`
            : ''
        }}.
      </p>
      <p v-else-if="hasNoRows" class="mb-2">There are no rows yet, so there is nothing to finish: add the rows first.</p>
      <p v-else class="mb-2">
        {{ finishWindow.problems.length }} thing{{ finishWindow.problems.length === 1 ? ' is' : 's are' }} still open in
        {{ current.code }}. Fix {{ finishWindow.problems.length === 1 ? 'it' : 'them' }} now (Go to opens the row), or finish
        anyway: a row that is not complete stays out of the reports, and an empty row is not kept.
      </p>
      <ul v-if="finishWindow.problems.length" class="space-y-1.5 mb-2">
        <li
          v-for="problem in finishWindow.problems"
          :key="problem.text"
          class="flex items-start gap-2 border-1 border-red-200 bg-red-50 rounded px-2 py-1.5"
        >
          <span class="flex-1 text-red-900">{{ problem.text }}</span>
          <button
            type="button"
            class="shrink-0 px-2 py-0.5 rounded border-1 border-slate-400 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100"
            @click="goToProblem(problem)"
          >
            Go to
          </button>
        </li>
      </ul>
      <p v-if="waitingLine" class="text-xs text-slate-600">{{ waitingLine }}</p>
      <template #buttons>
        <template v-if="finishWindow.mode === 'done'">
          <button type="button" class="btn-main bg-green-600 hover:bg-green-700" @click="startNext">
            Start the next transect
          </button>
          <button type="button" class="btn-plain" @click="finishToList">Back to transects</button>
          <button type="button" data-autofocus class="btn-plain" @click="finishWindow = null">Stay</button>
        </template>
        <template v-else>
          <button type="button" data-autofocus class="btn-plain" @click="finishWindow = null">
            {{ hasNoRows ? 'Go back' : 'Go back and fix' }}
          </button>
          <button
            v-if="!hasNoRows"
            type="button"
            class="btn-main bg-green-600 hover:bg-green-700"
            :disabled="isOperating"
            @click="completeFinish"
          >
            Finish anyway
          </button>
        </template>
      </template>
    </SurveyEntryDialog>

    <FishEntrySpeciesModal
      v-if="speciesWindow === 'list'"
      :catalog="catalog"
      :can-edit="canManageSpecies"
      :save="entry.editSpecies"
      @close="speciesWindow = ''"
    />
    <FishEntryProposalsModal
      v-if="speciesWindow === 'proposals'"
      :proposals="proposals"
      :catalog="catalog"
      :can-manage="canManageSpecies"
      :approve="entry.approveSpecies"
      :reject="entry.rejectSpecies"
      @close="speciesWindow = ''"
    />
  </div>
</template>

<style scoped lang="scss">
.status {
  @apply inline-block text-xs px-2 py-0.5 rounded font-semibold;

  &.progress {
    @apply bg-slate-200 text-slate-700;
  }

  &.open {
    @apply bg-amber-300 text-amber-900;
  }

  &.done {
    @apply bg-green-700 text-white;
  }
}

.field {
  @apply block mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-xs text-slate-800;
}

.btn-plain {
  @apply px-3 py-1 border-1 border-slate-300 rounded text-sm hover:bg-slate-100;
}

.btn-main {
  @apply px-4 py-1 text-white rounded text-sm font-semibold;

  &:disabled {
    @apply opacity-50;
  }
}
</style>
