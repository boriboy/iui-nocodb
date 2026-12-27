import { describe, expect, it } from 'vitest'
import { buildCoralCatalog, emptyCoralValues } from '../utils/coralNames'
import {
  fillLastTo100,
  followCategory,
  followQuadrats,
  isEmptyObservation,
  lagoonGaps,
  parseLagoonCount,
  quadratCode,
  quadratHasData,
  quadratHolds,
  quadratNumber,
  quadratProblems,
  setSubstrate,
  substrateTotal,
} from '../utils/lagoonEntry'
import type { LagoonObservation, LagoonQuadrat, LagoonSurvey } from '../utils/lagoonEntry'

const active = { is_common: 0, status: 'active' }
const catalog = buildCoralCatalog({
  types: [
    { type_id: 1, observation_name: 'Acropora', category_id: 1, ...active },
    { type_id: 9, observation_name: 'Algae', category_id: 2, ...active },
  ],
  species: [],
  categories: [
    { category_id: 1, category_name: 'Stony corals' },
    { category_id: 2, category_name: 'Algae' },
  ],
  typeForms: [],
  forms: [],
  colors: [],
  algaeTypes: [],
  conditions: [],
})
let key = 0
const observation = (more: Partial<LagoonObservation> = {}): LagoonObservation => ({
  ...emptyCoralValues(),
  key: ++key,
  count: 1,
  isCountTouched: false,
  stored: null,
  savedSignature: '',
  said: [],
  saidAt: 0,
  ...more,
})
const quadrat = (more: Partial<LagoonQuadrat> = {}): LagoonQuadrat => ({
  id: null,
  x: 25,
  y: 10,
  date: '2027-05-01',
  samplerId: null,
  substrate: { br: null, rock: null, grv: null, sand: null },
  notes: '',
  observations: [],
  ...more,
})

describe('a lagoon quadrat', () => {
  it('has the number and the id of its place in the grid', () => {
    expect([quadratNumber(0, 10), quadratNumber(0, 35), quadratNumber(25, 10), quadratNumber(400, 35)]).toEqual([1, 6, 7, 102])
    expect(quadratCode('2027-05-01', 400, 35, false)).toBe('Lagoon-2027-Q102')
  })

  it('never goes over 100% and can be filled up', () => {
    const entry = quadrat()
    expect(setSubstrate(entry, 'rock', 70)).toBe(true)
    expect(setSubstrate(entry, 'br', 40)).toBe(false)
    expect(entry.substrate.br).toBeNull()
    expect(setSubstrate(entry, 'rock', 60)).toBe(true)
    fillLastTo100(entry)
    expect(entry.substrate).toEqual({ br: null, rock: 60, grv: null, sand: 40 })
    expect(substrateTotal(entry)).toBe(100)
  })

  it('counts corals, and an alga may stay not counted', () => {
    const alga = observation({ typeId: 9, category: 'Algae' })
    followCategory(alga)
    expect(alga.count).toBeNull()
    expect(lagoonGaps(alga)).toEqual([])
    const stony = observation({
      typeId: 1,
      category: 'Stony corals',
      size: 'L',
      pctLiving: 90,
      count: null,
      isCountTouched: true,
    })
    expect(lagoonGaps(stony)).toEqual(['Count'])
    expect([
      parseLagoonCount('12'),
      parseLagoonCount(''),
      parseLagoonCount('0'),
      parseLagoonCount('-2'),
      parseLagoonCount('1.5'),
    ]).toEqual([12, null, undefined, undefined, undefined])
  })

  it('is not complete with a wrong total or a missing field, and an untouched card does not count', () => {
    const entry = quadrat({ observations: [observation(), observation({ typeId: 1, category: 'Stony corals' })] })
    expect(isEmptyObservation(entry.observations[0])).toBe(true)
    expect(quadratProblems(entry, catalog)).toEqual([
      'Substrate adds up to 0%, not 100%',
      'Observation 2 (Acropora): no Size, no % Living',
    ])
    expect(quadratHasData(quadrat({ observations: [observation()] }))).toBe(false)
    expect(quadratHasData(quadrat({ notes: 'x' }))).toBe(true)
    expect(quadratHolds(entry, catalog)).toEqual(['Substrate: not entered', '1 observation: Acropora'])
  })

  it('makes the survey done at 102, unless a person set the status', () => {
    const survey = { isDone: false, isStatusByHand: false } as LagoonSurvey
    expect(followQuadrats(survey, 102)).toBe(true)
    expect(followQuadrats({ ...survey, isDone: true }, 101)).toBe(false)
    expect(followQuadrats({ ...survey, isDone: true, isStatusByHand: true }, 3)).toBe(true)
  })
})
