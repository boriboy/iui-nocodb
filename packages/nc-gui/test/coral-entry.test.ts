import { describe, expect, it } from 'vitest'
import {
  buildCoralCatalog,
  coralColumns,
  coralGaps,
  emptyCoralValues,
  findName,
  findSpecies,
  hasField,
  nameOf,
  nameOptions,
  oldNameHint,
  readCoralValues,
  setCategory,
  setName,
} from '../utils/coralNames'
import type { CoralValues } from '../utils/coralNames'
import {
  coralLabel,
  coralProblems,
  coralStatus,
  coralWaiting,
  joinProblem,
  joinRows,
  leaveGroup,
  lengthReached,
  nextCoralNumber,
  readCoralTransect,
  readMetres,
  recheckGroup,
  removeRow,
  setFrom,
  setTo,
} from '../utils/coralEntry'
import type { CoralRow, CoralTransect } from '../utils/coralEntry'

const categories = ['Substrate', 'Stony corals', 'Soft corals', 'Dead corals', 'Others', 'Algae', 'Seagrass']
const type = (type_id: number, observation_name: string, category: string, more = {}) => ({
  type_id,
  observation_name,
  category_id: categories.indexOf(category) + 1,
  is_common: 0,
  status: 'active',
  ...more,
})
const catalog = buildCoralCatalog({
  types: [
    type(1, 'Acropora', 'Stony corals', { is_common: 1 }),
    type(2, 'Porites', 'Stony corals'),
    type(3, 'Echinopora', 'Stony corals'),
    type(4, 'Xenia', 'Soft corals'),
    type(5, 'DBC', 'Dead corals'),
    type(6, 'DMC', 'Dead corals'),
    type(7, 'Sand', 'Substrate'),
    type(8, 'Rock', 'Substrate'),
    type(9, 'Algae', 'Algae'),
    type(10, 'Montastrea', 'Stony corals'),
    type(11, 'Testus', 'Soft corals', { status: 'pending' }),
    type(12, 'Halophila', 'Seagrass'),
    type(13, 'Stylophora', 'Stony corals'),
    type(14, 'Tridacna', 'Others'),
  ],
  species: [
    { obs_type_species_id: 1, observation_type_id: 1, species: 'humilis', status: 'active' },
    { obs_type_species_id: 2, observation_type_id: 1, species: 'arabnesis', status: 'active' },
    { obs_type_species_id: 3, observation_type_id: 1, species: 'arabensis', status: 'active' },
    { obs_type_species_id: 4, observation_type_id: 1, species: 'nova', status: 'pending' },
  ],
  categories: categories.map((category_name, index) => ({ category_id: index + 1, category_name })),
  typeForms: [
    { observation_type_id: 1, form_id: 3, display_order: 1 },
    { observation_type_id: 13, form_id: 3, display_order: 1 },
    { observation_type_id: 2, form_id: 1, display_order: 1 },
    { observation_type_id: 3, form_id: 3, display_order: 2 },
    { observation_type_id: 3, form_id: 1, display_order: 1 },
  ],
  forms: [
    { form_id: 1, form_name: 'massive' },
    { form_id: 3, form_name: 'branching' },
  ],
  colors: [{ color_id: 1, color_name: 'Brown' }],
  algaeTypes: [{ algae_type_id: 1, algae_type_name: 'Turf' }],
  conditions: [{ condition_id: 1, condition_name: 'sick' }],
})
const values = (id: number | null, more: Partial<CoralValues> = {}): CoralValues => ({
  ...emptyCoralValues(),
  typeId: id,
  category: catalog.nameById.get(id as number)?.category ?? '',
  ...more,
})
const coral = (id: number, more: Partial<CoralValues> = {}) => values(id, { size: 'L', pctLiving: 90, ...more })

