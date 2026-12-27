import { useEntryTables } from '~/composables/useEntryTables'
import {
  addToRemark,
  buildCoralCatalog,
  cleanName,
  coralColumns,
  currentSpecies,
  findName,
  findSpecies,
  nameKey,
  readCoralValues,
  setName,
  usualForm,
} from '~/utils/coralNames'
import type { CoralCatalog, CoralLookup, CoralName, CoralSpecies, CoralSurvey, CoralValues } from '~/utils/coralNames'

type Row = Record<string, any>

// One set of tables for the coral transects and the lagoon: they share the lists, and a decision on a name reaches both
const TABLES = {
  sites: [],
  samplers: ['is_active', 'surveys_coral', 'surveys_lagoon'],
  observation_categories: [],
  observation_types: ['status', 'proposed_by', 'proposed_at'],
  observation_type_forms: [],
  observation_type_species: [],
  coral_forms: [],
  colors: [],
  algae_types: [],
  conditions: [],
  coral_transects: ['created_by', 'is_test', 'samplers_by_x', 'status_by_hand'],
  coral_transect_observations: [],
  coral_colony_groups: [],
  lagoon_quadrats: ['is_complete', 'quadrat_code'],
  lagoon_observations: [],
} as const

const OBSERVATIONS = [
  { table: 'coral_transect_observations', key: 'observation_id', parent: 'transect_id', remark: 'remark', survey: 'coral' },
  { table: 'lagoon_observations', key: 'observation_id', parent: 'quadrat_id', remark: 'notes', survey: 'lagoon' },
] as const
type Observations = (typeof OBSERVATIONS)[number]

const LOOKUP_TABLES: Record<Exclude<CoralLookup, 'form'>, { table: 'colors' | 'algae_types' | 'conditions'; column: string }> = {
  color: { table: 'colors', column: 'color_name' },
  algaeType: { table: 'algae_types', column: 'algae_type_name' },
  condition: { table: 'conditions', column: 'condition_name' },
}

export type CoralProposal = { rows: { coral: number; lagoon: number } } & (
  | { kind: 'name'; name: CoralName }
  | { kind: 'species'; species: CoralSpecies; genus: string }
)

