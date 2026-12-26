import { describe, expect, it } from 'vitest'
import {
  countWaitingFish,
  emptyFishFilters,
  filterFishColumns,
  filtersForLevel,
  fishColumnType,
  fishColumnValues,
  fishQueryColumns,
  queryFishData,
} from '../utils/fishQuery'
import type { FishQueryData, FishQueryFilters } from '../utils/fishQuery'

const filters: FishQueryFilters = emptyFishFilters()

const data: FishQueryData = {
  transects: [
    {
      transect_code: 'belt-1',
      method: 'belt_transect',
      site: 'IUI-10',
      location: 'IUI',
      depth_m: 10,
      survey_year: 2024,
      sampler: 'A',
      transient_area_m2: 100,
      cryptic_area_m2: 50,
    },
    {
      transect_code: 'box-1',
      method: 'box_7m2_10min',
      site: 'IUI-10',
      location: 'IUI',
      depth_m: 10,
      survey_year: 2024,
      sampler: 'A',
    },
  ],
  observations: [
    {
      transect_code: 'belt-1',
      species: 'Fish',
      family: 'F',
      sampler: 'A',
      fish_count: 12,
      transient_cryptic: 'T',
      area_m2: 100,
      note: 'Field remark',
    },
    {
      transect_code: 'belt-1',
      species: 'New fish',
      species_status: 'pending',
      sampler: 'B',
      fish_count: 5,
      transient_cryptic: 'C',
      qc_flag: 1,
      qc_note: 'Check',
    },
    { transect_code: 'box-1', species: 'Fish', family: 'F', sampler: 'A', fish_count: 3 },
  ],
  coral: [{ transect_code: 'belt-1', occupancy: 'with_fish', colonies: 2, sampler: 'A', area_m2: 50 }],
  species: [],
}

describe('fish data query', () => {
  it('keeps survey methods separate and excludes waiting names from counts', () => {
    const rows = queryFishData(data, filters, 'survey')
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row['Survey method'] === 'Belt transect')).toMatchObject({
      'Observation rows': 2,
      'Fish counted': 12,
      'Corals with fish': 2,
      'Flagged rows': 1,
    })
    expect(rows.find((row) => row['Survey method'] === 'Old method (box)')).toMatchObject({
      'Fish counted': 3,
      'Transient fish': null,
      'Cryptic fish': null,
    })
  })

  it('shows pending names and filters by the observation sampler and flag', () => {
    const rows = queryFishData(data, { ...filters, sampler: 'B' }, 'observation')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ Species: 'New fish (waiting for approval)', Flag: 'Check', Count: 5 })
    expect(queryFishData(data, { ...filters, sampler: 'B', excludeFlagged: true }, 'observation')).toHaveLength(0)
  })

  it('derives density from the pass area and filters species by note', () => {
    const rows = queryFishData(data, { ...filters, species: 'remark' }, 'observation')
    expect(rows).toHaveLength(1)
    const transect = queryFishData(data, filters, 'transect').find((row) => row['Transect ID'] === 'belt-1')
    expect(transect).toMatchObject({ 'Transient per m2': 0.12, 'Cryptic per m2': 0 })
  })

  it('shows and searches historical Other observations without a species record', () => {
    const withOther: FishQueryData = {
      ...data,
      observations: [...data.observations, { transect_code: 'box-1', species: null, id_level: 'other', fish_count: 2 }],
    }
    const rows = queryFishData(withOther, { ...filters, species: 'other' }, 'observation')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ Species: 'Other', Count: 2 })
  })
})

describe('filters a view does not show', () => {
  it('do not narrow it', () => {
    const active = { ...filters, sites: ['IUI-10'], family: 'F', species: 'Fish', parts: ['T'] }
    expect(filtersForLevel(active, 'coral')).toEqual({ ...filters, sites: ['IUI-10'] })
    expect(filtersForLevel(active, 'species')).toEqual({ ...filters, family: 'F', species: 'Fish' })
    expect(filtersForLevel(active, 'survey')).toBe(active)
  })
})

describe('the menus on the column headings', () => {
  const rows = [
    { Species: 'Fish', Count: 12, Date: '2024-08-01' },
    { Species: '', Count: 0, Date: '2025-08-01' },
    { Species: 'Other', Count: null, Date: '' },
  ]

  it('filter by values, blank included, and by ranges that a blank never meets', () => {
    expect(filterFishColumns(rows, {})).toBe(rows)
    expect(filterFishColumns(rows, { Species: { values: ['', 'Fish'] } })).toEqual([rows[0], rows[1]])
    expect(filterFishColumns(rows, { Count: { min: 0 } })).toEqual([rows[0], rows[1]])
    expect(filterFishColumns(rows, { Count: { max: 5 } })).toEqual([rows[1]])
    expect(filterFishColumns(rows, { Date: { from: '2024-08-01', to: '2024-12-31' } })).toEqual([rows[0]])
    expect(filterFishColumns(rows, { Date: { from: '2024-01-01' }, Species: { values: ['Fish', 'Other'] } })).toEqual([rows[0]])
  })

  it('offer each value once, blank last, and keep a ticked value that the other filters leave out', () => {
    expect(fishColumnValues([{ A: 'T10' }, { A: '' }, { A: 'T2' }, { A: 'T2' }], 'A', ['T1'])).toEqual(['T1', 'T2', 'T10', ''])
  })

  it('stay with their view', () => {
    const active = { ...filters, columns: { ...filters.columns, species: { Family: { values: ['F'] } } } }
    expect(filtersForLevel(active, 'species').columns).toBe(active.columns)
    expect(filtersForLevel(active, 'coral').columns).toBe(active.columns)
  })

  it('give a range to every column that holds numbers', () => {
    const all = queryFishData(data, filters, 'transect')
    for (const column of fishQueryColumns.transect) {
      if (all.some((row) => typeof row[column] === 'number')) expect(fishColumnType(column), column).toBe('number')
    }
  })

  it('leave the waiting fish of hidden surveys out of the totals line', () => {
    const shown = queryFishData(data, filters, 'survey')
    expect(countWaitingFish(data, filters, 'survey', null, shown)).toBe(5)
    const box = filterFishColumns(shown, { 'Survey method': { values: ['Old method (box)'] } })
    expect(box).toHaveLength(1)
    expect(countWaitingFish(data, filters, 'survey', null, box)).toBe(0)
  })
})
