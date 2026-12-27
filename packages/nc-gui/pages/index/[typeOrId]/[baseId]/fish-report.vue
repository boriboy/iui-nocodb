<script setup lang="ts">
import type { TableType } from 'nocodb-sdk'
import { buildFishReportData } from '~/utils/fishReport/dataset'
import { mountFishReport } from '~/utils/fishReport/engine'

definePageMeta({
  hideHeader: true,
  hasSidebar: true,
})

type RowRecord = Record<string, any>

const { $api } = useNuxtApp()
const { base } = storeToRefs(useBase())
const { baseTables } = storeToRefs(useTablesStore())
const { loadProjectTables } = useTablesStore()
const { getMeta } = useMetas()

const isBusy = ref(true)
const errorMsg = ref('')
const summary = ref({ transects: 0, observations: 0 })

let unmountReport: (() => void) | null = null

const BELT = '(method,eq,belt_transect)'

const tableByNames = (tables: TableType[], names: string[]) => {
  return (
    tables.find((table) => names.includes((table.table_name || '').toLowerCase())) ||
    tables.find((table) => names.includes((table.title || '').toLowerCase())) ||
    null
  )
}

const listAllRows = async (meta: TableType, params: Record<string, any> = {}, pageLimit = 1000) => {
  const baseId = base.value?.id
  if (!baseId) return []

  const collected: RowRecord[] = []
  let offset = 0

  while (true) {
    const response = await $api.dbTableRow.list('noco', baseId, meta.id as string, {
      ...params,
      limit: pageLimit,
      offset,
    })

    const list = (response?.list ?? []) as RowRecord[]
    collected.push(...list)

    if (list.length < pageLimit) break
    offset += pageLimit
  }

  return collected
}

const init = async () => {
  try {
    isBusy.value = true
    errorMsg.value = ''

    // opened by its address or reloaded, the page is there before the base is
    await until(() => base.value?.id).toBeTruthy({ timeout: 20000 })
    if (!base.value?.id) return

    await loadProjectTables(base.value.id)
    const tables = (baseTables.value.get(base.value.id) || []) as TableType[]

    const names = {
      transects: 'v_fish_report_transects',
      observations: 'v_fish_report_observations',
      coral: 'v_fish_report_coral',
      species: 'v_fish_report_species',
      families: 'v_fish_report_families',
    } as const

    const found = Object.fromEntries(Object.entries(names).map(([key, name]) => [key, tableByNames(tables, [name])])) as Record<
      keyof typeof names,
      TableType | null
    >

    if (Object.values(found).some((table) => !table)) {
      errorMsg.value = 'Required fish report views (v_fish_report_*) are missing in this base. Sync the metadata of the database and try again.'
      return
    }

    const metas = Object.fromEntries(
      await Promise.all(
        (Object.keys(found) as (keyof typeof names)[]).map(async (key) => [key, (await getMeta(base.value!.id!, found[key]!.id as string)) as TableType]),
      ),
    ) as Record<keyof typeof names, TableType>

    const [transects, observations, coral, species, families] = await Promise.all([
      listAllRows(metas.transects, { where: BELT }),
      listAllRows(metas.observations, { where: BELT }),
      listAllRows(metas.coral, { where: BELT }),
      listAllRows(metas.species),
      listAllRows(metas.families),
    ])

    if (!transects.length) {
      errorMsg.value = 'No belt-transect fish data found. Run the fish import (npm run db:refresh:fish) first.'
      return
    }

    summary.value = { transects: transects.length, observations: observations.length }
    isBusy.value = false
    await nextTick()
    unmountReport = mountFishReport(buildFishReportData({ transects, observations, coral, species, families }))
  } catch (error: any) {
    errorMsg.value = await extractSdkResponseErrorMsg(error)
  } finally {
    isBusy.value = false
  }
}

onMounted(init)

onBeforeUnmount(() => {
  unmountReport?.()
  unmountReport = null
})
</script>

