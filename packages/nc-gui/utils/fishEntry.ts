// The rules of the fish entry page (nmp-data-handoff/architecture/FISH_PLATFORM_REQUIREMENTS.md, R1 to R8), without any UI.

export type FishPart = 'T' | 'C'
export type FishCoralKind = 'with_fish' | 'without_fish'
export type FishEntryLevel = 'species' | 'genus' | 'family' | 'family_group' | 'other'

/** What a row's Fish box stands for. Traits are looked up in the catalog, never copied onto the row. */
export type FishRef =
  | { kind: 'listed'; speciesId: number }
  | { kind: 'family'; familyId: number }
  | { kind: 'coral'; occupancy: FishCoralKind }
  | { kind: 'proposed'; name: string }

export interface FishSpeciesEntry {
  id: number
  species: string
  he: string
  familyId: number | null
  habitat: string
  schooling: string
  diet: string
  tc: string
  fishbaseId: number | null
  entryLevel: FishEntryLevel
  status: string
}

export interface FishFamilyEntry {
  id: number
  family: string
  he: string
}

export interface FishCatalog {
  species: FishSpeciesEntry[]
  families: FishFamilyEntry[]
  speciesById: Map<number, FishSpeciesEntry>
  speciesByName: Map<string, FishSpeciesEntry>
  /** A Hebrew name can belong to more than one species */
  speciesByHebrew: Map<string, FishSpeciesEntry[]>
  familyById: Map<number, FishFamilyEntry>
  familyByName: Map<string, FishFamilyEntry>
}

export interface FishEntryRow {
  key: number
  /** The text of the Fish box */
  raw: string
  fish: FishRef | null
  count: number | null
  stage: 'A' | 'J' | null
  note: string
  /** `source_row`: unique, and it sorts the rows of a part in the order of entry */
  order: string
  /** Where the row is stored now, if it is */
  stored: { table: 'observation' | 'coral'; id: string } | null
  savedSignature: string
  /** She chose "Leave it for now": no window again until the row is changed */
  leftForNow: boolean
}

export interface FishEntryTransect {
  id: number
  code: string
  siteId: string
  date: string
  depth: number
  transectNo: number
  samplerId: number | null
  buddy: string
  notes: string
  isTest: boolean
  finished: boolean
  createdBy: string
  parts: Record<FishPart, { area: number; rows: FishEntryRow[] }>
}

export interface FishEntryProblem {
  text: string
  part?: FishPart
  rowKey?: number
  field?: 'sampler'
}

type Row = Record<string, any>

export const FISH_PARTS: FishPart[] = ['T', 'C']
export const FISH_PART_NAMES: Record<FishPart, string> = { T: 'Transient', C: 'Cryptic' }
export const FISH_DEFAULT_AREA: Record<FishPart, number> = { T: 100, C: 25 }
export const FISH_PLATFORM_SOURCE = 'platform'

export const FISH_CORAL_ENTRIES: { occupancy: FishCoralKind; name: string; he: string }[] = [
  { occupancy: 'with_fish', name: 'Corals with fish', he: 'אלמוגים מאוכלסים' },
  { occupancy: 'without_fish', name: 'Corals without fish', he: 'אלמוגים לא מאוכלסים' },
]

export const FISH_TRAIT_CHOICES = {
  habitat: ['Benthic', 'Bentho-pelagic', 'Pelagic', 'NA'],
  schooling: ['Solitary', 'Pair', 'Small Group', 'Medium group', 'Large groups', 'NA'],
  diet: ['HD', 'OM', 'FC', 'PK', 'IM', 'IS', 'NA'],
  tc: ['T', 'C'],
}

const NOT_FISH_FAMILIES = new Set(['corals', 'other'])

const text = (value: unknown) => (value == null ? '' : String(value))
const numberOrNull = (value: unknown) => (value == null || value === '' ? null : Number(value))
export const fishFlag = (value: unknown) => value === true || value === 'true' || Number(value) === 1

