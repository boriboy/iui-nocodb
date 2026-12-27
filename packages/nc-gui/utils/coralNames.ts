/**
 * The rules that the coral transects and the lagoon quadrats share: the categories and the fields each has, the list of
 * observation names, the names that wait for approval, and what a change of name or category does to a row.
 */
type Row = Record<string, any>

export type CoralSurvey = 'coral' | 'lagoon'
export type CoralField = 'size' | 'pctLiving' | 'species' | 'form' | 'algaeType' | 'bleached' | 'condition' | 'color'

/** What an observation holds in both surveys. The names are resolved to ids only when it is saved. */
export interface CoralValues {
  category: string
  typeId: number | null
  species: string
  speciesPending: boolean
  size: string
  pctLiving: number | null
  form: string
  color: string
  algaeType: string
  condition: string
  bleached: boolean
  remark: string
}

export interface CoralName {
  id: number
  name: string
  category: string
  isCommon: boolean
  isPending: boolean
  typicalForms: string[]
}
export interface CoralSpecies {
  id: number
  typeId: number
  name: string
  isPending: boolean
}
export type CoralLookup = 'form' | 'color' | 'algaeType' | 'condition'

export interface CoralCatalog {
  names: CoralName[]
  nameById: Map<number, CoralName>
  species: CoralSpecies[]
  categoryIds: Map<string, number>
  lookups: Record<CoralLookup, { id: number; name: string }[]>
}

export const CORAL_CATEGORIES: Record<CoralSurvey, string[]> = {
  coral: ['Substrate', 'Stony corals', 'Soft corals', 'Dead corals', 'Others', 'Algae', 'Seagrass'],
  lagoon: ['Algae', 'Dead corals', 'Others', 'Soft corals', 'Stony corals', 'Substrate'],
}

const FIELDS: Record<string, CoralField[]> = {
  'Substrate': [],
  'Stony corals': ['size', 'pctLiving', 'species', 'form', 'bleached', 'condition', 'color'],
  'Soft corals': ['size', 'species', 'bleached', 'condition', 'color'],
  'Dead corals': ['size', 'condition', 'color'],
  'Others': ['condition', 'color'],
  'Algae': ['algaeType', 'bleached', 'color'],
  'Seagrass': ['condition', 'color'],
}

export const CORAL_SIZES = [
  { code: 'S', label: 'Small (<5cm)' },
  { code: 'M', label: 'Medium (5-15cm)' },
  { code: 'L', label: 'Large (15-30cm)' },
  { code: 'H', label: 'Huge (>30cm)' },
]
export const CORAL_PCT_LIVING = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
export const WAITING = 'waiting for approval'
export const GENUS_ONLY = 'sp.'

// Only the genera for which the NMP representative gave ONE form (7 May 2026). The default_form of the species dictionary
// is not the same: it has one for almost every genus.
const USUAL_FORMS: Record<string, string> = {
  Acanthastrea: 'submassive',
  Agaricia: 'submassive',
  Balanophyllia: 'solitary',
  Blastomussa: 'submassive',
  Ctenactis: 'solitary',
  Cynarina: 'solitary',
  Dipsastraea: 'massive',
  Erythrastrea: 'massive',
  Favites: 'massive',
  Fungia: 'solitary',
  Galaxea: 'submassive',
  Goniastrea: 'massive',
  Gyrosmilia: 'submassive',
  Herpolitha: 'solitary',
  Leptastrea: 'encrusting',
  Leptoria: 'massive',
  Lobophyllia: 'massive',
  Mycedium: 'foliose',
  Oxypora: 'foliose',
  Pachyseris: 'foliose',
  Paramontastraea: 'massive',
  Platygyra: 'massive',
  Plesiastrea: 'submassive',
  Pocillopora: 'branching',
  Porites: 'massive',
  Psammocora: 'massive',
  Sclerophyllia: 'solitary',
  Seriatopora: 'branching',
  Siderastrea: 'encrusting',
  Stylophora: 'branching',
  Trachyphyllia: 'solitary',
  Turbinaria: 'foliose',
}
export const usualForm = (name: string) => USUAL_FORMS[name] ?? ''

