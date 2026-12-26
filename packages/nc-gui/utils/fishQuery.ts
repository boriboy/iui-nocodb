export type FishQueryLevel = 'survey' | 'transect' | 'observation' | 'coral' | 'species'
type Value = string | number | null
export type FishQueryRow = Record<string, Value>
export type SourceRow = Record<string, unknown>

export interface FishQueryData {
  transects: SourceRow[]
  observations: SourceRow[]
  coral: SourceRow[]
  species: SourceRow[]
}

/** What the menu on a column heading keeps: a range, the values ticked, or both */
export interface FishColumnFilter {
  values?: string[]
  min?: number
  max?: number
  from?: string
  to?: string
}

export interface FishQueryFilters {
  methods: string[]
  sites: string[]
  years: string[]
  sampler: string
  family: string
  species: string
  parts: string[]
  stages: string[]
  excludeFlagged: boolean
  /** By column heading. Every view has its own. */
  columns: Record<FishQueryLevel, Record<string, FishColumnFilter>>
}

export type FishQueryDrill =
  | { kind: 'survey'; method: string; site: string; year: string }
  | { kind: 'transect'; code: string }
  | { kind: 'species'; species: string }
  | null

export const emptyFishFilters = (): FishQueryFilters => ({
  methods: [],
  sites: [],
  years: [],
  sampler: '',
  family: '',
  species: '',
  parts: [],
  stages: [],
  excludeFlagged: false,
  columns: { survey: {}, transect: {}, observation: {}, coral: {}, species: {} },
})

/** The filters a view shows. One it does not show must not narrow it unseen. */
export function filtersForLevel(filters: FishQueryFilters, level: FishQueryLevel): FishQueryFilters {
  if (level === 'species') {
    return { ...emptyFishFilters(), family: filters.family, species: filters.species, columns: filters.columns }
  }
  if (level === 'coral') return { ...filters, family: '', species: '', parts: [], stages: [] }
  return filters
}

export const fishQueryColumns: Record<FishQueryLevel, string[]> = {
  survey: [
    'Survey method',
    'Year',
    'Location',
    'Site',
    'Depth',
    'Dates',
    'Samplers',
    'Transects',
    'Observation rows',
    'Fish counted',
    'Transient fish',
    'Cryptic fish',
    'Juveniles',
    'Corals with fish',
    'Corals without fish',
    'Flagged rows',
  ],
  transect: [
    'Survey method',
    'Year',
    'Location',
    'Site',
    'Depth',
    'Transect ID',
    'Transect #',
    'Date',
    'Sampler',
    'Buddy',
    'Transient area (m2)',
    'Cryptic area (m2)',
    'Observation rows',
    'Fish counted',
    'Transient fish',
    'Cryptic fish',
    'Transient per m2',
    'Cryptic per m2',
    'Juveniles',
    'Names recorded',
    'Corals with fish',
    'Corals without fish',
    'Coral area (m2)',
    'Flag',
  ],
  observation: [
    'Survey method',
    'Year',
    'Location',
    'Site',
    'Depth',
    'Transect ID',
    'Transect #',
    'Date',
    'Sampler',
    'Buddy',
    'Observation #',
    'Family',
    'Family (Hebrew)',
    'Species',
    'Hebrew name',
    'Level',
    'Count',
    'Adult / Juvenile',
    'Transient / Cryptic',
    'Area (m2)',
    'Fish per m2',
    'Habitat',
    'Schooling',
    'Diet',
    'FishBase #',
    'Note',
    'Flag',
  ],
  coral: [
    'Survey method',
    'Year',
    'Location',
    'Site',
    'Depth',
    'Transect ID',
    'Transect #',
    'Date',
    'Sampler',
    'Coral count',
    'Colonies',
    'Area (m2)',
    'Flag',
  ],
  species: [
    'Family',
    'Family (Hebrew)',
    'Species',
    'Hebrew name',
    'Level',
    'FishBase #',
    'FishBase name',
    'Authority',
    'Common name',
    'Habitat',
    'Schooling',
    'Diet',
    'Transient / Cryptic',
    'Rows in the data',
    'First year',
    'Last year',
    'IUI 5',
    'IUI 10',
    'IUI 15',
    'NR 5',
    'NR 10',
    'NR 20',
    'Status',
    'Note',
  ],
}

const numberColumns = new Set([
  'Year',
  'Depth',
  'Transects',
  'Observation rows',
  'Fish counted',
  'Transient fish',
  'Cryptic fish',
  'Juveniles',
  'Corals with fish',
  'Corals without fish',
  'Flagged rows',
  'Transect #',
  'Transient area (m2)',
  'Cryptic area (m2)',
  'Transient per m2',
  'Cryptic per m2',
  'Names recorded',
  'Coral area (m2)',
  'Observation #',
  'Count',
  'Area (m2)',
  'Fish per m2',
  'Colonies',
  'Rows in the data',
  'First year',
  'Last year',
])