/** One name whatever its capitals, accents or outer blanks, as the unique index of fish_species compares them */
export const fishNameKey = (name: string) => name.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function buildFishCatalog(speciesRows: Row[], familyRows: Row[]): FishCatalog {
  const species = speciesRows.map(
    (row): FishSpeciesEntry => ({
      id: Number(row.species_id),
      species: text(row.species),
      he: text(row.hebrew_name),
      familyId: numberOrNull(row.family_id),
      habitat: text(row.habitat),
      schooling: text(row.schooling),
      diet: text(row.diet),
      tc: text(row.transient_cryptic),
      fishbaseId: numberOrNull(row.fishbase_id),
      entryLevel: row.entry_level,
      status: text(row.status),
    }),
  )
  const families = familyRows.map(
    (row): FishFamilyEntry => ({ id: Number(row.family_id), family: text(row.family), he: text(row.hebrew_name) }),
  )
  const speciesByHebrew = new Map<string, FishSpeciesEntry[]>()
  for (const entry of species) {
    // NA says that the Hebrew name is not known: it names no fish
    if (entry.status !== 'active' || !entry.he || entry.he === 'NA') continue
    const key = fishNameKey(entry.he)
    speciesByHebrew.set(key, [...(speciesByHebrew.get(key) ?? []), entry])
  }
  return {
    species,
    families,
    speciesById: new Map(species.map((entry) => [entry.id, entry])),
    speciesByName: new Map(species.map((entry) => [fishNameKey(entry.species), entry])),
    speciesByHebrew,
    familyById: new Map(families.map((entry) => [entry.id, entry])),
    familyByName: new Map(families.map((entry) => [fishNameKey(entry.family), entry])),
  }
}

export function fishFamilyChoices(catalog: FishCatalog) {
  return catalog.families
    .filter((entry) => !NOT_FISH_FAMILIES.has(fishNameKey(entry.family)))
    .sort((a, b) => a.family.localeCompare(b.family))
}

/** What the Fish box offers. Coral counts belong to the cryptic part only (R6). */
export function fishBoxOptions(catalog: FishCatalog, part: FishPart) {
  const familyOf = (entry: FishSpeciesEntry) => (entry.familyId ? catalog.familyById.get(entry.familyId)?.family ?? '' : '')
  const options: { value: string; label: string }[] = []
  if (part === 'C') options.push(...FISH_CORAL_ENTRIES.map((entry) => ({ value: entry.name, label: entry.he })))
  const active = catalog.species.filter((entry) => entry.status === 'active')
  for (const entry of active) {
    options.push({ value: entry.species, label: [entry.he, familyOf(entry)].filter(Boolean).join(' - ') })
    if (catalog.speciesByHebrew.get(fishNameKey(entry.he))?.length === 1) {
      options.push({ value: entry.he, label: [entry.species, familyOf(entry)].filter(Boolean).join(' - ') })
    }
  }
  const usedFamilies = new Set(active.map((entry) => entry.familyId))
  for (const entry of fishFamilyChoices(catalog)) {
    // some families are list entries themselves
    if (usedFamilies.has(entry.id) && !catalog.speciesByName.has(fishNameKey(entry.family))) {
      options.push({ value: entry.family, label: 'family level (species unknown)' })
    }
  }
  return options
}

/** Reads the text of a Fish box. A text that cannot be taken as it is gives no fish and says why. */
export function resolveFish(raw: string, part: FishPart, catalog: FishCatalog): { fish: FishRef | null; hint: string } {
  const name = raw.trim().replace(/\s+/g, ' ')
  if (!name) return { fish: null, hint: '' }
  const key = fishNameKey(name)

  const coral = FISH_CORAL_ENTRIES.find((entry) => fishNameKey(entry.name) === key || fishNameKey(entry.he) === key)
  if (coral) {
    return part === 'C'
      ? { fish: { kind: 'coral', occupancy: coral.occupancy }, hint: '' }
      : { fish: null, hint: 'Coral counts belong to the Cryptic part: add this row there.' }
  }

  const listed = catalog.speciesByName.get(key)
  if (listed) {
    return listed.status === 'active'
      ? { fish: { kind: 'listed', speciesId: listed.id }, hint: '' }
      : { fish: { kind: 'proposed', name: listed.species }, hint: '' }
  }

  const byHebrew = catalog.speciesByHebrew.get(key) ?? []
  if (byHebrew.length === 1) return { fish: { kind: 'listed', speciesId: byHebrew[0].id }, hint: '' }
  if (byHebrew.length > 1) {
    return {
      fish: null,
      hint: `This Hebrew name belongs to ${byHebrew.map((entry) => entry.species).join(' and ')}: pick one of them.`,
    }
  }

  const family = catalog.familyByName.get(key)
  if (family && !NOT_FISH_FAMILIES.has(key)) return { fish: { kind: 'family', familyId: family.id }, hint: '' }

  // the column holds 120 characters: refuse a longer name rather than lose its end
  if (name.length > 120) return { fish: null, hint: 'A fish name has at most 120 characters. Put the rest in the note.' }
  return { fish: { kind: 'proposed', name }, hint: '' }
}