// Names and spellings that the delivered lists still hold and the entry screens do not offer; the text says what to use
const OLD_NAMES: Record<string, string> = {
  'padina': 'Pick Algae, and Padina as its Algae type.',
  'white algae': 'Pick Algae, and White algae as its Algae type.',
  'acro/sty': 'Pick Acropora or Stylophora.',
  'montastrea': 'Pick another name from the list.',
  'soft s.p': 'Pick Soft sp.',
  'others': 'Pick the name of what was found, or Unknown.',
}
const OLD_SPECIES: Record<string, string> = { arabnesis: 'arabensis', hemprichi: 'hemprichii', samonesis: 'samoensis' }

/** One name, whatever its capitals and however many blanks between its words */
export const cleanName = (value: string) => value.trim().replace(/\s+/g, ' ')
export const nameKey = (value: string) => cleanName(value).toLocaleLowerCase()
export const oldNameHint = (name: string) => OLD_NAMES[nameKey(name)] ?? ''
export const currentSpecies = (name: string) => OLD_SPECIES[nameKey(name)] ?? cleanName(name)

export const isOn = (value: unknown) => value === true || value === 'true' || Number(value) === 1

export const emptyCoralValues = (): CoralValues => ({
  category: '',
  typeId: null,
  species: '',
  speciesPending: false,
  size: '',
  pctLiving: null,
  form: '',
  color: '',
  algaeType: '',
  condition: '',
  bleached: false,
  remark: '',
})