/** The lists behind both coral entry pages, and the names that wait for the NMP representative (C1, L1) */
export function useCoralNames(survey: CoralSurvey, page: string) {
  const tables = useEntryTables(TABLES, page, survey === 'coral' ? 'coral_transect_observations' : 'lagoon_observations')
  const { list, create, update, remove } = tables
  const { user } = useGlobal()
  const { isUIAllowed } = useRoles()

  const catalog = shallowRef<CoralCatalog>(
    buildCoralCatalog({
      types: [],
      species: [],
      categories: [],
      typeForms: [],
      forms: [],
      colors: [],
      algaeTypes: [],
      conditions: [],
    }),
  )
  const samplers = ref<{ id: number; name: string; offered: boolean }[]>([])
  const samplerName = (id: number | null) => samplers.value.find((sampler) => sampler.id === id)?.name ?? ''

  /** Held by the NMP representative: approve, merge and reject the names that wait */
  const canDecide = computed(() => isUIAllowed('coralNamesManage'))
  const waitingCount = computed(
    () =>
      catalog.value.names.filter((name) => name.isPending).length +
      catalog.value.species.filter((species) => species.isPending).length,
  )

  async function loadCatalog() {
    const [types, species, categories, typeForms, forms, colors, algaeTypes, conditions] = await Promise.all([
      list('observation_types'),
      list('observation_type_species'),
      list('observation_categories'),
      list('observation_type_forms'),
      list('coral_forms'),
      list('colors'),
      list('algae_types'),
      list('conditions'),
    ])
    catalog.value = buildCoralCatalog({ types, species, categories, typeForms, forms, colors, algaeTypes, conditions })
  }

  async function load() {
    await tables.connect()
    const [rows] = await Promise.all([list('samplers'), loadCatalog()])
    const isTicked = (value: unknown) => value === true || Number(value) === 1
    samplers.value = rows
      .map((row) => ({
        id: Number(row.sampler_id),
        name: String(row.sampler_name),
        offered: isTicked(row.is_active) && isTicked(row[`surveys_${survey}`]),
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  // ---------- what a diver adds ----------
  /** Creates what is not there; when somebody else did so a moment ago, that one is taken */
  async function findOrCreate<T>(find: () => T | null | undefined, make: () => Promise<unknown>) {
    if (!find()) await loadCatalog()
    let failure: unknown
    if (!find()) {
      await make().catch((error) => (failure = error))
      await loadCatalog()
    }
    const found = find()
    if (!found) throw failure ?? new Error('This could not be saved.')
    return found
  }

  const proposed = () => ({ status: 'pending', proposed_by: user.value?.id, proposed_at: new Date().toISOString() })

  /** Keeps a name that is not on the list as waiting, under the category the diver chose */
  function proposeName(typed: string, category: string) {
    const name = cleanName(typed)
    if (name.length > 80) throw new Error('A name has at most 80 characters. Put the rest in the remark.')
    return findOrCreate(
      () => findName(name, catalog.value, survey),
      () =>
        create('observation_types', {
          category_id: catalog.value.categoryIds.get(category),
          observation_name: name,
          has_size: ['Stony corals', 'Soft corals', 'Dead corals'].includes(category),
          has_pct_living: category === 'Stony corals',
          ...proposed(),
        }),
    )
  }

  function proposeSpecies(typeId: number, typed: string) {
    const name = currentSpecies(typed)
    if (name.length > 50) throw new Error('A species name has at most 50 characters. Put the rest in the remark.')
    return findOrCreate(
      () => findSpecies(catalog.value, typeId, name),
      () => create('observation_type_species', { observation_type_id: typeId, species: name, is_builtin: false, ...proposed() }),
    )
  }

  /** Color, algae type and condition: the diver can add a value */
  function addLookup(kind: Exclude<CoralLookup, 'form'>, typed: string) {
    const value = cleanName(typed)
    const { table, column } = LOOKUP_TABLES[kind]
    return findOrCreate(
      () => catalog.value.lookups[kind].find((entry) => nameKey(entry.name) === nameKey(value)),
      () => create(table, { [column]: value, is_builtin: false }),
    )
  }

  // ---------- the observations that hold a name ----------
  const fieldsOf = (source: Observations) =>
    [
      source.key,
      source.parent,
      source.remark,
      'category_id,observation_type_id,species,species_pending,size_class,pct_living',
      'form_id,color_id,algae_type_id,condition_id,bleached',
    ].join(',')

  async function observationsOf(typeId: number, isMatch: (row: Row) => boolean = () => true) {
    const found = await Promise.all(
      OBSERVATIONS.map(async (source) =>
        (await list(source.table, { where: `(observation_type_id,eq,${typeId})`, fields: fieldsOf(source) }))
          .filter(isMatch)
          .map((row) => ({ source, row })),
      ),
    )
    return found.flat()
  }

  /** Changes the observations as if a person had typed it, field rules and all. `change` may return a line for the remark. */
  async function rewrite(
    found: { source: Observations; row: Row }[],
    change: (values: CoralValues, survey: CoralSurvey) => string | undefined | void,
  ) {
    for (const { source, row } of found) {
      const values = readCoralValues(row, catalog.value, row[source.remark])
      const line = change(values, source.survey)
      await update(source.table, row[source.key], {
        ...coralColumns(values, catalog.value),
        ...(line ? { [source.remark]: addToRemark(row[source.remark], line) } : {}),
      })
    }
  }

  /** A waiting name has one category. It is the diver's choice as long as only this transect or quadrat uses the name. */
  async function moveWaitingName(name: CoralName, category: string, ownParentId: number | null) {
    const elsewhere = (await observationsOf(name.id)).filter(
      ({ source, row }) => source.survey !== survey || Number(row[source.parent]) !== ownParentId,
    )
    if (elsewhere.length) {
      throw new Error(
        `"${name.name}" already waits for approval in ${name.category}, and other data uses it. ` +
          'The NMP representative can change its category when approving it.',
      )
    }
    await update('observation_types', name.id, { category_id: catalog.value.categoryIds.get(category) })
    await loadCatalog()
  }

  // ---------- decisions: the NMP representative only ----------
  function assertCanDecide() {
    if (!canDecide.value) throw new Error('Names are decided by the NMP representative only.')
  }
  const isRowOf = (species: CoralSpecies) => (row: Row) =>
    Number(row.species_pending) === 1 && nameKey(String(row.species ?? '')) === nameKey(species.name)

  async function loadProposals(): Promise<CoralProposal[]> {
    await loadCatalog()
    const { names, species, nameById } = catalog.value
    const count = (found: { source: Observations }[]) => ({
      coral: found.filter(({ source }) => source.survey === 'coral').length,
      lagoon: found.filter(({ source }) => source.survey === 'lagoon').length,
    })
    return Promise.all([
      ...names
        .filter((name) => name.isPending)
        .map(async (name) => ({ kind: 'name' as const, name, rows: count(await observationsOf(name.id)) })),
      ...species
        .filter((entry) => entry.isPending)
        .map(async (entry) => ({
          kind: 'species' as const,
          species: entry,
          genus: nameById.get(entry.typeId)?.name ?? '',
          rows: count(await observationsOf(entry.typeId, isRowOf(entry))),
        })),
    ])
  }

  // In every decision the observations come first: until the last step the name still waits, so a failure in between is
  // mended by deciding again. A decision is not remembered: a name typed again later waits again (L1 point 4).
  async function approve(proposal: CoralProposal, category: string) {
    assertCanDecide()
    if (proposal.kind === 'species') {
      const { species } = proposal
      const found = await observationsOf(species.typeId, isRowOf(species))
      await rewrite(found, (values) => {
        values.species = species.name
        values.speciesPending = false
      })
      await update('observation_type_species', species.id, {
        status: 'active',
        reviewed_by: user.value?.id,
        reviewed_at: new Date().toISOString(),
      })
    } else {
      const name = { ...proposal.name, category }
      if (category !== proposal.name.category) {
        await rewrite(await observationsOf(name.id), (values, of) => {
          setName(values, name, catalog.value, of)
        })
      }
      await update('observation_types', name.id, {
        category_id: catalog.value.categoryIds.get(category),
        has_size: ['Stony corals', 'Soft corals', 'Dead corals'].includes(category),
        has_pct_living: category === 'Stony corals',
        status: 'active',
      })
    }
    await loadCatalog()
  }

  async function merge(proposal: CoralProposal, into: CoralName | CoralSpecies) {
    assertCanDecide()
    if (proposal.kind === 'species') {
      const found = await observationsOf(proposal.species.typeId, isRowOf(proposal.species))
      await rewrite(found, (values) => {
        values.species = into.name
        values.speciesPending = false
      })
      await remove('observation_type_species', proposal.species.id)
    } else {
      const target = into as CoralName
      await rewrite(await observationsOf(proposal.name.id), (values, of) => {
        const { form } = values
        setName(values, target, catalog.value, of)
        // the form the diver chose stays; without one, a genus with a usual form gets it, as when it is picked
        if (target.category === 'Stony corals') values.form = form || usualForm(target.name)
      })
      await remove('observation_types', proposal.name.id)
    }
    await loadCatalog()
  }

  /** The count and the rest of the row stay, the typed name goes to the remark. A row without a name is open again. */
  async function reject(proposal: CoralProposal) {
    assertCanDecide()
    if (proposal.kind === 'species') {
      const found = await observationsOf(proposal.species.typeId, isRowOf(proposal.species))
      await rewrite(found, (values) => {
        const line = `rejected species name: ${values.species}`
        values.species = ''
        values.speciesPending = false
        return line
      })
      await remove('observation_type_species', proposal.species.id)
    } else {
      const found = await observationsOf(proposal.name.id)
      const parents = (of: CoralSurvey) => [
        ...new Set(found.filter(({ source }) => source.survey === of).map(({ source, row }) => Number(row[source.parent]))),
      ]
      for (const id of parents('coral')) await update('coral_transects', id, { status: 'WIP' })
      for (const id of parents('lagoon')) await update('lagoon_quadrats', id, { is_complete: false })
      await rewrite(found, (values) => {
        values.typeId = null
        return `rejected name: ${proposal.name.name}`
      })
      await remove('observation_types', proposal.name.id)
    }
    await loadCatalog()
  }

  return {
    ...tables,
    survey,
    catalog,
    samplers,
    samplerName,
    canDecide,
    waitingCount,
    load,
    loadCatalog,
    proposeName,
    proposeSpecies,
    addLookup,
    moveWaitingName,
    loadProposals,
    approve,
    merge,
    reject,
  }
}
export type CoralNames = ReturnType<typeof useCoralNames>
