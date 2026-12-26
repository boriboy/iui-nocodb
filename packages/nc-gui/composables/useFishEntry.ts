import type { TableType } from 'nocodb-sdk'
import { createSerialSaveQueue } from '~/utils/serialSaveQueue'
import {
  FISH_DEFAULT_AREA,
  FISH_PARTS,
  FISH_PLATFORM_SOURCE,
  buildFishCatalog,
  fishFlag,
  fishIdLevel,
  fishNameKey,
  fishRowPayload,
  fishRowSignature,
  fishSpeciesPayload,
  fishTransectCode,
  nextFishRowOrder,
  nextFishTransectNo,
  readFishTransect,
} from '~/utils/fishEntry'
import type { FishCatalog, FishEntryRow, FishEntryTransect, FishPart, FishSpeciesForm } from '~/utils/fishEntry'

type Row = Record<string, any>
type StoredRow = NonNullable<FishEntryRow['stored']>

// the columns are named to notice metadata that is older than the migrations
const TABLES = {
  sites: [],
  samplers: ['surveys_fish', 'is_active'],
  fish_methods: [],
  fish_families: [],
  fish_species: [],
  fish_species_sites: [],
  fish_transects: ['status', 'created_by', 'transient_area_m2', 'cryptic_area_m2'],
  fish_observations: ['note', 'is_complete'],
  fish_coral_occupancy: ['note'],
} as const
type TableName = keyof typeof TABLES

const STORE = {
  observation: { table: 'fish_observations', pk: 'observation_id' },
  coral: { table: 'fish_coral_occupancy', pk: 'occupancy_id' },
} as const

export interface NewFishTransect {
  date: string
  siteId: string
  samplerId: number | null
  buddy: string
  notes: string
  isTest: boolean
}

/** Who may enter fish data: editors and up, unless the data source that holds the fish tables is set to read-only */
export function useFishEntryAccess() {
  const { isUIAllowed } = useRoles()
  const { base } = storeToRefs(useBase())
  const { baseTables } = storeToRefs(useTablesStore())

  // no source is injected outside a table view, and without one isUIAllowed always refuses dataEdit
  const canEnter = computed(() => {
    const table = baseTables.value.get(base.value?.id as string)?.find((entry) => entry.table_name === 'fish_transects')
    const source = base.value?.sources?.find((entry) => entry.id === table?.source_id)
    return isUIAllowed('dataEdit', { skipSourceCheck: true }) && !source?.is_data_readonly
  })
  return { canEnter }
}