export function describeFish(fish: FishRef | null, catalog: FishCatalog) {
  const empty = { name: '', he: '', family: '', habitat: '', schooling: '', diet: '', tc: '', fishbaseId: null as number | null }
  if (!fish) return empty
  if (fish.kind === 'proposed') return { ...empty, name: fish.name }
  if (fish.kind === 'coral') {
    const coral = FISH_CORAL_ENTRIES.find((entry) => entry.occupancy === fish.occupancy)!
    return { ...empty, name: coral.name, he: coral.he, family: 'Corals' }
  }
  if (fish.kind === 'family') {
    const family = catalog.familyById.get(fish.familyId)
    return { ...empty, name: family?.family ?? '', he: family?.he ?? '', family: family?.family ?? '' }
  }
  const entry = catalog.speciesById.get(fish.speciesId)
  if (!entry) return empty
  return {
    name: entry.species,
    he: entry.he,
    family: entry.familyId ? catalog.familyById.get(entry.familyId)?.family ?? '' : '',
    habitat: entry.habitat,
    schooling: entry.schooling,
    diet: entry.diet,
    tc: entry.tc,
    fishbaseId: entry.fishbaseId,
  }
}

/** The Count box: whole numbers from 1, up to 6 digits. Nothing else is ever turned into a number. */
export const parseFishCount = (value: string) => (/^[1-9]\d{0,5}$/.test(value.trim()) ? Number(value) : null)

/** `count`: a fish and no count. `name`: a count and no fish. */
export function fishRowGap(row: Pick<FishEntryRow, 'fish' | 'count'>): '' | 'count' | 'name' {
  if (row.fish && row.count === null) return 'count'
  if (!row.fish && row.count !== null) return 'name'
  return ''
}
export const isEmptyFishRow = (row: Pick<FishEntryRow, 'fish' | 'count'>) => !row.fish && row.count === null
export const fishGapWords = (gap: 'count' | 'name') => (gap === 'count' ? 'no count' : 'no fish name')

export function fishRowHolds(row: FishEntryRow, catalog: FishCatalog) {
  if (isEmptyFishRow(row)) return 'an empty row'
  const gap = fishRowGap(row)
  if (gap === 'name') return `count ${row.count}, no fish name`
  return `${describeFish(row.fish, catalog).name}, ${gap ? 'no count' : `count ${row.count}`}`
}

/** Everything still missing in the transect, both parts, in one list (R1, R4) */
export function fishTransectProblems(transect: FishEntryTransect, catalog: FishCatalog): FishEntryProblem[] {
  const problems: FishEntryProblem[] = []
  if (!transect.samplerId) problems.push({ field: 'sampler', text: 'No sampler' })
  const rows = FISH_PARTS.flatMap((part) => transect.parts[part].rows.map((row, index) => ({ part, row, index })))
  const where = (part: FishPart, index: number) => `${FISH_PART_NAMES[part]}, row #${index + 1}`
  for (const { part, row, index } of rows) {
    const gap = fishRowGap(row)
    if (!gap) continue
    const what = gap === 'count' ? describeFish(row.fish, catalog).name : `count ${row.count}`
    problems.push({ part, rowKey: row.key, text: `${where(part, index)}: ${what} - ${fishGapWords(gap)}` })
  }
  for (const { part, row, index } of rows) {
    if (isEmptyFishRow(row)) problems.push({ part, rowKey: row.key, text: `${where(part, index)}: empty row` })
  }
  for (const part of FISH_PARTS) {
    if (!transect.parts[part].rows.length) problems.push({ part, text: `The ${FISH_PART_NAMES[part]} part has no rows` })
  }
  return problems
}

