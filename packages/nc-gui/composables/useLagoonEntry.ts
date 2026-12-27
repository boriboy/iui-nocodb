import { useCoralNames } from '~/composables/useCoralNames'
import { createSerialSaveQueue } from '~/utils/serialSaveQueue'
import { coralColumns, emptyCoralValues, readCoralValues } from '~/utils/coralNames'
import {
  LAGOON_SITE,
  followQuadrats,
  isEmptyObservation,
  lagoonSignature,
  quadratCode,
  quadratHasData,
  quadratKey,
  quadratNumber,
  quadratProblems,
  readLagoonSurvey,
} from '~/utils/lagoonEntry'
import type { LagoonObservation, LagoonQuadrat, LagoonSurvey } from '~/utils/lagoonEntry'

type Row = Record<string, any>

/** Reads and writes everything the lagoon entry page works on. The quadrat window changes `quadrat` and calls `changed()`. */
export function useLagoonEntry() {
  const names = useCoralNames('lagoon', 'lagoon entry')
  const { list, create, update, remove, saveOrdered, catalog } = names
  const { user } = useGlobal()

  const surveys = ref<LagoonSurvey[]>([])
  /** How many quadrats each survey has, and who recorded them */
  const quadratsOf = ref<Record<number, { count: number; samplerIds: number[] }>>({})
  const surveyId = ref<number | null>(null)
  const survey = computed(() => surveys.value.find((entry) => entry.id === surveyId.value) ?? null)
  /** The entered quadrats of the open survey, by "x,y" */
  const quadrats = ref<Record<string, LagoonQuadrat>>({})
  /** The quadrat in the window */
  const quadrat = ref<LagoonQuadrat | null>(null)
  const isUnsaved = ref(false)
  const saveError = ref('')
  let lastKey = 0

  const isOwn = (entry: LagoonSurvey) => names.canDecide.value || entry.createdBy === user.value?.id
  /** Practice, or a survey that was started by mistake and holds nothing */
  const canDelete = (entry: LagoonSurvey) => isOwn(entry) && (entry.isTest || !quadratsOf.value[entry.id]?.count)

  // ---------- loading ----------
  function read(row: Row, observations: Row[]): LagoonQuadrat {
    const rows = observations
      .sort((a, b) => Number(a.obs_seq) - Number(b.obs_seq))
      .map(
        (entry): LagoonObservation => ({
          ...readCoralValues(entry, catalog.value, entry.notes),
          key: ++lastKey,
          count: entry.count == null ? null : Number(entry.count),
          isCountTouched: true,
          stored: String(entry.observation_id),
          savedSignature: '',
          said: [],
          saidAt: 0,
        }),
      )
    rows.forEach((entry, index) => (entry.savedSignature = lagoonSignature(entry, index)))
    const share = (value: unknown) => (value == null ? null : Number(value))
    return {
      id: Number(row.quadrat_id),
      x: Number(row.x_alongshore_m),
      y: Number(row.y_seaward_m),
      date: String(row.survey_date).slice(0, 10),
      samplerId: row.sampler_id == null ? null : Number(row.sampler_id),
      substrate: { br: share(row.br_pct), rock: share(row.rock_pct), grv: share(row.grv_pct), sand: share(row.sand_pct) },
      notes: row.notes ?? '',
      observations: rows,
    }
  }

  async function readQuadrats(where: string) {
    const rows = await list('lagoon_quadrats', { where })
    const ids = rows.map((row) => Number(row.quadrat_id))
    const observations = ids.length ? await list('lagoon_observations', { where: `(quadrat_id,in,${ids.join(',')})` }) : []
    return rows.map((row) =>
      read(
        row,
        observations.filter((entry) => Number(entry.quadrat_id) === Number(row.quadrat_id)),
      ),
    )
  }

  /** The surveys typed on the platform. The delivered years are checked data. */
  async function loadSurveys() {
    const rows = await list('coral_transects', { where: '(survey_method,eq,QUADRAT)~and(created_by,notblank)' })
    surveys.value = rows
      .map(readLagoonSurvey)
      .filter((entry) => !entry.isTest || isOwn(entry))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
    const found = surveys.value.length
      ? await list('lagoon_quadrats', {
          where: `(survey_id,in,${surveys.value.map((entry) => entry.id).join(',')})`,
          fields: 'quadrat_id,survey_id,sampler_id',
        })
      : []
    quadratsOf.value = Object.fromEntries(
      surveys.value.map(({ id }) => {
        const own = found.filter((row) => Number(row.survey_id) === id)
        return [
          id,
          { count: own.length, samplerIds: [...new Set(own.flatMap((row) => (row.sampler_id ? [Number(row.sampler_id)] : [])))] },
        ]
      }),
    )
  }

  async function load() {
    await names.load()
    await loadSurveys()
  }

  // ---------- surveys ----------
  /** A survey is a year: a census dived over two days is one survey (L3) */
  async function assertYearIsFree(date: string, ownId?: number) {
    const year = date.slice(0, 4)
    const rows = await list('coral_transects', {
      where: '(survey_method,eq,QUADRAT)',
      fields: 'transect_id,survey_date,is_test,created_by',
    })
    const taken = rows.find(
      (row) => Number(row.is_test) !== 1 && String(row.survey_date).slice(0, 4) === year && Number(row.transect_id) !== ownId,
    )
    if (!taken) return
    throw new Error(
      taken.created_by
        ? `The lagoon survey of ${year} is in the list already: a survey is a year. Open it, and set the date of the quadrats that were dived on another day in their window.`
        : `The lagoon survey of ${year} is delivered data already.`,
    )
  }

  async function createSurvey(values: { date: string; notes: string; isTest: boolean }) {
    if (!values.isTest) await assertYearIsFree(values.date)
    const created = await create('coral_transects', {
      survey_method: 'QUADRAT',
      survey_date: values.date,
      site_id: LAGOON_SITE.id,
      depth_m: LAGOON_SITE.depth,
      // one numbered survey per year: the unique index stops two people who start it at the same moment
      transect_number: values.isTest ? null : 1,
      notes: values.notes.trim() || null,
      status: 'WIP',
      created_by: user.value?.id,
      is_test: values.isTest,
      samplers_by_x: JSON.stringify({}),
    })
    await loadSurveys()
    await openSurvey(Number(created.transect_id))
  }

  /** `isRefresh`: only what is on the screen is read again, and not when the diver has gone back to the list meanwhile */
  async function openSurvey(id: number, isRefresh = false) {
    const [[row], found] = await Promise.all([
      list('coral_transects', { where: `(transect_id,eq,${id})` }),
      names.loadCatalog().then(() => readQuadrats(`(survey_id,eq,${id})`)),
    ])
    if (!row) throw new Error('This survey does not exist any more.')
    if (isRefresh && surveyId.value !== id) return
    const index = surveys.value.findIndex((entry) => entry.id === id)
    if (index >= 0) surveys.value[index] = readLagoonSurvey(row)
    quadrats.value = Object.fromEntries(found.map((entry) => [quadratKey(entry.x, entry.y), entry]))
    surveyId.value = id
    await settleStatus()
  }

  async function closeSurvey() {
    // the list comes with its new counts
    await loadSurveys()
    surveyId.value = null
    quadrats.value = {}
  }

  /** The status follows the count of quadrats, unless a person set it */
  async function settleStatus() {
    const entry = survey.value
    if (!entry) return
    const count = Object.keys(quadrats.value).length
    const isDone = followQuadrats(entry, count)
    if (isDone === entry.isDone) return
    await update('coral_transects', entry.id, { status: isDone ? 'COMPLETE' : 'WIP' })
    entry.isDone = isDone
  }

  async function setStatus(entry: LagoonSurvey, isDone: boolean) {
    await update('coral_transects', entry.id, { status: isDone ? 'COMPLETE' : 'WIP', status_by_hand: true })
    Object.assign(entry, { isDone, isStatusByHand: true })
  }

  async function setNotes(entry: LagoonSurvey, notes: string) {
    await update('coral_transects', entry.id, { notes: notes.trim() || null })
    entry.notes = notes
  }

  /** The quadrats that had the date of the survey go with it; one that was dived on another day keeps its own */
  async function setDate(entry: LagoonSurvey, date: string) {
    if (!entry.isTest && date.slice(0, 4) !== entry.date.slice(0, 4)) await assertYearIsFree(date, entry.id)
    await update('coral_transects', entry.id, { survey_date: date })
    const rows = await list('lagoon_quadrats', {
      where: `(survey_id,eq,${entry.id})`,
      fields: 'quadrat_id,survey_date,x_alongshore_m,y_seaward_m',
    })
    for (const row of rows.filter((found) => String(found.survey_date).slice(0, 10) === entry.date)) {
      await update('lagoon_quadrats', row.quadrat_id, {
        survey_date: date,
        quadrat_code: quadratCode(date, Number(row.x_alongshore_m), Number(row.y_seaward_m), entry.isTest),
      })
    }
    entry.date = date
  }

  /** The default of every quadrat still to be entered on that line. What was entered keeps its own sampler. */
  async function setLineSampler(x: number, samplerId: number | null) {
    const entry = survey.value
    if (!entry) return
    // somebody else may have set another line meanwhile
    const [row] = await list('coral_transects', { where: `(transect_id,eq,${entry.id})`, fields: 'transect_id,samplers_by_x' })
    const { [x]: _own, ...others } = readLagoonSurvey(row ?? {}).samplersByX
    const next = samplerId === null ? others : { ...others, [x]: samplerId }
    await update('coral_transects', entry.id, { samplers_by_x: JSON.stringify(next) })
    entry.samplersByX = next
  }

  async function setQuadratSampler(entry: LagoonQuadrat, samplerId: number | null) {
    await update('lagoon_quadrats', entry.id!, { sampler_id: samplerId })
    entry.samplerId = samplerId
  }

  async function deleteSurvey(entry: LagoonSurvey) {
    if (!canDelete(entry)) throw new Error('Only practice, or a survey with no quadrats, can be deleted.')
    for (const found of await readQuadrats(`(survey_id,eq,${entry.id})`)) await deleteStored(found)
    await remove('coral_transects', entry.id)
    await loadSurveys()
  }

  // ---------- the quadrat in the window ----------
  let removals: string[] = []
  let savedQuadrat = ''
  const quadratValues = (entry: LagoonQuadrat, of: LagoonSurvey) => ({
    survey_date: entry.date,
    quadrat_code: quadratCode(entry.date, entry.x, entry.y, of.isTest),
    sampler_id: entry.samplerId,
    br_pct: entry.substrate.br,
    rock_pct: entry.substrate.rock,
    grv_pct: entry.substrate.grv,
    sand_pct: entry.substrate.sand,
    notes: entry.notes.trim() || null,
    is_complete: !quadratProblems(entry, catalog.value).length,
  })

  const queue = createSerialSaveQueue(async () => {
    const entry = quadrat.value
    const of = survey.value
    // opened and left as it was: nothing is stored
    if (!entry || !of || (entry.id === null && !quadratHasData(entry))) return
    try {
      const values = quadratValues(entry, of)
      const gone = removals
      removals = []
      const kept = entry.observations.filter((row) => !isEmptyObservation(row))
      const changes = kept.flatMap((item, index) => {
        const signature = lagoonSignature(item, index)
        if (signature === item.savedSignature) return []
        const row = { ...coralColumns(item, catalog.value), count: item.count, notes: item.remark.trim() || null }
        return [{ item, number: index + 1, signature, values: row }]
      })
      if (entry.id === null) {
        const place = {
          survey_id: of.id,
          site_id: LAGOON_SITE.id,
          depth_m: LAGOON_SITE.depth,
          x_alongshore_m: entry.x,
          y_seaward_m: entry.y,
          quadrat_no: quadratNumber(entry.x, entry.y),
        }
        try {
          entry.id = Number((await create('lagoon_quadrats', { ...place, ...values })).quadrat_id)
        } catch (error) {
          const [taken] = await list('lagoon_quadrats', {
            where: `(survey_id,eq,${of.id})~and(x_alongshore_m,eq,${entry.x})~and(y_seaward_m,eq,${entry.y})`,
          })
          if (!taken) throw error
          throw new Error(
            `Quadrat X=${entry.x}, Y=${entry.y} was entered by somebody else meanwhile. ` +
              'Close this window without saving and open the quadrat again.',
          )
        }
      } else if (JSON.stringify(values) !== savedQuadrat) {
        await update('lagoon_quadrats', entry.id, values)
      }
      savedQuadrat = JSON.stringify(values)
      try {
        while (gone.length) {
          await remove('lagoon_observations', gone[0])
          gone.shift()
        }
      } finally {
        removals.unshift(...gone)
      }
      await saveOrdered('lagoon_observations', 'observation_id', 'obs_seq', { column: 'quadrat_id', id: entry.id }, changes)
      for (const { item } of changes) {
        // deleted while it was being created
        if (!entry.observations.includes(item) && item.stored && !removals.includes(item.stored)) removals.push(item.stored)
      }
      saveError.value = ''
    } catch (error: any) {
      saveError.value = error?.response ? await extractSdkResponseErrorMsg(error) : error.message
      throw error
    }
  })
  const flush = () => queue.flush().finally(() => (isUnsaved.value = queue.hasPending()))
  const autosave = useDebounceFn(() => flush().catch(() => {}), 350)
  function changed() {
    if (!quadrat.value) return
    queue.request()
    isUnsaved.value = true
    autosave()
  }

  /** The day of the quadrat entered last: on the second day of a census the date is set once */
  const lastDate = () => {
    const last = Object.values(quadrats.value).sort((a, b) => (b.id ?? 0) - (a.id ?? 0))[0]
    return last?.date ?? survey.value!.date
  }

  async function openQuadrat(x: number, y: number) {
    const of = survey.value
    if (!of) return
    // read again: somebody else may work on the same survey
    const [stored] = await readQuadrats(`(survey_id,eq,${of.id})~and(x_alongshore_m,eq,${x})~and(y_seaward_m,eq,${y})`)
    removals = []
    saveError.value = ''
    savedQuadrat = stored ? JSON.stringify(quadratValues(stored, of)) : ''
    quadrat.value = stored ?? {
      id: null,
      x,
      y,
      date: lastDate(),
      samplerId: of.samplersByX[x] ?? null,
      substrate: { br: null, rock: null, grv: null, sand: null },
      notes: '',
      observations: [],
    }
  }

  /** `isDropped`: close without saving, when the quadrat cannot be saved */
  async function closeQuadrat(isDropped = false) {
    const entry = quadrat.value
    if (!entry) return
    if (isDropped) queue.drop()
    else await flush()
    isUnsaved.value = false
    const key = quadratKey(entry.x, entry.y)
    if (!isDropped && entry.id !== null && quadratHasData(entry)) {
      // the cell shows it at once; what others entered meanwhile comes with the reload below
      quadrats.value[key] = { ...entry, observations: entry.observations.filter((row) => !isEmptyObservation(row)) }
    } else if (!isDropped && entry.id !== null) {
      await deleteStored(entry)
      delete quadrats.value[key]
    }
    quadrat.value = null
    saveError.value = ''
    if (surveyId.value !== null) await openSurvey(surveyId.value, true)
  }

  function addObservation(): LagoonObservation {
    const rows = quadrat.value!.observations
    rows.push({
      ...emptyCoralValues(),
      key: ++lastKey,
      count: 1,
      isCountTouched: false,
      stored: null,
      savedSignature: '',
      said: [],
      saidAt: 0,
    })
    return rows[rows.length - 1]
  }

  function deleteObservation(row: LagoonObservation) {
    const rows = quadrat.value!.observations
    const index = rows.findIndex((entry) => entry.key === row.key)
    if (index < 0) return
    const [gone] = rows.splice(index, 1)
    if (gone.stored) removals.push(gone.stored)
    changed()
  }

  async function deleteStored(entry: LagoonQuadrat) {
    if (entry.id === null) return
    for (const row of await list('lagoon_observations', { where: `(quadrat_id,eq,${entry.id})`, fields: 'observation_id' })) {
      await remove('lagoon_observations', row.observation_id)
    }
    await remove('lagoon_quadrats', entry.id)
  }

  /** The quadrat goes with everything it holds; its cell is empty again and the status of the survey follows (L2) */
  async function deleteQuadrat(entry: LagoonQuadrat) {
    if (quadrat.value) {
      // a save that is on its way ends first, so it cannot bring the quadrat back
      await flush().catch(() => {})
      queue.drop()
      isUnsaved.value = false
    }
    await deleteStored(quadrat.value ?? entry)
    quadrat.value = null
    saveError.value = ''
    await openSurvey(surveyId.value!, true)
  }

  /** After a decision on a name: the observations of the open survey may have changed */
  const reload = () => (surveyId.value === null ? names.loadCatalog() : openSurvey(surveyId.value, true))

  return {
    names,
    surveys,
    quadratsOf,
    survey,
    quadrats,
    quadrat,
    isUnsaved,
    saveError,
    canDelete,
    load,
    reload,
    createSurvey,
    openSurvey,
    closeSurvey,
    setStatus,
    setNotes,
    setDate,
    setLineSampler,
    setQuadratSampler,
    deleteSurvey,
    openQuadrat,
    closeQuadrat,
    changed,
    flush,
    addObservation,
    deleteObservation,
    deleteQuadrat,
  }
}
export type LagoonEntry = ReturnType<typeof useLagoonEntry>