export const fishColumnType = (column: string) =>
  column === 'Date' ? ('date' as const) : numberColumns.has(column) ? ('number' as const) : ('text' as const)

const text = (value: unknown) => (value == null ? '' : String(value))
const number = (value: unknown): number | null => {
  if (value == null || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}
const flagged = (row: SourceRow) => row.qc_flag === true || row.qc_flag === 'true' || Number(row.qc_flag) === 1
const flag = (row: SourceRow) => (flagged(row) ? text(row.qc_note) || 'Flagged' : '')
const sum = (rows: SourceRow[], key: string) => rows.reduce((total, row) => total + (number(row[key]) ?? 0), 0)
const present = (value: unknown) => (Number(value) === 1 ? 'Present' : 'Absent')
const methodLabel = (value: unknown) =>
  value === 'belt_transect' ? 'Belt transect' : value === 'box_7m2_10min' ? 'Old method (box)' : text(value)
const isPending = (row: SourceRow) => row.species_status === 'pending'
// a fish recorded at family level has no species entry: its family is its name
const observationName = (row: SourceRow) => text(row.species) || (row.id_level === 'other' ? 'Other' : text(row.family))
const includedCount = (row: SourceRow) => (isPending(row) ? 0 : number(row.fish_count) ?? 0)
const sumFish = (rows: SourceRow[]) => rows.reduce((total, row) => total + includedCount(row), 0)
const matchesChoice = (choices: string[], value: unknown) => !choices.length || choices.includes(text(value))

function base(t: SourceRow): FishQueryRow {
  return {
    'Survey method': methodLabel(t.method),
    'Year': number(t.survey_year),
    'Location': text(t.location),
    'Site': text(t.site).replace('-', ' '),
    'Depth': number(t.depth_m),
  }
}

function matchesTransect(t: SourceRow, f: FishQueryFilters, drill: FishQueryDrill) {
  if (!matchesChoice(f.methods, t.method) || !matchesChoice(f.sites, t.site) || !matchesChoice(f.years, t.survey_year))
    return false
  if (drill?.kind === 'survey')
    return text(t.method) === drill.method && text(t.site) === drill.site && text(t.survey_year) === drill.year
  if (drill?.kind === 'transect') return text(t.transect_code) === drill.code
  return true
}

function matchesObservation(o: SourceRow, f: FishQueryFilters, drill: FishQueryDrill) {
  if (f.sampler && text(o.sampler) !== f.sampler) return false
  if (f.family && text(o.family) !== f.family) return false
  if (f.excludeFlagged && flagged(o)) return false
  if (!matchesChoice(f.parts, o.transient_cryptic) || !matchesChoice(f.stages, o.adult_juvenile)) return false
  if (drill?.kind === 'species' && text(o.species) !== drill.species) return false
  const query = f.species.trim().toLocaleLowerCase()
  return !query || [observationName(o), o.hebrew_name, o.note].some((value) => text(value).toLocaleLowerCase().includes(query))
}

function matchesCoral(c: SourceRow, f: FishQueryFilters) {
  return (!f.sampler || text(c.sampler) === f.sampler) && (!f.excludeFlagged || !flagged(c))
}

function fishFiltersActive(f: FishQueryFilters, drill: FishQueryDrill) {
  return !!(
    f.sampler ||
    f.family ||
    f.species ||
    f.parts.length ||
    f.stages.length ||
    f.excludeFlagged ||
    drill?.kind === 'species'
  )
}

function coralTotal(rows: SourceRow[], kind: string): number | null {
  const matching = rows.filter((row) => row.occupancy === kind && number(row.colonies) !== null)
  return matching.length ? sum(matching, 'colonies') : null
}

function area(t: SourceRow, observations: SourceRow[], pass: 'T' | 'C') {
  const stored = pass === 'T' ? t.transient_area_m2 : t.cryptic_area_m2
  return number(stored) ?? number(observations.find((row) => row.transient_cryptic === pass)?.area_m2)
}

function transectRow(t: SourceRow, all: SourceRow[], observations: SourceRow[], coral: SourceRow[]): FishQueryRow {
  const belt = t.method === 'belt_transect'
  const transient = observations.filter((row) => row.transient_cryptic === 'T')
  const cryptic = observations.filter((row) => row.transient_cryptic === 'C')
  const transientArea = belt ? area(t, all, 'T') : null
  const crypticArea = belt ? area(t, all, 'C') : null
  const samplers = [...new Set([text(t.sampler), ...all.map((row) => text(row.sampler))].filter(Boolean))].sort()
  return {
    ...base(t),
    'Transect ID': text(t.transect_code),
    'Transect #': number(t.transect_no),
    'Date': text(t.survey_date),
    'Sampler': samplers.join(', '),
    'Buddy': text(t.buddy),
    'Transient area (m2)': transientArea,
    'Cryptic area (m2)': crypticArea,
    'Observation rows': observations.length,
    'Fish counted': sumFish(observations),
    'Transient fish': transientArea ? sumFish(transient) : null,
    'Cryptic fish': crypticArea ? sumFish(cryptic) : null,
    'Transient per m2': transientArea ? sumFish(transient) / transientArea : null,
    'Cryptic per m2': crypticArea ? sumFish(cryptic) / crypticArea : null,
    'Juveniles': belt ? sumFish(observations.filter((row) => row.adult_juvenile === 'J')) : null,
    'Names recorded': new Set(observations.map((row) => observationName(row) || text(row.hebrew_name)).filter(Boolean)).size,
    'Corals with fish': coralTotal(coral, 'with_fish'),
    'Corals without fish': coralTotal(coral, 'without_fish'),
    'Coral area (m2)': coral.length ? number(coral[0].area_m2) : null,
    'Flag': [...observations, ...coral].filter(flagged).map(flag).join('; '),
  }
}

/** The rows that pass the menus on the column headings. A blank cell is outside every range. */
export function filterFishColumns(rows: FishQueryRow[], columns: Record<string, FishColumnFilter>): FishQueryRow[] {
  const active = Object.entries(columns).map(([column, filter]) => ({
    column,
    ...filter,
    values: filter.values && new Set(filter.values),
  }))
  if (!active.length) return rows
  return rows.filter((row) =>
    active.every(({ column, values, min, max, from, to }) => {
      const value = text(row[column])
      if (values && !values.has(value)) return false
      if ((min !== undefined || max !== undefined || from || to) && !value) return false
      if ((min !== undefined && Number(value) < min) || (max !== undefined && Number(value) > max)) return false
      return !(from && value < from) && !(to && value > to)
    }),
  )
}

/** The values a column holds, for its menu; a value that is ticked stays on offer when the other filters leave it out */
export function fishColumnValues(rows: FishQueryRow[], column: string, ticked: string[] = []) {
  return [...new Set([...rows.map((row) => text(row[column])), ...ticked])].sort(
    (a, b) => Number(!a) - Number(!b) || a.localeCompare(b, undefined, { numeric: true }),
  )
}

/** The fish under a name that waits for approval, in the surveys or transects that are shown */
export function countWaitingFish(
  data: FishQueryData,
  filters: FishQueryFilters,
  level: 'survey' | 'transect',
  drill: FishQueryDrill,
  shown: FishQueryRow[],
) {
  const keyColumns = level === 'transect' ? ['Transect ID'] : ['Survey method', 'Site', 'Year']
  const keyOf = (row: FishQueryRow) => JSON.stringify(keyColumns.map((column) => row[column]))
  const keys = new Set(shown.map(keyOf))
  return queryFishData(data, filters, 'observation', drill)
    .filter((row) => text(row.Species).endsWith('(waiting for approval)') && keys.has(keyOf(row)))
    .reduce((total, row) => total + (number(row.Count) ?? 0), 0)
}

export function queryFishData(
  data: FishQueryData,
  filters: FishQueryFilters,
  level: FishQueryLevel,
  drill: FishQueryDrill = null,
): FishQueryRow[] {
  const obsByTransect = new Map<string, SourceRow[]>()
  const coralByTransect = new Map<string, SourceRow[]>()
  for (const [source, target] of [
    [data.observations, obsByTransect],
    [data.coral, coralByTransect],
  ] as const) {
    for (const row of source) {
      const code = text(row.transect_code)
      const entries = target.get(code) ?? []
      entries.push(row)
      target.set(code, entries)
    }
  }

  if (level === 'species') {
    const query = filters.species.trim().toLocaleLowerCase()
    return data.species
      .filter(
        (s) =>
          // a proposed name that no finished transect uses is not in the data yet
          (s.status !== 'pending' || Number(s.rows_in_data) > 0) &&
          (!filters.family || text(s.family) === filters.family) &&
          (!query || [s.species, s.hebrew_name, s.note].some((value) => text(value).toLocaleLowerCase().includes(query))),
      )
      .map((s) => ({
        'Family': text(s.family),
        'Family (Hebrew)': text(s.family_hebrew),
        'Species': text(s.species),
        'Hebrew name': text(s.hebrew_name),
        'Level': text(s.entry_level),
        'FishBase #': number(s.fishbase_id),
        'FishBase name': text(s.fishbase_name),
        'Authority': text(s.authority),
        'Common name': text(s.common_name),
        'Habitat': text(s.habitat),
        'Schooling': text(s.schooling),
        'Diet': text(s.diet),
        'Transient / Cryptic': text(s.transient_cryptic),
        'Rows in the data': number(s.rows_in_data),
        'First year': number(s.first_year),
        'Last year': number(s.last_year),
        'IUI 5': present(s.iui_5),
        'IUI 10': present(s.iui_10),
        'IUI 15': present(s.iui_15),
        'NR 5': present(s.nr_5),
        'NR 10': present(s.nr_10),
        'NR 20': present(s.nr_20),
        'Status': s.status === 'pending' ? 'Waiting for approval' : text(s.status),
        'Note': text(s.note),
      }))
  }

  const selected = data.transects
    .filter((t) => matchesTransect(t, filters, drill))
    .map((t) => {
      const code = text(t.transect_code)
      const all = obsByTransect.get(code) ?? []
      return {
        t,
        all,
        observations: all.filter((o) => matchesObservation(o, filters, drill)),
        coral: (coralByTransect.get(code) ?? []).filter((c) => matchesCoral(c, filters)),
      }
    })
    .filter(
      (entry) =>
        !fishFiltersActive(filters, drill) ||
        entry.observations.length > 0 ||
        (level === 'coral' &&
          entry.coral.length > 0 &&
          !filters.family &&
          !filters.species &&
          !filters.parts.length &&
          !filters.stages.length),
    )

  if (level === 'transect') return selected.map(({ t, all, observations, coral }) => transectRow(t, all, observations, coral))
  if (level === 'observation')
    return selected.flatMap(({ t, all, observations }) =>
      observations.map((o) => ({
        ...base(t),
        'Transect ID': text(t.transect_code),
        'Transect #': number(t.transect_no),
        'Date': text(t.survey_date),
        'Sampler': text(o.sampler),
        'Buddy': text(t.buddy),
        'Observation #': all.indexOf(o) + 1,
        'Family': text(o.family),
        'Family (Hebrew)': text(o.family_hebrew),
        'Species': observationName(o) + (isPending(o) ? ' (waiting for approval)' : ''),
        'Hebrew name': text(o.hebrew_name),
        'Level': text(o.id_level),
        'Count': number(o.fish_count),
        'Adult / Juvenile': text(o.adult_juvenile),
        'Transient / Cryptic': text(o.transient_cryptic),
        'Area (m2)': number(o.area_m2),
        'Fish per m2': number(o.density_per_m2),
        'Habitat': text(o.habitat),
        'Schooling': text(o.schooling),
        'Diet': text(o.diet),
        'FishBase #': number(o.fishbase_id),
        'Note': text(o.note),
        'Flag': flag(o),
      })),
    )
  if (level === 'coral')
    return selected.flatMap(({ t, coral }) =>
      coral.map((c) => ({
        ...base(t),
        'Transect ID': text(t.transect_code),
        'Transect #': number(t.transect_no),
        'Date': text(t.survey_date),
        'Sampler': text(c.sampler),
        'Coral count': c.occupancy === 'with_fish' ? 'Corals with fish' : 'Corals without fish',
        'Colonies': number(c.colonies),
        'Area (m2)': number(c.area_m2),
        'Flag': flag(c),
      })),
    )

  const groups = new Map<string, typeof selected>()
  for (const entry of selected) {
    const key = JSON.stringify([entry.t.method, entry.t.site, entry.t.survey_year])
    groups.set(key, [...(groups.get(key) ?? []), entry])
  }
  return [...groups.values()].map((group) => {
    const first = group[0].t
    const observations = group.flatMap((entry) => entry.observations)
    const coral = group.flatMap((entry) => entry.coral)
    const dates = [...new Set(group.map((entry) => text(entry.t.survey_date)))].sort()
    const samplers = [
      ...new Set(group.flatMap((entry) => [text(entry.t.sampler), ...entry.all.map((o) => text(o.sampler))]).filter(Boolean)),
    ].sort()
    const belt = first.method === 'belt_transect'
    return {
      ...base(first),
      'Dates': dates.length > 2 ? `${dates[0]} to ${dates[dates.length - 1]}` : dates.join(', '),
      'Samplers': samplers.join(', '),
      'Transects': group.length,
      'Observation rows': observations.length,
      'Fish counted': sumFish(observations),
      'Transient fish': belt ? sumFish(observations.filter((o) => o.transient_cryptic === 'T')) : null,
      'Cryptic fish': belt ? sumFish(observations.filter((o) => o.transient_cryptic === 'C')) : null,
      'Juveniles': belt ? sumFish(observations.filter((o) => o.adult_juvenile === 'J')) : null,
      'Corals with fish': coralTotal(coral, 'with_fish'),
      'Corals without fish': coralTotal(coral, 'without_fish'),
      'Flagged rows': [...observations, ...coral].filter(flagged).length,
    }
  })
}