/** Reads and writes everything the fish entry page works on. The page itself only changes `current` and calls `changed()`. */
export function useFishEntry() {
  const { $api } = useNuxtApp()
  const { user } = useGlobal()
  const { isUIAllowed, loadRoles } = useRoles()
  const { canEnter } = useFishEntryAccess()
  const { base } = storeToRefs(useBase())
  const { loadProjectTables } = useTablesStore()
  const { getMeta } = useMetas()

  const tableIds = {} as Record<TableName, string>
  let beltMethodId = 0
  let lastKey = 0

  const catalog = shallowRef<FishCatalog>(buildFishCatalog([], []))
  const sites = ref<{ id: string; label: string; depth: number }[]>([])
  const samplers = ref<{ id: number; name: string; offered: boolean }[]>([])
  const transects = ref<FishEntryTransect[]>([])
  const currentId = ref<number | null>(null)
  const current = computed(() => transects.value.find((transect) => transect.id === currentId.value) ?? null)

  /** The open transect holds something that is not in the database yet */
  const isUnsaved = ref(false)
  const saveError = ref('')

  /** Held by the NMP representative: approve, reject and edit species (R3), delete any practice transect (R8) */
  const canManageSpecies = computed(() => isUIAllowed('fishSpeciesManage'))
  const canDelete = (transect: FishEntryTransect) =>
    transect.isTest && (canManageSpecies.value || transect.createdBy === user.value?.id)

  // ---------- the row API ----------
  const baseId = () => {
    if (!base.value?.id) throw new Error('The current base is not available.')
    return base.value.id
  }

  async function list(table: TableName, query: { where?: string; fields?: string } = {}) {
    const rows: Row[] = []
    while (true) {
      const response = await $api.dbTableRow.list('noco', baseId(), tableIds[table], {
        ...query,
        limit: 1000,
        offset: rows.length,
      } as any)
      const page = response?.list as Row[] | undefined
      if (!Array.isArray(page)) throw new Error(`Could not read ${table}.`)
      rows.push(...page)
      if (!page.length || rows.length >= Number(response.pageInfo?.totalRows ?? 0)) return rows
    }
  }
  const create = (table: TableName, values: Row) =>
    $api.dbTableRow.create('noco', baseId(), tableIds[table], values) as Promise<Row>
  const update = (table: TableName, id: string | number, values: Row) =>
    $api.dbTableRow.update('noco', baseId(), tableIds[table], encodeURIComponent(String(id)), values)
  const remove = async (table: TableName, id: string | number) => {
    try {
      await $api.dbTableRow.delete('noco', baseId(), tableIds[table], encodeURIComponent(String(id)))
    } catch (error: any) {
      // gone already: an earlier try reached the database and only its answer was lost
      if (error?.response?.status !== 404) throw error
    }
  }
  const updateObservationsOfSpecies = (speciesId: number, values: Row) =>
    $api.dbTableRow.bulkUpdateAll('noco', baseId(), tableIds.fish_observations, values, { where: `(species_id,eq,${speciesId})` })

  // ---------- loading ----------
  async function loadCatalog() {
    const [species, families] = await Promise.all([list('fish_species'), list('fish_families')])
    catalog.value = buildFishCatalog(species, families)
    adoptApprovedNames()
  }

  /** Rows typed under a name that is on the list by now follow it. That is not a change made by the diver (R1). */
  function adoptApprovedNames() {
    for (const transect of transects.value) {
      for (const part of FISH_PARTS) {
        const { area, rows } = transect.parts[part]
        for (const row of rows) {
          if (row.fish?.kind !== 'proposed') continue
          const entry = catalog.value.speciesByName.get(fishNameKey(row.fish.name))
          if (entry?.status !== 'active') continue
          const wasSaved = row.savedSignature === fishRowSignature(row, area)
          row.fish = { kind: 'listed', speciesId: entry.id }
          row.raw = entry.species
          if (wasSaved) row.savedSignature = fishRowSignature(row, area)
        }
      }
    }
  }

  const read = (transect: Row, observations: Row[], corals: Row[]) =>
    readFishTransect(transect, observations, corals, catalog.value, () => ++lastKey)

  /** The transects typed on this page. The delivered data is corrected by the data lead, not here. */
  async function loadTransects() {
    const platformRows = `(source_file,eq,${FISH_PLATFORM_SOURCE})`
    const [rows, observations, corals] = await Promise.all([
      list('fish_transects', { where: '(created_by,notblank)' }),
      list('fish_observations', {
        where: platformRows,
        fields: 'observation_id,transect_id,species_id,family_id,count,life_stage,pass,note,source_row',
      }),
      list('fish_coral_occupancy', {
        where: platformRows,
        fields: 'occupancy_id,transect_id,occupancy,colonies,note,source_row',
      }),
    ])
    const byTransect = (list: Row[]) => {
      const map = new Map<number, Row[]>()
      for (const row of list) {
        const id = Number(row.transect_id)
        if (!map.has(id)) map.set(id, [])
        map.get(id)!.push(row)
      }
      return map
    }
    const observationsOf = byTransect(observations)
    const coralsOf = byTransect(corals)
    transects.value = rows
      .map((row) => read(row, observationsOf.get(Number(row.transect_id)) ?? [], coralsOf.get(Number(row.transect_id)) ?? []))
      .filter((transect) => !transect.isTest || canManageSpecies.value || transect.createdBy === user.value?.id)
      .sort((a, b) => b.id - a.id)
  }

  async function load() {
    // opened by its address or reloaded, the page is there before the base and the role in it are
    await until(() => base.value?.id).toBeTruthy({ timeout: 20000 })
    const id = baseId()
    await Promise.all([loadProjectTables(id), loadRoles(id)])
    if (!canEnter.value) throw new Error('You can look at the fish data, but entering it needs the editor role in this base.')
    // the store leaves out link tables, and fish_species_sites is one
    const { list: tables = [] } = (await $api.dbTable.list(id, { includeM2M: true })) as { list?: TableType[] }
    await Promise.all(
      (Object.keys(TABLES) as TableName[]).map(async (name) => {
        const table = tables.find((entry) => [entry.table_name, entry.title].some((title) => title?.toLowerCase() === name))
        const meta = table?.id ? await getMeta(id, table.id) : null
        const missing = TABLES[name].filter((column) => !meta?.columns?.some((entry) => entry.title === column))
        if (!meta?.id || missing.length) {
          throw new Error(
            `The fish entry page needs ${name}${missing.length ? ` with ${missing.join(', ')}` : ''}. ` +
              'Apply the database migrations and synchronize this base’s metadata.',
          )
        }
        tableIds[name] = meta.id
      }),
    )
    const [siteRows, samplerRows, methodRows, speciesSites] = await Promise.all([
      list('sites'),
      list('samplers'),
      list('fish_methods'),
      list('fish_species_sites', { fields: 'site_id' }),
    ])
    beltMethodId = Number(methodRows.find((row) => row.code === 'belt_transect')?.method_id)
    if (!beltMethodId) throw new Error('The belt transect method is missing. Run the fish import first.')
    // the species reference says which of the sites are fish survey sites
    const fishSites = new Set(speciesSites.map((row) => row.site_id))
    sites.value = siteRows
      .filter((row) => !fishFlag(row.is_test) && fishSites.has(row.site_id))
      .map((row) => ({ id: String(row.site_id), label: String(row.site_id).replace('-', ' '), depth: Number(row.depth_m) }))
      .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }))
    samplers.value = samplerRows
      .map((row) => ({
        id: Number(row.sampler_id),
        name: String(row.sampler_name),
        offered: fishFlag(row.is_active) && fishFlag(row.surveys_fish),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    await loadCatalog()
    await loadTransects()
  }

  // ---------- saving ----------
  let removals: StoredRow[] = []
  let savedHeader = ''
  const headerValues = (transect: FishEntryTransect) => ({
    // written before the rows, so a finished transect leaves the reports before any of its rows changes
    status: transect.finished ? 'COMPLETE' : 'WIP',
    sampler_id: transect.samplerId,
    transient_area_m2: transect.parts.T.area,
    cryptic_area_m2: transect.parts.C.area,
  })

  async function speciesIdOf(row: FishEntryRow): Promise<number | null> {
    if (row.fish?.kind === 'listed') return row.fish.speciesId
    if (row.fish?.kind !== 'proposed') return null
    const name = row.fish.name
    const find = () => catalog.value.speciesByName.get(fishNameKey(name))
    if (!find()) {
      let failure: unknown
      try {
        await create('fish_species', { species: name, entry_level: 'species', status: 'pending' })
      } catch (error) {
        // another diver may have typed the same name a moment ago: then it is on the list now
        failure = error
      }
      await loadCatalog()
      if (!find()) throw failure ?? new Error(`The name "${name}" could not be saved.`)
    }
    const entry = find()!
    if (entry.status === 'rejected') await update('fish_species', entry.id, { status: 'pending' })
    return entry.id
  }

  async function saveRow(transect: FishEntryTransect, part: FishPart, row: FishEntryRow) {
    const speciesId = await speciesIdOf(row)
    // taken together, with nothing awaited in between: what is written is what is marked as saved
    const area = transect.parts[part].area
    const signature = fishRowSignature(row, area)
    if (!signature) {
      if (row.stored) removals.push(row.stored)
      row.stored = null
      row.savedSignature = ''
      return
    }
    // the row was changed to another proposed name meanwhile: the next round saves it
    if (row.fish?.kind === 'proposed' && catalog.value.speciesByName.get(fishNameKey(row.fish.name))?.id !== speciesId) return
    const id = row.fish?.kind === 'listed' ? row.fish.speciesId : row.fish?.kind === 'proposed' ? speciesId : null
    const { table, values } = fishRowPayload(row, part, area, catalog.value, id)
    const store = STORE[table]

    if (row.stored?.table === table) {
      await update(store.table, row.stored.id, values)
    } else {
      const previous = row.stored
      const identity = { transect_id: transect.id, source_file: FISH_PLATFORM_SOURCE, source_row: row.order }
      let storedId: unknown
      try {
        storedId = (await create(store.table, { ...values, ...identity, qc_flag: false }))[store.pk]
      } catch (error) {
        // an earlier try may have reached the database although its answer was lost: go on with that row
        const [existing] = await list(store.table, {
          where: `(source_file,eq,${FISH_PLATFORM_SOURCE})~and(source_row,eq,${row.order})`,
        })
        if (!existing) throw error
        storedId = existing[store.pk]
        await update(store.table, String(storedId), values)
      }
      row.stored = { table, id: String(storedId) }
      if (previous) removals.push(previous)
    }
    row.savedSignature = signature
  }

  const queue = createSerialSaveQueue(async () => {
    const transect = current.value
    if (!transect) return
    try {
      const header = JSON.stringify(headerValues(transect))
      if (header !== savedHeader) {
        await update('fish_transects', transect.id, headerValues(transect))
        savedHeader = header
      }
      const unsaved = FISH_PARTS.flatMap((part) =>
        transect.parts[part].rows
          .filter((row) => fishRowSignature(row, transect.parts[part].area) !== row.savedSignature)
          .map((row) => ({ part, row })),
      )
      // a name may have been approved or rejected since the list was read
      if (unsaved.some(({ row }) => row.fish?.kind === 'proposed')) await loadCatalog()
      for (const { part, row } of unsaved) {
        // it may have been deleted while the rows before it were saved
        if (transect.parts[part].rows.includes(row)) await saveRow(transect, part, row)
      }
      while (removals.length) {
        await remove(STORE[removals[0].table].table, removals[0].id)
        removals.shift()
      }
      saveError.value = ''
    } catch (error: any) {
      saveError.value = await extractSdkResponseErrorMsg(error)
      throw error
    }
  })

  // a failed save is shown by saveError and stays pending
  const flush = () => queue.flush().finally(() => (isUnsaved.value = queue.hasPending()))
  const autosave = useDebounceFn(() => flush().catch(() => {}), 350)

  /** Something in the open transect was changed: it is in progress again and is saved in a moment */
  function changed() {
    if (!current.value) return
    current.value.finished = false
    queue.request()
    isUnsaved.value = true
    autosave()
  }

  // ---------- transects ----------
  async function open(id: number) {
    const byTransect = { where: `(transect_id,eq,${id})` }
    const [[row], observations, corals] = await Promise.all([
      list('fish_transects', byTransect),
      list('fish_observations', byTransect),
      list('fish_coral_occupancy', byTransect),
      loadCatalog(),
    ])
    if (!row) throw new Error('This transect does not exist any more.')
    const fresh = read(row, observations, corals)
    const index = transects.value.findIndex((transect) => transect.id === id)
    if (index >= 0) transects.value[index] = fresh
    else transects.value.unshift(fresh)
    removals = []
    savedHeader = JSON.stringify(headerValues(fresh))
    currentId.value = id
  }

  async function close() {
    await flush()
    currentId.value = null
  }

  const transectNumbers = (siteId: string) =>
    list('fish_transects', { where: `(site_id,eq,${siteId})`, fields: 'transect_id,transect_no,survey_date,method_id,is_test' })

  async function previewCode(values: Pick<NewFishTransect, 'date' | 'siteId' | 'isTest'>) {
    const year = values.date.slice(0, 4)
    const no = nextFishTransectNo(await transectNumbers(values.siteId), beltMethodId, year, values.isTest)
    return { no, code: fishTransectCode(values.siteId, year, no, values.isTest) }
  }

  /** The number is given here, once, in the order of entry. The unique code is the safety net between two divers (R2). */
  async function createTransect(values: NewFishTransect) {
    const site = sites.value.find((entry) => entry.id === values.siteId)
    if (!site) throw new Error('Pick the site first.')
    let createdId: number | null = null
    for (let attempt = 1; createdId === null; attempt++) {
      const { no, code } = await previewCode(values)
      try {
        const created = await create('fish_transects', {
          transect_code: code,
          transect_no: no,
          site_id: site.id,
          survey_date: values.date,
          depth_m: site.depth,
          method_id: beltMethodId,
          sampler_id: values.samplerId,
          buddy: values.buddy || null,
          notes: values.notes.trim() || null,
          is_test: values.isTest,
          status: 'WIP',
          created_by: user.value?.id,
          transient_area_m2: FISH_DEFAULT_AREA.T,
          cryptic_area_m2: FISH_DEFAULT_AREA.C,
        })
        createdId = Number(created.transect_id)
      } catch (error) {
        const isTaken = (await list('fish_transects', { where: `(transect_code,eq,${code})` })).length > 0
        if (!isTaken || attempt >= 5) throw error
      }
    }
    await open(createdId)
  }

  function addRow(part: FishPart): FishEntryRow {
    const transect = current.value!
    const order = nextFishRowOrder(transect, part, Date.now(), Math.random().toString(36).slice(2, 8))
    transect.parts[part].rows.push({
      key: ++lastKey,
      raw: '',
      fish: null,
      count: null,
      stage: 'A',
      note: '',
      order,
      stored: null,
      savedSignature: '',
      leftForNow: false,
    })
    // the reactive row, not the plain object that was pushed
    return transect.parts[part].rows[transect.parts[part].rows.length - 1]
  }

  function deleteRow(part: FishPart, row: FishEntryRow) {
    const rows = current.value!.parts[part].rows
    const index = rows.findIndex((entry) => entry.key === row.key)
    if (index < 0) return
    if (rows[index].stored) removals.push(rows[index].stored!)
    rows.splice(index, 1)
    changed()
  }

  async function finish() {
    const transect = current.value
    if (!transect) return
    await flush()
    await update('fish_transects', transect.id, { status: 'COMPLETE' })
    transect.finished = true
    savedHeader = JSON.stringify(headerValues(transect))
  }

  /** Practice only: a real transect is corrected, never deleted (R2, R8) */
  async function deletePractice(transect: FishEntryTransect) {
    if (!canDelete(transect)) throw new Error('Only a practice transect can be deleted, by the person who entered it.')
    for (const { table, pk } of Object.values(STORE)) {
      for (const row of await list(table, { where: `(transect_id,eq,${transect.id})`, fields: pk })) await remove(table, row[pk])
    }
    await remove('fish_transects', transect.id)
    transects.value = transects.value.filter((entry) => entry.id !== transect.id)
  }

  // ---------- species: the NMP representative only ----------
  async function familyIdOf(form: FishSpeciesForm) {
    const name = form.family.trim()
    if (!name) return null
    const find = () => catalog.value.familyByName.get(fishNameKey(name))
    if (!find()) {
      await create('fish_families', { family: name, hebrew_name: form.familyHebrew.trim() || null })
      await loadCatalog()
    }
    return find()?.id ?? null
  }

  function assertCanManage() {
    if (!canManageSpecies.value) throw new Error('The species list is changed by the NMP representative only.')
  }

  async function approveSpecies(name: string, form: FishSpeciesForm) {
    assertCanManage()
    const entry = catalog.value.speciesByName.get(fishNameKey(name))
    if (!entry) throw new Error(`"${name}" is not waiting any more.`)
    const familyId = await familyIdOf(form)
    // the rows first: until the last step the name still waits, so a failure in between is mended by approving again
    await updateObservationsOfSpecies(entry.id, { family_id: familyId, id_level: fishIdLevel(form.level) })
    await update('fish_species', entry.id, { ...fishSpeciesPayload(form, familyId), entry_level: form.level, status: 'active' })
    await loadCatalog()
  }

  /** The count stays, the typed name goes to the note, and the row needs a fish again. The rejection is not remembered (R3). */
  async function rejectSpecies(name: string) {
    assertCanManage()
    const entry = catalog.value.speciesByName.get(fishNameKey(name))
    if (!entry) throw new Error(`"${name}" is not waiting any more.`)
    while (true) {
      const rows = await list('fish_observations', {
        where: `(species_id,eq,${entry.id})`,
        fields: 'observation_id,transect_id,note',
      })
      if (!rows.length) break
      for (const id of new Set(rows.map((row) => Number(row.transect_id)))) await update('fish_transects', id, { status: 'WIP' })
      for (const row of rows) {
        await update('fish_observations', row.observation_id, {
          species_id: null,
          family_id: null,
          id_level: 'other',
          is_complete: false,
          note: [row.note, `rejected name: ${entry.species}`].filter(Boolean).join('; '),
        })
      }
    }
    await remove('fish_species', entry.id)
    await loadCatalog()
    await loadTransects()
    if (current.value) savedHeader = JSON.stringify(headerValues(current.value))
  }

  async function editSpecies(id: number, form: FishSpeciesForm) {
    assertCanManage()
    const familyId = await familyIdOf(form)
    const isFamilyChanged = catalog.value.speciesById.get(id)?.familyId !== familyId
    await update('fish_species', id, fishSpeciesPayload(form, familyId))
    // the other traits live on the species alone; the family is on the rows too
    if (isFamilyChanged) await updateObservationsOfSpecies(id, { family_id: familyId })
    await loadCatalog()
  }

  return {
    catalog,
    sites,
    samplers,
    transects,
    current,
    saveError,
    canEnter,
    canManageSpecies,
    canDelete,
    load,
    loadTransects,
    open,
    close,
    changed,
    flush,
    isUnsaved,
    previewCode,
    createTransect,
    addRow,
    deleteRow,
    finish,
    deletePractice,
    approveSpecies,
    rejectSpecies,
    editSpecies,
  }
}