export function fishTransectStatus(transect: FishEntryTransect, catalog: FishCatalog) {
  if (!transect.finished) return { kind: 'progress' as const, text: 'In progress' }
  const open = fishTransectProblems(transect, catalog).length
  return open ? { kind: 'open' as const, text: `Finished - ${open} open` } : { kind: 'done' as const, text: '✓ Finished' }
}

/** The names of a transect that wait for approval, each once */
export function waitingFishNames(transect: FishEntryTransect) {
  const names = new Map<string, string>()
  for (const row of FISH_PARTS.flatMap((part) => transect.parts[part].rows)) {
    if (row.fish?.kind === 'proposed') names.set(fishNameKey(row.fish.name), row.fish.name)
  }
  return [...names.values()]
}

/** `NR-5`, 2026, 5 -> `NR5-2026-T5`. A practice transect carries a mark no real code has, so it never blocks one (R2). */
export const fishTransectCode = (siteId: string, year: string, no: number | string, isTest = false) =>
  `${siteId.replace(/-/g, '')}-${year}-T${no}${isTest ? '-TEST' : ''}`

/** The highest number of that site and year plus 1, counting real and practice transects apart. Old box transects have their own. */
export function nextFishTransectNo(rows: Row[], beltMethodId: number, year: string, isTest: boolean) {
  const used = rows
    .filter(
      (row) =>
        Number(row.method_id) === beltMethodId && text(row.survey_date).slice(0, 4) === year && fishFlag(row.is_test) === isTest,
    )
    .map((row) => Number(row.transect_no))
  return Math.max(0, ...used) + 1
}

/** Rows are kept in the order of entry by a time that never goes back, also when two computers' clocks differ */
export function nextFishRowOrder(transect: FishEntryTransect, part: FishPart, now: number, unique: string) {
  const times = transect.parts[part].rows.map((row) => Number(row.order.split('-')[2]) || 0)
  return [transect.id, part, String(Math.max(now, ...times.map((time) => time + 1))).padStart(13, '0'), unique].join('-')
}

/** What a save would write. A row is saved when this differs from what was saved last. */
export function fishRowSignature(row: FishEntryRow, area: number) {
  return isEmptyFishRow(row) ? '' : JSON.stringify([row.fish, row.count, row.stage, row.note, area])
}

const idLevels: Record<FishEntryLevel, string> = {
  species: 'species',
  genus: 'genus',
  family: 'family',
  family_group: 'family',
  other: 'other',
}
export const fishIdLevel = (level: FishEntryLevel) => idLevels[level] ?? 'species'

/** The stored form of a row that is not empty. `speciesId` is that of the species entry, also of one that waits for approval. */
export function fishRowPayload(row: FishEntryRow, part: FishPart, area: number, catalog: FishCatalog, speciesId: number | null) {
  const note = row.note.trim() || null
  if (row.fish?.kind === 'coral') {
    return { table: 'coral' as const, values: { occupancy: row.fish.occupancy, colonies: row.count, area_m2: area, note } }
  }
  const entry = speciesId ? catalog.speciesById.get(speciesId) : undefined
  let idLevel = 'other'
  if (row.fish?.kind === 'family') idLevel = 'family'
  else if (entry) idLevel = fishIdLevel(entry.entryLevel)
  return {
    table: 'observation' as const,
    values: {
      species_id: speciesId,
      family_id: row.fish?.kind === 'family' ? row.fish.familyId : entry?.familyId ?? null,
      id_level: idLevel,
      // the column takes no empty count: is_complete keeps the row out of every view until it has one
      count: row.count ?? 0,
      life_stage: row.stage,
      pass: part,
      area_m2: area,
      note,
      is_complete: fishRowGap(row) === '',
    },
  }
}