describe('observation names', () => {
  it('is one name in any capitals and with any blanks, and offers no old name', () => {
    expect(findName('  aCROPORA ', catalog, 'coral')?.id).toBe(1)
    expect(findName('testus', catalog, 'coral')?.isPending).toBe(true)
    expect(findName('Montastrea', catalog, 'coral')).toBeNull()
    expect(oldNameHint('montastrea')).not.toBe('')
    expect(findSpecies(catalog, 1, 'arabnesis')?.name).toBe('arabensis')
    expect(catalog.species.map((entry) => entry.name)).toEqual(['arabensis', 'humilis', 'nova'])
  })

  it('offers the common names first and the waiting ones last, and no substrate or seagrass in the lagoon', () => {
    const offered = (survey: 'coral' | 'lagoon', category = '') =>
      nameOptions(catalog, category, survey).map((option) => option.value)
    expect(offered('coral', 'Stony corals')).toEqual(['Acropora', 'Echinopora', 'Porites', 'Stylophora'])
    expect(offered('coral', 'Substrate')).toEqual(['Rock', 'Sand'])
    expect(offered('coral').slice(-1)).toEqual(['Testus'])
    expect(offered('lagoon')).not.toContain('Sand')
    expect(offered('lagoon')).not.toContain('Halophila')
  })

  it('brings the category and the usual form, and clears what the new name cannot have', () => {
    const row = values(null, { color: 'Brown', condition: 'sick' })
    setName(row, catalog.nameById.get(13)!, catalog, 'coral')
    expect(row).toMatchObject({ category: 'Stony corals', form: 'branching', color: 'Brown' })
    setName(row, catalog.nameById.get(1)!, catalog, 'coral')
    // Acropora grows in several forms: the diver picks
    expect(row.form).toBe('')
    Object.assign(row, { size: 'M', pctLiving: 0, species: 'humilis' })
    const said = setName(row, catalog.nameById.get(7)!, catalog, 'coral')
    expect(row).toMatchObject({ category: 'Substrate', size: '', pctLiving: null, species: '', color: '', condition: '' })
    expect(said[0]).toContain('Size M, % Living 0, Species humilis')
  })

  it('clears a name that is not of the new category, and keeps one that waits', () => {
    const row = coral(1, { species: 'humilis' })
    expect(setCategory(row, 'Soft corals', catalog, 'coral').join(' ')).toContain('Acropora is not on the Soft corals list')
    expect(row).toMatchObject({ typeId: null, species: '', pctLiving: null, size: 'L' })
    const waiting = values(11)
    setCategory(waiting, 'Algae', catalog, 'coral')
    expect(waiting.typeId).toBe(11)
  })

  it('asks for size and % living only where the category has them', () => {
    expect(coralGaps(values(1))).toEqual(['Size', '% Living'])
    expect(coralGaps(values(4))).toEqual(['Size'])
    expect(coralGaps(values(7))).toEqual([])
    expect(coralGaps(values(null))).toEqual(['Category', 'Observation'])
    expect(coralGaps(coral(1, { pctLiving: 0 }))).toEqual([])
    expect(hasField('Others', 'size', 'coral')).toBe(false)
    expect(hasField('Others', 'size', 'lagoon')).toBe(true)
  })

  it('goes to the database and back unchanged', () => {
    const row = coral(1, {
      species: 'nova',
      speciesPending: true,
      form: 'branching',
      color: 'Brown',
      bleached: true,
      remark: 'r',
    })
    expect(readCoralValues(coralColumns(row, catalog), catalog, 'r')).toEqual(row)
  })
})

let key = 0
const tapeRow = (from: number, to: number | null, more: CoralValues = values(7)): CoralRow => ({
  ...more,
  key: ++key,
  from,
  to,
  group: null,
  stored: null,
  savedSignature: '',
  said: [],
  saidAt: 0,
})
const transect = (rows: CoralRow[], more: Partial<CoralTransect> = {}): CoralTransect => ({
  id: 1,
  date: '2027-01-05',
  siteId: 'NR-5',
  depth: 5,
  number: 3,
  samplerId: 1,
  notes: '',
  isTest: false,
  createdBy: 'u',
  finished: false,
  rows,
  ...more,
})

describe('the tape', () => {
  it('reads a typed distance to the cm, with a comma or a point', () => {
    expect(readMetres(' 4,81 ')).toBe(4.81)
    expect(readMetres('4.8100000001')).toBe(4.81)
    expect(readMetres('.5')).toBe(0.5)
    expect(readMetres('4m')).toBeNaN()
    expect(readMetres('-1')).toBeNaN()
  })

  it('keeps the rows one after the other', () => {
    const rows = [tapeRow(0, 1), tapeRow(1, 2), tapeRow(2, 3)]
    expect(setTo(rows, 0, 1.5)).toBe('')
    expect(rows[1].from).toBe(1.5)
    expect(setFrom(rows, 2, 1.75)).toBe('')
    expect(rows[1].to).toBe(1.75)
    expect(setTo(rows, 0, 1.75)).toContain('swallow')
    expect(setTo(rows, 1, 1.5)).toContain('more than')
    expect(setFrom(rows, 1, 0)).toContain('more than')
    expect(setFrom(rows, 1, 1.75)).toContain('less than')
    expect(rows.map((row) => [row.from, row.to])).toEqual([
      [0, 1.5],
      [1.5, 1.75],
      [1.75, 3],
    ])
  })

  it('is 10 m long from its start, wherever that is', () => {
    const rows = [tapeRow(1, 6), tapeRow(6, null)]
    expect(setTo(rows, 1, 11.01)).toContain('capped')
    expect(setTo(rows, 1, 11)).toBe('')
    expect(lengthReached(rows)).toBe(10)
    expect(setFrom(rows, 0, 0.5)).toContain('longer than')
    rows.push(tapeRow(11, null))
    expect(lengthReached(rows)).toBe(10)
  })

  it('gives the stretch of a deleted row to the next one', () => {
    const rows = [tapeRow(0, 1), tapeRow(1, 2), tapeRow(2, 3)]
    removeRow(rows, 1)
    expect(rows.map((row) => [row.from, row.to])).toEqual([
      [0, 1],
      [1, 3],
    ])
  })
})