<template>
  <div class="fish-report h-full overflow-auto bg-slate-200 text-slate-800">
    <header class="bg-slate-800 text-white px-6 py-3 flex items-center justify-between border-b-4 border-sky-500 no-print">
      <div>
        <div class="font-semibold text-lg">NMP - Fish Report</div>
        <div class="text-xs opacity-80">Belt-transect fish report, computed from the fish survey tables</div>
      </div>
    </header>

    <div class="max-w-7xl mx-auto p-4">
      <section v-if="errorMsg" class="rounded-lg border border-rose-300 bg-rose-50 text-rose-700 p-3 text-sm">
        {{ errorMsg }}
      </section>

      <section v-if="isBusy" class="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">Loading fish report...</section>

      <div v-show="!isBusy && !errorMsg">
        <h1 class="text-2xl font-bold">Fish report - belt transects</h1>
        <p class="text-sm text-slate-500 mt-1">
          Belt-transect fish survey, {{ summary.transects.toLocaleString('en-US') }} transects and
          {{ summary.observations.toLocaleString('en-US') }} observation rows. Every number below is computed in this page from the
          database rows. Old box (prism) surveys are not used here.
        </p>
        <p id="print-summary" class="print-only text-xs text-slate-600 mt-1"></p>

        <div id="ctl" class="sticky top-0 z-40 mt-3 bg-white/95 backdrop-blur rounded-lg border border-slate-200 p-3 shadow-sm">
          <div class="flex flex-wrap gap-x-6 gap-y-2 items-end">
            <label class="text-xs font-medium text-slate-500">
              Report year
              <select id="c-year" class="mt-1 block border rounded px-2 py-1 text-sm text-slate-800"></select>
            </label>
            <div>
              <div class="text-xs font-medium text-slate-500 mb-1">Sites</div>
              <div id="c-sites" class="flex flex-wrap gap-1.5"></div>
            </div>
            <label class="chip"><input id="c-prev" type="checkbox" /> Compare with previous year</label>
            <div>
              <div class="text-xs font-medium text-slate-500 mb-1">Family and species tables per</div>
              <div class="flex gap-1.5">
                <label class="chip"><input type="radio" name="c-unit" value="100" /> 100 m²</label>
                <label class="chip"><input type="radio" name="c-unit" value="1" /> m²</label>
              </div>
            </div>
            <label class="text-xs font-medium text-slate-500">
              Most common species: Eilat mean at least
              <span class="flex items-center gap-1 mt-1">
                <input id="c-thr" type="number" step="any" min="0" class="w-20 border rounded px-2 py-1 text-sm text-slate-800" />
                <span id="c-thr-unit" class="text-slate-500 font-normal"></span>
              </span>
            </label>
            <div class="ml-auto flex gap-2">
              <button id="c-reset" class="px-3 py-1.5 bg-slate-100 border border-slate-300 rounded text-sm">Reset to defaults</button>
              <button id="c-print" class="px-3 py-1.5 bg-sky-600 text-white rounded text-sm">Print</button>
            </div>
          </div>
          <nav id="c-nav" class="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-sky-700"></nav>
        </div>

        <details id="choices" class="mt-3 bg-white rounded-lg border border-slate-200 p-3 no-print">
          <summary class="cursor-pointer text-sm font-semibold">
            Analysis choices <span id="choices-state" class="font-normal text-slate-500"></span>
          </summary>
          <p class="text-xs text-slate-500 mt-1">
            Where the way a number is made is a matter of choice, the defaults below apply. Each choice is listed under "Definitions and data notes".
          </p>
          <div id="choices-list" class="mt-1"></div>
        </details>

        <div id="sections"></div>
      </div>
    </div>
    <div id="tip" role="tooltip"></div>
  </div>
</template>

