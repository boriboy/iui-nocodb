import { useCoralNames } from '~/composables/useCoralNames'
import { createSerialSaveQueue } from '~/utils/serialSaveQueue'
import {
  coralProblems,
  coralRowSignature,
  groupNumbers,
  lengthReached,
  nextCoralNumber,
  readCoralTransect,
  removeRow,
  toCm,
} from '~/utils/coralEntry'
import type { CoralRow, CoralTransect } from '~/utils/coralEntry'
import { coralColumns, emptyCoralValues, readCoralValues } from '~/utils/coralNames'

type Row = Record<string, any>

export interface NewCoralTransect {
  date: string
  siteId: string
  samplerId: number | null
  notes: string
  isTest: boolean
}
export interface CoralSite {
  id: string
  location: string
  depth: number
  isTest: boolean
}

/** Reads and writes everything the coral entry page works on. The page changes `current` and calls `changed()`. */
export function useCoralEntry() {
  const names = useCoralNames('coral', 'coral entry')
  const { list, create, update, remove, removeByKeys, saveOrdered, catalog } = names
  const { user } = useGlobal()

  const sites = ref<CoralSite[]>([])
  const transects = ref<CoralTransect[]>([])
  const currentId = ref<number | null>(null)
  const current = computed(() => transects.value.find((transect) => transect.id === currentId.value) ?? null)
  /** The open transect holds something that is not in the database yet */
  const isUnsaved = ref(false)
  const saveError = ref('')
  let lastKey = 0

  /** A diver takes back what she is still entering, and practice. A finished transect is a correction of the data (C3). */
  const canDelete = (transect: CoralTransect) =>
    names.canDecide.value || (transect.createdBy === user.value?.id && (transect.isTest || !transect.finished))

  // ---------- loading ----------
  function read(row: Row, observations: Row[]): CoralTransect {
    const rows = observations
      .sort((a, b) => Number(a.station_number) - Number(b.station_number))
      .map(
        (entry): CoralRow => ({
          ...readCoralValues(entry, catalog.value, entry.remark),
          key: ++lastKey,
          from: toCm(Number(entry.distance_from_m)),
          to: entry.distance_to_m == null ? null : toCm(Number(entry.distance_to_m)),
          group: entry.colony_group_id == null ? null : Number(entry.colony_group_id),
          stored: String(entry.observation_id),
          savedSignature: '',
          said: [],
          saidAt: 0,
        }),
      )
    rows.forEach((entry, index) => (entry.savedSignature = coralRowSignature(entry, index)))
    return { ...readCoralTransect(row), rows }
  }

  /** The transects typed on the platform. The delivered data is corrected by the data lead, not here. */
  async function loadTransects() {
    const rows = await list('coral_transects', { where: '(survey_method,eq,LINE_TRANSECT)~and(created_by,notblank)' })
    const ids = rows.map((row) => Number(row.transect_id))
    const observations: Row[] = []
    for (let at = 0; at < ids.length; at += 100) {
      observations.push(
        ...(await list('coral_transect_observations', { where: `(transect_id,in,${ids.slice(at, at + 100).join(',')})` })),
      )
    }
    const of = new Map<number, Row[]>(ids.map((id) => [id, []]))
    for (const row of observations) of.get(Number(row.transect_id))?.push(row)
    transects.value = rows
      .map((row) => read(row, of.get(Number(row.transect_id)) ?? []))
      .filter((transect) => !transect.isTest || names.canDecide.value || transect.createdBy === user.value?.id)
      .sort((a, b) => b.id - a.id)
  }

  async function load() {
    await names.load()
    sites.value = (await list('sites'))
      .filter((row) => row.site_id !== 'NR-LAGOON-2')
      .map((row) => ({
        id: String(row.site_id),
        location: String(row.location).toUpperCase(),
        depth: Number(row.depth_m),
        isTest: Number(row.is_test) === 1 || row.is_test === true,
      }))
      .sort((a, b) => Number(a.isTest) - Number(b.isTest) || a.id.localeCompare(b.id, undefined, { numeric: true }))
    await loadTransects()
  }

  // ---------- saving ----------
  let removals: string[] = []
  let storedGroups = new Set<number>()
  let savedHeader = ''
  const headerValues = (transect: CoralTransect) => ({
    // written before the rows, so a finished transect is in progress again before any of its rows changes
    status: transect.finished ? 'COMPLETE' : 'WIP',
    survey_date: transect.date,
    sampler_id: transect.samplerId,
    notes: transect.notes.trim() || null,
    total_length_m: lengthReached(transect.rows),
  })

  const queue = createSerialSaveQueue(async () => {
    const transect = current.value
    if (!transect) return
    try {
      // one picture of the transect, taken at once: what is typed while it is written is saved in the next round
      const header = headerValues(transect)
      const isHeaderNew = JSON.stringify(header) !== savedHeader
      const gone = removals
      removals = []
      const groups = groupNumbers(transect.rows)
      const changes = transect.rows.flatMap((item, index) => {
        const signature = coralRowSignature(item, index)
        if (signature === item.savedSignature) return []
        const values = {
          ...coralColumns(item, catalog.value),
          distance_from_m: item.from,
          distance_to_m: item.to,
          length_cm: item.to === null ? null : Math.round((item.to - item.from) * 100),
          colony_group_id: item.group,
          remark: item.remark.trim() || null,
        }
        return [{ item, number: index + 1, signature, values }]
      })
      try {
        if (isHeaderNew || changes.length || gone.length) {
          await update('coral_transects', transect.id, { ...header, last_saved_at: new Date().toISOString() })
          savedHeader = JSON.stringify(header)
        }
        while (gone.length) {
          await remove('coral_transect_observations', gone[0])
          gone.shift()
        }
      } finally {
        // what could not be deleted is tried again
        removals.unshift(...gone)
      }
      // A colony is there before its rows point to it. One that is left stays, unused, for the next join: NocoDB cannot
      // delete it as long as the transect has rows.
      for (const group of groups.filter((entry) => !storedGroups.has(entry))) {
        await create('coral_colony_groups', { transect_id: transect.id, legacy_group_id: group })
        storedGroups.add(group)
      }
      await saveOrdered(
        'coral_transect_observations',
        'observation_id',
        'station_number',
        { column: 'transect_id', id: transect.id },
        changes,
      )
      for (const { item } of changes) {
        // deleted while it was being created
        if (!transect.rows.includes(item) && item.stored && !removals.includes(item.stored)) removals.push(item.stored)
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
    const [[row], observations, groups] = await Promise.all([
      list('coral_transects', { where: `(transect_id,eq,${id})` }),
      list('coral_transect_observations', { where: `(transect_id,eq,${id})` }),
      list('coral_colony_groups', { where: `(transect_id,eq,${id})`, fields: 'transect_id,legacy_group_id' }),
      names.loadCatalog(),
    ])
    if (!row) throw new Error('This transect does not exist any more.')
    const fresh = read(row, observations)
    const index = transects.value.findIndex((transect) => transect.id === id)
    if (index >= 0) transects.value[index] = fresh
    else transects.value.unshift(fresh)
    removals = []
    storedGroups = new Set(groups.map((group) => Number(group.legacy_group_id)))
    savedHeader = JSON.stringify(headerValues(fresh))
    saveError.value = ''
    currentId.value = id
  }

  async function close() {
    await flush()
    currentId.value = null
  }

  /** The number is given here, once, in the order of entry. The unique index is the safety net between two divers (C2). */
  async function withNextNumber<T>(site: CoralSite, date: string, isTest: boolean, write: (number: number) => Promise<T>) {
    const numbers = () =>
      list('coral_transects', {
        where: `(survey_method,eq,LINE_TRANSECT)~and(site_id,eq,${site.id})`,
        fields: 'transect_id,transect_number,survey_date',
      })
    const next = async () => nextCoralNumber(await numbers(), date.slice(0, 4), isTest && !site.isTest)
    for (let attempt = 1; ; attempt++) {
      const number = await next()
      try {
        return await write(number)
      } catch (error) {
        const isTaken = (await next()) !== number
        if (!isTaken || attempt >= 5) throw error
      }
    }
  }

  function siteOf(id: string) {
    const site = sites.value.find((entry) => entry.id === id)
    if (!site) throw new Error('Pick the site first.')
    return site
  }

  async function createTransect(values: NewCoralTransect) {
    const site = siteOf(values.siteId)
    const isTest = values.isTest || site.isTest
    const created = await withNextNumber(site, values.date, isTest, (number) =>
      create('coral_transects', {
        survey_method: 'LINE_TRANSECT',
        survey_date: values.date,
        site_id: site.id,
        depth_m: site.depth,
        transect_number: number,
        sampler_id: values.samplerId,
        notes: values.notes.trim() || null,
        total_length_m: 0,
        status: 'WIP',
        created_by: user.value?.id,
        is_test: isTest,
        last_saved_at: new Date().toISOString(),
      }),
    )
    await open(Number(created.transect_id))
  }

  /** Another site or another year is another count: the transect takes the next number there */
  async function moveTransect(siteId: string, date: string) {
    const transect = current.value
    if (!transect) return
    const site = siteOf(siteId)
    // ticked as practice it stays practice everywhere; only the site TEST gives it up when the transect leaves
    const isTest = site.isTest || (transect.isTest && !siteOf(transect.siteId).isTest)
    await flush()
    const place = { survey_date: date, site_id: site.id, depth_m: site.depth, is_test: isTest, status: 'WIP' }
    await withNextNumber(site, date, isTest, (number) =>
      update('coral_transects', transect.id, { ...place, transect_number: number }),
    )
    await open(transect.id)
  }

  function addRow(from: number): CoralRow {
    const { rows } = current.value!
    rows.push({
      ...emptyCoralValues(),
      key: ++lastKey,
      from,
      to: null,
      group: null,
      stored: null,
      savedSignature: '',
      said: [],
      saidAt: 0,
    })
    changed()
    // the reactive row, not the plain object that was pushed
    return rows[rows.length - 1]
  }

  function deleteRow(row: CoralRow) {
    const { rows } = current.value!
    const index = rows.findIndex((entry) => entry.key === row.key)
    if (index < 0) return
    const { stored } = removeRow(rows, index)
    if (stored) removals.push(stored)
    changed()
  }

  async function finish() {
    const transect = current.value
    if (!transect) return
    await flush()
    await update('coral_transects', transect.id, { status: 'COMPLETE', submitted_at: new Date().toISOString() })
    transect.finished = true
    savedHeader = JSON.stringify(headerValues(transect))
  }

  async function deleteTransect(transect: CoralTransect) {
    if (!canDelete(transect)) throw new Error('A finished transect is deleted by the NMP representative only.')
    const where = `(transect_id,eq,${transect.id})`
    for (const row of await list('coral_transect_observations', { where, fields: 'observation_id' })) {
      await remove('coral_transect_observations', row.observation_id)
    }
    const groups = await list('coral_colony_groups', { where, fields: 'transect_id,legacy_group_id' })
    if (groups.length) {
      await removeByKeys(
        'coral_colony_groups',
        groups.map(({ transect_id, legacy_group_id }) => ({ transect_id, legacy_group_id })),
      )
    }
    await remove('coral_transects', transect.id)
    transects.value = transects.value.filter((entry) => entry.id !== transect.id)
  }

  /** After a decision on a name: the rows of every transect here may have changed */
  async function reload() {
    const id = currentId.value
    await loadTransects()
    if (id !== null) await open(id)
  }

  const problems = computed(() => (current.value ? coralProblems(current.value, catalog.value) : []))

  return {
    names,
    sites,
    transects,
    current,
    problems,
    saveError,
    isUnsaved,
    canDelete,
    load,
    loadTransects,
    reload,
    open,
    close,
    changed,
    flush,
    createTransect,
    moveTransect,
    addRow,
    deleteRow,
    finish,
    deleteTransect,
  }
}