describe('joined rows', () => {
  const join = (...rows: CoralValues[]) =>
    joinProblem(
      rows.map((row) => tapeRow(0, 1, row)),
      catalog,
    )
  it('follow the table of the interface document', () => {
    expect(join(coral(1), coral(1))).toBe('')
    expect(join(coral(1), coral(5))).toBe('')
    expect(join(coral(13), coral(5), coral(5))).toBe('')
    expect(join(coral(2), coral(6))).toBe('')
    expect(join(coral(2), coral(13), coral(6))).toContain('Mixed live genera')
    expect(join(coral(1), coral(6))).toContain('massive')
    expect(join(coral(2), coral(5))).toContain('branching')
    expect(join(coral(5), coral(6))).toContain("can't be joined")
    expect(join(coral(5), coral(5))).toBe('')
    expect(join(coral(3), coral(5))).toBe('')
    expect(join(coral(3), coral(6))).toBe('')
    expect(join(coral(1), coral(1, { size: 'M' }))).toContain("Sizes don't match")
    expect(join(coral(1), coral(1, { size: '' }))).toContain('size set')
    expect(join(coral(1))).toContain('at least 2')
  })

  it('keep the smallest group, and a group of one is no group', () => {
    const rows = [1, 2, 3, 4, 5].map((at) => tapeRow(at - 1, at, coral(1)))
    joinRows(rows, [rows[0], rows[1]])
    joinRows(rows, [rows[2], rows[3]])
    expect(rows.map((row) => row.group)).toEqual([1, 1, 2, 2, null])
    joinRows(rows, [rows[1], rows[2], rows[4]])
    expect(rows.map((row) => row.group)).toEqual([1, 1, 1, 1, 1])
    leaveGroup(rows, rows[0])
    expect(rows[0].group).toBeNull()
    removeRow(rows, 4)
    removeRow(rows, 3)
    expect(rows.map((row) => row.group)).toEqual([null, 1, 1])
    expect(leaveGroup(rows, rows[1])).toContain('the group was removed')
    expect(rows.map((row) => row.group)).toEqual([null, null, null])
  })

  it('lose a row that is no coral of their kind any more', () => {
    const rows = [tapeRow(0, 1, coral(1)), tapeRow(1, 2, coral(1)), tapeRow(2, 3, coral(5))]
    joinRows(rows, rows)
    setName(rows[1], catalog.nameById.get(7)!, catalog, 'coral')
    expect(recheckGroup(rows, rows[1], catalog)).toContain('it is Sand now, not a coral')
    expect(rows.map((row) => row.group)).toEqual([1, null, 1])
  })
})

describe('finishing a transect', () => {
  it('lists what is open, with its row', () => {
    const problems = coralProblems(transect([tapeRow(0, 2, values(1)), tapeRow(2, null)], { samplerId: null }), catalog)
    expect(problems.map((problem) => problem.text)).toEqual([
      'No sampler',
      'Row #1 (0.00-2.00 m, Acropora): no Size, no % Living',
      'Row #2 (2.00-? m, Sand): no To',
      'The transect reaches 2.00 m - it should be 10.00 m',
    ])
    expect(problems[1].row).toBe(0)
  })

  it('has a status for the diver, and a waiting name is no fault', () => {
    const rows = [tapeRow(0, 9), tapeRow(9, 10, values(11, { size: 'S' }))]
    const done = transect(rows, { finished: true })
    expect(coralStatus(done, catalog).text).toBe('✓ Finished')
    expect(coralStatus({ ...done, finished: false }, catalog).text).toBe('Press Finish')
    expect(coralStatus({ ...done, samplerId: null }, catalog).text).toBe('Finished - 1 open')
    expect(coralStatus(transect([tapeRow(0, 9)]), catalog).text).toBe('Incomplete')
    expect(coralWaiting(rows, catalog)).toEqual(['Testus (new name, row #2)'])
  })

  it('counts the transects of a site per year, in the order of entry', () => {
    const rows = [
      { survey_date: '2026-09-01', transect_number: 40 },
      { survey_date: '2027-03-01', transect_number: 2 },
      { survey_date: '2027-01-01', transect_number: null },
    ]
    expect(nextCoralNumber(rows, '2027')).toBe(3)
    expect(nextCoralNumber(rows, '2028')).toBe(1)
    expect(coralLabel(transect([]))).toBe('NR5-2027-3')
  })

  it('counts practice at a real site apart, so it takes no real number', () => {
    const rows = [
      { survey_date: '2027-03-01', transect_number: 2 },
      { survey_date: '2027-03-01', transect_number: -1 },
    ]
    expect(nextCoralNumber(rows, '2027', true)).toBe(-2)
    expect(nextCoralNumber(rows, '2027')).toBe(3)
    const stored = { transect_id: 1, survey_date: '2027-03-01', site_id: 'NR-5', transect_number: -2, is_test: 1 }
    expect(coralLabel(readCoralTransect(stored))).toBe('NR5-2027-2-TEST')
    expect(coralLabel(readCoralTransect({ ...stored, site_id: 'TEST', transect_number: 4 }))).toBe('TEST-2027-4')
  })
})

describe('the row of a name', () => {
  it('shows the name of the list', () => expect(nameOf(values(1), catalog)).toBe('Acropora'))
})