export function readFishTransect(
  transect: Row,
  observations: Row[],
  corals: Row[],
  catalog: FishCatalog,
  nextKey: () => number,
): FishEntryTransect {
  const area = (part: FishPart, value: unknown) => numberOrNull(value) ?? FISH_DEFAULT_AREA[part]
  const parts: FishEntryTransect['parts'] = {
    T: { area: area('T', transect.transient_area_m2), rows: [] },
    C: { area: area('C', transect.cryptic_area_m2), rows: [] },
  }
  const add = (part: FishPart, values: Pick<FishEntryRow, 'fish' | 'count' | 'stage' | 'stored'>, source: Row) => {
    const row: FishEntryRow = {
      ...values,
      key: nextKey(),
      raw: describeFish(values.fish, catalog).name,
      note: text(source.note),
      order: text(source.source_row),
      savedSignature: '',
      leftForNow: false,
    }
    row.savedSignature = fishRowSignature(row, parts[part].area)
    parts[part].rows.push(row)
  }

  for (const source of observations) {
    let fish: FishRef | null = null
    if (source.species_id) {
      const entry = catalog.speciesById.get(Number(source.species_id))
      fish =
        entry && entry.status !== 'active'
          ? { kind: 'proposed', name: entry.species }
          : { kind: 'listed', speciesId: Number(source.species_id) }
    } else if (source.family_id) {
      fish = { kind: 'family', familyId: Number(source.family_id) }
    }
    const count = Number(source.count)
    const stage = source.life_stage === 'A' || source.life_stage === 'J' ? source.life_stage : null
    const stored = { table: 'observation' as const, id: text(source.observation_id) }
    add(source.pass === 'C' ? 'C' : 'T', { fish, count: count > 0 ? count : null, stage, stored }, source)
  }
  for (const source of corals) {
    const stored = { table: 'coral' as const, id: text(source.occupancy_id) }
    add(
      'C',
      { fish: { kind: 'coral', occupancy: source.occupancy }, count: numberOrNull(source.colonies), stage: null, stored },
      source,
    )
  }
  for (const part of FISH_PARTS) parts[part].rows.sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))

  return {
    id: Number(transect.transect_id),
    code: text(transect.transect_code),
    siteId: text(transect.site_id),
    date: text(transect.survey_date).slice(0, 10),
    depth: Number(transect.depth_m),
    transectNo: Number(transect.transect_no),
    samplerId: numberOrNull(transect.sampler_id),
    buddy: text(transect.buddy),
    notes: text(transect.notes),
    isTest: fishFlag(transect.is_test),
    finished: transect.status === 'COMPLETE',
    createdBy: text(transect.created_by),
    parts,
  }
}

export interface FishSpeciesForm {
  family: string
  familyHebrew: string
  he: string
  fishbase: string
  tc: string
  habitat: string
  schooling: string
  diet: string
  level: FishEntryLevel
}

/**
 * What is wrong with a species record. On approval the whole record is asked for: NA says "not known", blank is not an answer.
 * A family or a family group can hold both transient and cryptic fish, so there that one may stay empty.
 */
export function fishSpeciesFormProblem(form: FishSpeciesForm, catalog: FishCatalog, isApproval: boolean) {
  const isNewFamily = !!form.family.trim() && !catalog.familyByName.has(fishNameKey(form.family))
  const missing: string[] = []
  if (isApproval) {
    const isGroup = form.level === 'family' || form.level === 'family_group'
    const fields: [string, string][] = [
      [form.family, 'Family'],
      [form.fishbase, 'FishBase #'],
      [form.he, 'Hebrew name'],
      [form.habitat, 'Habitat'],
      [form.schooling, 'Schooling'],
      [form.diet, 'Diet'],
    ]
    if (!isGroup) fields.push([form.tc, 'Transient/Cryptic'])
    missing.push(...fields.filter(([value]) => !value.trim()).map(([, label]) => label))
  }
  if (isNewFamily && !form.familyHebrew.trim()) missing.push('Hebrew name of the new family')
  if (missing.length) return `Still to fill in: ${missing.join(', ')}.${isApproval ? ' Put NA if it is not known.' : ''}`
  const fishbase = form.fishbase.trim()
  if (fishbase && fishbase.toUpperCase() !== 'NA' && !/^\d{1,9}$/.test(fishbase)) {
    return 'The FishBase number should be digits only, or NA.'
  }
  return ''
}

/** Blank (not filled in) is stored as NULL and NA (not known) as NA: two different answers. The FishBase number has no NA. */
export function fishSpeciesPayload(form: FishSpeciesForm, familyId: number | null) {
  const orNull = (value: string) => value.trim() || null
  return {
    family_id: familyId,
    hebrew_name: orNull(form.he),
    fishbase_id: /^\d+$/.test(form.fishbase.trim()) ? Number(form.fishbase) : null,
    transient_cryptic: orNull(form.tc),
    habitat: orNull(form.habitat),
    schooling: orNull(form.schooling),
    diet: orNull(form.diet),
  }
}