<style>
.fish-report {
  --s1: #2a78d6;
  --s2: #eb6834;
  --s3: #1baf7a;
  --s4: #eda100;
  --s5: #e87ba4;
  --s6: #008300;
  --s7: #4a3aa7;
  --s8: #e34948;
  --other: #c3c2b7;
  --prev: #b9b7ae;
}
.fish-report .chip {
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
.fish-report .chip input {
  accent-color: #0284c7;
}
.fish-report .chip:has(input:checked) {
  background: #e0f2fe;
  border-color: #38bdf8;
}
.fish-report .rt {
  border-collapse: separate;
  border-spacing: 0;
  min-width: 100%;
}
.fish-report .rt th,
.fish-report .rt td {
  padding: 0.22rem 0.5rem;
  font-size: 0.8rem;
  white-space: nowrap;
  border-top: 1px solid #f1f5f9;
  vertical-align: top;
}
.fish-report .rt thead th {
  position: sticky;
  top: 0;
  z-index: 5;
  background: #f8fafc;
  box-shadow: inset 0 -1px 0 #cbd5e1;
  text-align: left;
  font-weight: 600;
  color: #475569;
}
.fish-report .rt thead tr.gh th {
  top: 0;
  text-align: center;
  border-left: 1px solid #e2e8f0;
}
.fish-report .rt thead tr.gh + tr th {
  top: 1.6rem;
}
.fish-report .rt td.num,
.fish-report .rt th.num {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.fish-report .rt td.lbl {
  white-space: normal;
  min-width: 14rem;
  max-width: 22rem;
}
.fish-report .rt tr.grp td {
  background: #f1f5f9;
  font-weight: 600;
  color: #334155;
}
.fish-report .rt tbody tr:hover td {
  background: #f0f9ff;
}
.fish-report .rt td[dir='rtl'],
.fish-report span[dir='rtl'] {
  font-family: 'Segoe UI', 'Arial Hebrew', Arial, sans-serif;
}
.fish-report .tscroll {
  max-height: 70vh;
  overflow: auto;
  border: 1px solid #e2e8f0;
  border-radius: 0.4rem;
  background: #fff;
}
.fish-report .fig {
  margin-top: 0.75rem;
}
.fish-report .legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  font-size: 0.75rem;
  color: #52514e;
  margin: 0.25rem 0 0.35rem;
}
.fish-report .legend i {
  display: inline-block;
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 0.15rem;
  margin-right: 0.3rem;
  vertical-align: -0.05rem;
}
.fish-report .chart {
  width: 100%;
  overflow: hidden;
}
.fish-report .chart svg {
  display: block;
}
.fish-report .chart svg text {
  font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
  fill: #52514e;
}
.fish-report .chart svg .gl {
  stroke: #e1e0d9;
  stroke-width: 1;
}
.fish-report .chart svg .ax {
  stroke: #a8a79f;
  stroke-width: 1;
}
.fish-report #tip {
  position: fixed;
  z-index: 80;
  pointer-events: none;
  background: #0f172a;
  color: #fff;
  font-size: 0.75rem;
  line-height: 1.35;
  padding: 0.35rem 0.55rem;
  border-radius: 0.35rem;
  max-width: 24rem;
  display: none;
  white-space: pre-line;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
}
.fish-report section.card {
  margin-top: 1.25rem;
  background: #fff;
  border: 1px solid #e2e8f0;
  border-radius: 0.5rem;
  padding: 1rem;
  scroll-margin-top: 9rem;
}
.fish-report section.card h2 {
  font-size: 1.1rem;
  font-weight: 700;
}
.fish-report .sub {
  font-size: 0.8rem;
  color: #64748b;
  margin-top: 0.15rem;
}
.fish-report .formula {
  font-family: ui-monospace, Consolas, monospace;
  font-size: 0.78rem;
  background: #f8fafc;
  border: 1px solid #e2e8f0;
  border-radius: 0.3rem;
  padding: 0.1rem 0.35rem;
}
.fish-report .opt {
  border-top: 1px solid #f1f5f9;
  padding: 0.5rem 0;
}
.fish-report .opt .why {
  font-size: 0.72rem;
  color: #64748b;
  margin-top: 0.15rem;
}
.fish-report li .why {
  font-size: 0.72rem;
  color: #64748b;
}
.fish-report .grid-figs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
  gap: 1rem;
}
.fish-report .print-only {
  display: none;
}
@media print {
  .fish-report .no-print,
  .fish-report #tip,
  .fish-report #ctl {
    display: none !important;
  }
  .fish-report .print-only {
    display: block;
  }
  .fish-report {
    background: #fff !important;
    overflow: visible !important;
  }
  .fish-report .tscroll {
    max-height: none;
    overflow: visible;
    border: 0;
  }
  .fish-report .rt thead th {
    position: static;
  }
  .fish-report section.card {
    border: 0;
    padding: 0;
    margin-top: 1rem;
    break-inside: auto;
  }
  .fish-report .fig,
  .fish-report .chart,
  .fish-report .legend {
    break-inside: avoid;
  }
  .fish-report details > * {
    display: block;
  }
}
</style>
