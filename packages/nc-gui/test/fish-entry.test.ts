import { describe, expect, it } from 'vitest'
import {
  buildFishCatalog,
  fishBoxOptions,
  fishRowGap,
  fishRowPayload,
  fishRowSignature,
  fishSpeciesFormProblem,
  fishSpeciesPayload,
  fishTransectCode,
  fishTransectProblems,
  fishTransectStatus,
  nextFishRowOrder,
  nextFishTransectNo,
  parseFishCount,
  readFishTransect,
  resolveFish,
} from '../utils/fishEntry'
import type { FishSpeciesForm } from '../utils/fishEntry'

const catalog = buildFishCatalog(
  [
    { species_id: 1, species: 'Chromis viridis', hebrew_name: 'כרומית', family_id: 1, entry_level: 'species', status: 'active' },
    {
      species_id: 2,
      species: 'Scarus ferrugineus',
      hebrew_name: 'תוכינון חלוד',
      family_id: 2,
      entry_level: 'species',
      status: 'active',
    },
    {
      species_id: 3,
      species: 'Scarus fuscopurpureus',
      hebrew_name: 'תוכינון חלוד',
      family_id: 2,
      entry_level: 'species',
      status: 'active',
    },
    {
      species_id: 4,
      species: 'Paracirrhites arcatus',
      hebrew_name: 'NA',
      family_id: 1,
      entry_level: 'species',
      status: 'active',
    },
    { species_id: 5, species: 'Testus piscis', entry_level: 'species', status: 'pending' },
    {
      species_id: 6,
      species: 'Other Scaridae family (unidentified species)',
      family_id: 2,
      entry_level: 'family_group',
      status: 'active',
    },
  ],
  [
    { family_id: 1, family: 'Pomacentridae' },
    { family_id: 2, family: 'Scaridae' },
    { family_id: 3, family: 'Corals' },
  ],
)

const transectRow = {
  transect_id: 7,
  transect_code: 'NR5-2026-T13',
  site_id: 'NR-5',
  survey_date: '2026-12-26',
  sampler_id: 9,
  status: 'COMPLETE',
  transient_area_m2: '100.00',
  cryptic_area_m2: '50.00',
}
let key = 0
const read = (observations: any[], corals: any[] = [], transect: any = transectRow) =>
  readFishTransect(transect, observations, corals, catalog, () => ++key)
const observation = (values: object) => ({ observation_id: 1, pass: 'T', life_stage: 'A', source_row: '7-T-1-a', ...values })

describe('the Fish box', () => {
  it('finds a list entry by its name in any capitals, its Hebrew name or its family', () => {
    expect(resolveFish(' chromis  VIRIDIS ', 'T', catalog).fish).toEqual({ kind: 'listed', speciesId: 1 })
    expect(resolveFish('כרומית', 'T', catalog).fish).toEqual({ kind: 'listed', speciesId: 1 })
    expect(resolveFish('scaridae', 'T', catalog).fish).toEqual({ kind: 'family', familyId: 2 })
  })

  it('does not guess between two species that share a Hebrew name', () => {
    const { fish, hint } = resolveFish('תוכינון חלוד', 'T', catalog)
    expect(fish).toBeNull()
    expect(hint).toContain('Scarus ferrugineus and Scarus fuscopurpureus')
    expect(fishBoxOptions(catalog, 'T').map((option) => option.value)).not.toContain('תוכינון חלוד')
    expect(resolveFish('NA', 'T', catalog).fish).toEqual({ kind: 'proposed', name: 'NA' })
  })

  it('holds an unknown name as proposed, one name whatever its capitals', () => {
    expect(resolveFish('Novus piscis', 'T', catalog).fish).toEqual({ kind: 'proposed', name: 'Novus piscis' })
    expect(resolveFish('TESTUS PISCIS', 'T', catalog).fish).toEqual({ kind: 'proposed', name: 'Testus piscis' })
  })

  it('takes coral counts on the cryptic part only', () => {
    expect(resolveFish('Corals with fish', 'C', catalog).fish).toEqual({ kind: 'coral', occupancy: 'with_fish' })
    expect(resolveFish('Corals with fish', 'T', catalog).fish).toBeNull()
    expect(fishBoxOptions(catalog, 'T').some((option) => option.value.startsWith('Corals'))).toBe(false)
    expect(resolveFish('Corals', 'C', catalog).fish).toEqual({ kind: 'proposed', name: 'Corals' })
  })
})

it('counts are whole numbers from 1, up to 6 digits', () => {
  expect(['1', '999999', '0', '-3', '2.5', '1e1', '', '1000000'].map(parseFishCount)).toEqual([1, 999999, ...Array(6).fill(null)])
})