export function buildCoralCatalog(rows: {
  types: Row[]
  species: Row[]
  categories: Row[]
  typeForms: Row[]
  forms: Row[]
  colors: Row[]
  algaeTypes: Row[]
  conditions: Row[]
}): CoralCatalog {
  const categoryName = new Map(rows.categories.map((row) => [Number(row.category_id), String(row.category_name)]))
  const formName = new Map(rows.forms.map((row) => [Number(row.form_id), String(row.form_name)]))
  const formsOf = new Map<number, string[]>()
  for (const row of [...rows.typeForms].sort((a, b) => Number(a.display_order) - Number(b.display_order))) {
    const id = Number(row.observation_type_id)
    formsOf.set(id, [...(formsOf.get(id) ?? []), formName.get(Number(row.form_id)) ?? ''])
  }
  const names = rows.types
    .map((row) => ({
      id: Number(row.type_id),
      name: String(row.observation_name),
      category: categoryName.get(Number(row.category_id)) ?? '',
      // the only names of their category that the screens mark as common although the list does not
      isCommon: isOn(row.is_common) || ['Algae', 'Halophila'].includes(row.observation_name),
      isPending: row.status === 'pending',
      typicalForms: formsOf.get(Number(row.type_id)) ?? [],
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const lookup = (list: Row[], id: string, name: string) =>
    list.map((row) => ({ id: Number(row[id]), name: String(row[name]) })).sort((a, b) => a.id - b.id)
  return {
    names,
    nameById: new Map(names.map((entry) => [entry.id, entry])),
    species: rows.species
      .filter((row) => row.status !== 'rejected' && !OLD_SPECIES[nameKey(String(row.species))])
      .map((row) => ({
        id: Number(row.obs_type_species_id),
        typeId: Number(row.observation_type_id),
        name: String(row.species),
        isPending: row.status === 'pending',
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    categoryIds: new Map(rows.categories.map((row) => [String(row.category_name), Number(row.category_id)])),
    lookups: {
      form: lookup(rows.forms, 'form_id', 'form_name'),
      color: lookup(rows.colors, 'color_id', 'color_name'),
      algaeType: lookup(rows.algaeTypes, 'algae_type_id', 'algae_type_name'),
      condition: lookup(rows.conditions, 'condition_id', 'condition_name'),
    },
  }
}

// ---------- the fields of a category ----------
/** Color and Condition are there unless the category says no: a row with no category yet has them */
export function hasField(category: string, field: CoralField, survey: CoralSurvey) {
  if (!category) return field === 'color' || field === 'condition'
  // Others can carry a size in the lagoon, but need not
  if (field === 'size' && category === 'Others') return survey === 'lagoon'
  return FIELDS[category]?.includes(field) ?? false
}
export const isSizeOptional = (category: string) => category === 'Others'

const FIELD_LABELS: [CoralField, string][] = [
  ['size', 'Size'],
  ['pctLiving', '% Living'],
  ['species', 'Species'],
  ['form', 'Form'],
  ['algaeType', 'Algae type'],
  ['bleached', 'Bleached'],
  ['condition', 'Condition'],
  ['color', 'Color'],
]

/** Empties every field that the category of the row does not have, and says what went */
function dropFields(row: CoralValues, survey: CoralSurvey): string {
  const gone: string[] = []
  for (const [field, label] of FIELD_LABELS) {
    if (hasField(row.category, field, survey)) continue
    const value = row[field]
    if (value !== '' && value !== null && value !== false) gone.push(field === 'bleached' ? label : `${label} ${value}`)
    Object.assign(row, { [field]: emptyCoralValues()[field] })
    if (field === 'species') row.speciesPending = false
  }
  if (!gone.length) return ''
  const them = gone.length === 1 ? 'that field' : 'those fields'
  const article = /^[aeiou]/i.test(row.category) ? 'an' : 'a'
  return `Cleared: ${gone.join(', ')} - ${
    row.category ? `${article} ${row.category} row does not have ${them}` : `a row with no observation does not have ${them}`
  }.`
}

export const nameOf = (row: CoralValues, catalog: CoralCatalog) => catalog.nameById.get(row.typeId as number)?.name ?? ''
export const isWaitingName = (row: CoralValues, catalog: CoralCatalog) => !!catalog.nameById.get(row.typeId as number)?.isPending

/** The row takes a name of the list, or one that waits: its category comes with it. Returns what was cleared. */
export function setName(row: CoralValues, name: CoralName, catalog: CoralCatalog, survey: CoralSurvey): string[] {
  const before = nameOf(row, catalog)
  const isSame = row.typeId === name.id
  const notes: string[] = []
  row.typeId = name.id
  row.category = name.category
  notes.push(dropFields(row, survey))
  if (!isSame) {
    if (row.species) {
      notes.push(
        `Cleared: Species ${row.species} - it was a species of ${before || 'the observation before'}, not of ${name.name}.`,
      )
    }
    row.species = ''
    row.speciesPending = false
    row.form = name.category === 'Stony corals' ? usualForm(name.name) : ''
  }
  return notes.filter(Boolean)
}

export function clearName(row: CoralValues, survey: CoralSurvey): string[] {
  row.typeId = null
  row.category = ''
  return [dropFields(row, survey)].filter(Boolean)
}

/** A name that is not on the list of the new category goes; one that waits stays, its category is the diver's choice */
export function setCategory(row: CoralValues, category: string, catalog: CoralCatalog, survey: CoralSurvey): string[] {
  if (category === row.category) return []
  const name = catalog.nameById.get(row.typeId as number)
  row.category = category
  let gone = ''
  if (name && !name.isPending && name.category !== category) {
    const went = [`Observation ${name.name}`]
    if (row.species) went.push(`Species ${row.species}`)
    if (row.form) went.push(`Form ${row.form}`)
    gone = `Cleared: ${went.join(', ')} - ${
      category ? `${name.name} is not on the ${category} list` : 'the row has no category now'
    }.`
    row.typeId = null
    row.species = ''
    row.speciesPending = false
    row.form = ''
  }
  return [gone, dropFields(row, survey)].filter(Boolean)
}

// ---------- the lists that the boxes offer ----------
const isOffered = (name: CoralName, survey: CoralSurvey) =>
  !OLD_NAMES[nameKey(name.name)] &&
  CORAL_CATEGORIES[survey].includes(name.category) &&
  !(survey === 'lagoon' && name.category === 'Substrate')

export function findName(typed: string, catalog: CoralCatalog, survey: CoralSurvey): CoralName | null {
  const key = nameKey(typed)
  const found = catalog.names.filter((name) => nameKey(name.name) === key && isOffered(name, survey))
  return found.find((name) => !name.isPending) ?? found[0] ?? null
}
export const SUBSTRATE_NOTICE =
  "Substrate isn't entered as an observation in the lagoon. It lives in the quadrat-level panel on the left."
/** The substrate of a lagoon quadrat is entered in its panel, never as an observation */
export const isSubstrateName = (typed: string, catalog: CoralCatalog) =>
  catalog.names.some((name) => name.category === 'Substrate' && !name.isPending && nameKey(name.name) === nameKey(typed))

// the substrate keeps the order of the screens, the rest is alphabetical
const SUBSTRATE_ORDER = ['Rock', 'Sand', 'GRV', 'BR', 'Pebbles', 'Cement', 'Artificial']

/** Common names first, then the others, the names that wait last */
export function nameOptions(catalog: CoralCatalog, category: string, survey: CoralSurvey) {
  const rank = (name: CoralName) => (name.isPending ? 2 : name.isCommon ? 0 : 1)
  const order = CORAL_CATEGORIES[survey]
  return catalog.names
    .filter((name) => isOffered(name, survey) && (!category || name.category === category))
    .sort(
      (a, b) =>
        rank(a) - rank(b) ||
        order.indexOf(a.category) - order.indexOf(b.category) ||
        (a.category === 'Substrate' ? SUBSTRATE_ORDER.indexOf(a.name) - SUBSTRATE_ORDER.indexOf(b.name) : 0),
    )
    .map((name) => ({
      value: name.name,
      label: name.isPending
        ? WAITING
        : [!category && name.category, name.isCommon && 'common'].filter(Boolean).join(' · ') || undefined,
    }))
}

export const speciesOf = (catalog: CoralCatalog, typeId: number | null) =>
  catalog.species.filter((species) => species.typeId === typeId)
export const findSpecies = (catalog: CoralCatalog, typeId: number | null, typed: string) =>
  speciesOf(catalog, typeId).find((species) => nameKey(species.name) === nameKey(currentSpecies(typed))) ?? null

// ---------- what a row still needs, and its one-line summary ----------
export function coralGaps(row: CoralValues): string[] {
  const gaps: string[] = []
  if (!row.category) gaps.push('Category')
  if (!row.typeId) gaps.push('Observation')
  if (['Stony corals', 'Soft corals', 'Dead corals'].includes(row.category) && !row.size) gaps.push('Size')
  if (row.category === 'Stony corals' && row.pctLiving === null) gaps.push('% Living')
  return gaps
}

export function coralSummary(row: CoralValues, extra = '') {
  const parts = [
    row.size,
    row.pctLiving === null ? '' : `${row.pctLiving}%`,
    row.form,
    row.color,
    row.algaeType,
    row.condition,
    row.bleached ? 'BLEACHED' : '',
    extra,
  ].filter(Boolean)
  return parts.length ? `· ${parts.join(' · ')}` : ''
}

// ---------- the database row ----------
export function readCoralValues(row: Row, catalog: CoralCatalog, remark: unknown): CoralValues {
  const name = (kind: CoralLookup, id: unknown) =>
    id == null ? '' : catalog.lookups[kind].find((entry) => entry.id === Number(id))?.name ?? ''
  const typeId = row.observation_type_id == null ? null : Number(row.observation_type_id)
  const categoryId = Number(row.category_id)
  return {
    category: [...catalog.categoryIds].find(([, id]) => id === categoryId)?.[0] ?? '',
    typeId,
    species: row.species ?? '',
    speciesPending: isOn(row.species_pending),
    size: row.size_class ?? '',
    pctLiving: row.pct_living == null ? null : Number(row.pct_living),
    form: name('form', row.form_id),
    color: name('color', row.color_id),
    algaeType: name('algaeType', row.algae_type_id),
    condition: name('condition', row.condition_id),
    bleached: isOn(row.bleached),
    remark: String(remark ?? ''),
  }
}

export function coralColumns(row: CoralValues, catalog: CoralCatalog) {
  const id = (kind: CoralLookup, name: string) => catalog.lookups[kind].find((entry) => entry.name === name)?.id ?? null
  return {
    category_id: catalog.categoryIds.get(row.category) ?? null,
    observation_type_id: row.typeId,
    species: row.species || null,
    species_pending: row.speciesPending,
    size_class: row.size || null,
    pct_living: row.pctLiving,
    form_id: id('form', row.form),
    color_id: id('color', row.color),
    algae_type_id: id('algaeType', row.algaeType),
    condition_id: id('condition', row.condition),
    bleached: row.bleached,
  }
}

export const addToRemark = (remark: string | null | undefined, line: string) => [remark, line].filter(Boolean).join('; ')