describe('stored rows', () => {
  it('keeps a row that is not complete out of the views, and an empty row out of the database', () => {
    const [noCount, noFish] = read([
      observation({ species_id: 1, count: '0.0000', source_row: '7-T-1-a' }),
      observation({ species_id: null, count: '4.0000', source_row: '7-T-2-a' }),
    ]).parts.T.rows
    expect([noCount, noFish].map(fishRowGap)).toEqual(['count', 'name'])
    expect(fishRowPayload(noCount, 'T', 100, catalog, 1).values).toMatchObject({ count: 0, is_complete: false })
    expect(fishRowPayload(noFish, 'T', 100, catalog, null).values).toMatchObject({
      species_id: null,
      count: 4,
      is_complete: false,
    })
    expect(fishRowSignature({ ...noFish, count: null, note: 'only a note' }, 100)).toBe('')
  })

  it('stores a coral count apart from the fish, with the cryptic area', () => {
    const transect = read([], [{ occupancy_id: 3, occupancy: 'with_fish', colonies: 12, source_row: '7-C-1-a' }])
    const payload = fishRowPayload(transect.parts.C.rows[0], 'C', transect.parts.C.area, catalog, null)
    expect(payload).toEqual({ table: 'coral', values: { occupancy: 'with_fish', colonies: 12, area_m2: 50, note: null } })
  })

  it('takes the level of a row from its list entry', () => {
    const [row] = read([observation({ species_id: 6, count: 2 })]).parts.T.rows
    expect(fishRowPayload(row, 'T', 100, catalog, 6).values).toMatchObject({
      family_id: 2,
      id_level: 'family',
      is_complete: true,
    })
  })

  it('keeps the order of entry when the clock goes back', () => {
    const transect = read([observation({ species_id: 1, count: 1, source_row: '7-T-1700000000000-z' })])
    expect(nextFishRowOrder(transect, 'T', 5, 'a')).toBe('7-T-1700000000001-a')
  })
})

describe('the transect', () => {
  it('lists what is missing, and says so after Finish anyway', () => {
    const transect = read([observation({ species_id: 1, count: 0 })], [], { ...transectRow, sampler_id: null })
    expect(fishTransectProblems(transect, catalog).map((problem) => problem.text)).toEqual([
      'No sampler',
      'Transient, row #1: Chromis viridis - no count',
      'The Cryptic part has no rows',
    ])
    expect(fishTransectStatus(transect, catalog).text).toBe('Finished - 3 open')
  })

  it('numbers real and practice transects of the belt method apart', () => {
    const row = { method_id: 1, survey_date: '2026-08-16', is_test: 0 }
    const rows = [
      { ...row, transect_no: 12 },
      { ...row, transect_no: 40, is_test: 1 },
      { ...row, transect_no: 28, method_id: 2 },
      { ...row, transect_no: 30, survey_date: '2025-08-16' },
    ]
    expect(nextFishTransectNo(rows, 1, '2026', false)).toBe(13)
    expect(nextFishTransectNo(rows, 1, '2026', true)).toBe(41)
    expect(nextFishTransectNo([], 1, '2027', false)).toBe(1)
    expect(fishTransectCode('NR-5', '2026', 13)).toBe('NR5-2026-T13')
    expect(fishTransectCode('NR-5', '2026', 1, true)).toBe('NR5-2026-T1-TEST')
  })
})

describe('approval', () => {
  const form: FishSpeciesForm = {
    family: 'Scaridae',
    familyHebrew: '',
    he: 'NA',
    fishbase: 'NA',
    tc: 'T',
    habitat: 'NA',
    schooling: 'Pair',
    diet: 'HD',
    level: 'species',
  }

  it('asks for the whole record: NA is an answer, blank is not', () => {
    expect(fishSpeciesFormProblem(form, catalog, true)).toBe('')
    expect(fishSpeciesFormProblem({ ...form, tc: '', diet: '' }, catalog, true)).toContain('Diet, Transient/Cryptic')
    expect(fishSpeciesFormProblem({ ...form, tc: '', level: 'family_group' }, catalog, true)).toBe('')
    expect(fishSpeciesFormProblem({ ...form, fishbase: '12a' }, catalog, true)).toContain('digits only')
    expect(fishSpeciesFormProblem({ ...form, family: 'Dasyatidae' }, catalog, true)).toContain('Hebrew name of the new family')
  })

  it('stores NA and blank as two different answers', () => {
    expect(fishSpeciesPayload({ ...form, diet: '' }, 2)).toMatchObject({ habitat: 'NA', diet: null, fishbase_id: null })
  })
})
