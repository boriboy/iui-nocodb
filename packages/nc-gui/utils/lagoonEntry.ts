import type { CoralCatalog, CoralValues } from './coralNames'
import { coralGaps, isOn, isWaitingName, nameOf } from './coralNames'

type Row = Record<string, any>

export interface LagoonObservation extends CoralValues {
  key: number
  /** null = not counted, which only an alga (or an Others) may be */
  count: number | null
  isCountTouched: boolean
  stored: string | null
  savedSignature: string
  said: string[]
  saidAt: number
}

export type Substrate = 'br' | 'rock' | 'grv' | 'sand'

export interface LagoonQuadrat {
  /** null until something is entered: opening a cell stores nothing */
  id: number | null
  x: number
  y: number
  date: string
  samplerId: number | null
  substrate: Record<Substrate, number | null>
  notes: string
  observations: LagoonObservation[]
}

export interface LagoonSurvey {
  id: number
  date: string
  notes: string
  isDone: boolean
  isStatusByHand: boolean
  isTest: boolean
  createdBy: string
  samplersByX: Record<string, number>
}

export const LAGOON_SITE = { id: 'NR-LAGOON-2', depth: 2 }
export const LAGOON_X = [0, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400]
export const LAGOON_Y = [10, 15, 20, 25, 30, 35]
export const LAGOON_QUADRATS = LAGOON_X.length * LAGOON_Y.length

/** From the shore outward */
export const SUBSTRATES: { key: Substrate; label: string; short: string }[] = [
  { key: 'br', label: 'BR (Beach Rock)', short: 'BR' },
  { key: 'rock', label: 'Rock', short: 'Rock' },
  { key: 'grv', label: 'GRV (gravel)', short: 'GRV' },
  { key: 'sand', label: 'Sand', short: 'Sand' },
]

export const quadratKey = (x: number, y: number) => `${x},${y}`
export const quadratNumber = (x: number, y: number) => 6 * (x / 25) + (y - 10) / 5 + 1
export const quadratCode = (date: string, x: number, y: number, isTest: boolean) =>
  `Lagoon-${date.slice(0, 4)}-Q${quadratNumber(x, y)}${isTest ? '-TEST' : ''}`

export const substrateTotal = (quadrat: Pick<LagoonQuadrat, 'substrate'>) =>
  SUBSTRATES.reduce((sum, { key }) => sum + (quadrat.substrate[key] ?? 0), 0)

/** Returns false, and changes nothing, when the four would add up to more than 100% */
export function setSubstrate(quadrat: LagoonQuadrat, key: Substrate, value: number) {
  if (substrateTotal(quadrat) - (quadrat.substrate[key] ?? 0) + value > 100) return false
  quadrat.substrate[key] = value
  return true
}
/** Sand, the last of the four, takes what is missing */
export function fillLastTo100(quadrat: LagoonQuadrat) {
  quadrat.substrate.sand = 100 - (substrateTotal(quadrat) - (quadrat.substrate.sand ?? 0))
}

/** A card added by mistake and left as it was */
export const isEmptyObservation = (row: LagoonObservation) =>
  !row.category &&
  !row.typeId &&
  !row.species &&
  !row.size &&
  row.pctLiving === null &&
  !row.form &&
  !row.color &&
  !row.algaeType &&
  !row.condition &&
  !row.bleached &&
  !row.remark.trim() &&
  !row.isCountTouched

export const quadratHasData = (quadrat: LagoonQuadrat) =>
  quadrat.observations.some((row) => !isEmptyObservation(row)) ||
  SUBSTRATES.some(({ key }) => quadrat.substrate[key] !== null) ||
  !!quadrat.notes.trim()

const isCountNeeded = (row: CoralValues) => ['Stony corals', 'Soft corals', 'Dead corals'].includes(row.category)
export function lagoonGaps(row: LagoonObservation) {
  const gaps = coralGaps(row)
  if (isCountNeeded(row) && row.count === null) gaps.push('Count')
  return gaps
}

/** A count is a whole number of 1 or more. Only an alga can be left without one: "not counted" is not a count of 1. */
export function parseLagoonCount(typed: string): number | null | undefined {
  const text = typed.trim()
  if (!text) return null
  const count = Number(text)
  return /^\d+$/.test(text) && count >= 1 && count <= 32767 ? count : undefined
}
/** A new observation is one coral; an alga starts as not counted */
export function followCategory(row: LagoonObservation) {
  if (!row.isCountTouched) row.count = row.category === 'Algae' ? null : 1
}

export function quadratProblems(quadrat: LagoonQuadrat, catalog: CoralCatalog) {
  const problems: string[] = []
  const total = substrateTotal(quadrat)
  if (total !== 100) problems.push(`Substrate adds up to ${total}%, not 100%`)
  quadrat.observations.forEach((row, index) => {
    if (isEmptyObservation(row)) return
    const name = nameOf(row, catalog)
    const gaps = lagoonGaps(row)
    if (!row.category && !name) problems.push(`Observation ${index + 1}: no observation picked`)
    else if (gaps.length) problems.push(`Observation ${index + 1}${name ? ` (${name})` : ''}: no ${gaps.join(', no ')}`)
  })
  return problems
}

export function quadratWaiting(quadrat: LagoonQuadrat, catalog: CoralCatalog) {
  return quadrat.observations.flatMap((row, index) => {
    const name = nameOf(row, catalog)
    const what = isWaitingName(row, catalog) ? `new name "${name}"` : row.speciesPending ? `species "${row.species}"` : ''
    return what ? [`Observation ${index + 1} (${name}): ${what} waits for approval by the NMP representative / specialist`] : []
  })
}

/** What a quadrat holds, in words: asked before it is deleted */
export function quadratHolds(quadrat: LagoonQuadrat, catalog: CoralCatalog) {
  const set = SUBSTRATES.filter(({ key }) => quadrat.substrate[key] !== null)
  const rows = quadrat.observations.filter((row) => !isEmptyObservation(row))
  const names = rows
    .slice(0, 8)
    .map(
      (row) =>
        (nameOf(row, catalog) || row.category || 'nothing picked') +
        (row.count !== null && row.count > 1 ? ` ×${row.count}` : ''),
    )
  return [
    set.length
      ? `Substrate: ${set.map(({ key, short }) => `${short} ${quadrat.substrate[key]}%`).join(', ')} (total ${substrateTotal(
          quadrat,
        )}%)`
      : 'Substrate: not entered',
    rows.length
      ? `${rows.length} observation${rows.length === 1 ? '' : 's'}: ${names.join(', ')}${
          rows.length > 8 ? ` and ${rows.length - 8} more` : ''
        }`
      : 'No observations',
    ...(quadrat.notes.trim() ? [`Quadrat notes: ${quadrat.notes.trim()}`] : []),
  ]
}

/** Done by itself at 102 quadrats, and back when it falls under; a status set by hand is left as it is */
export const followQuadrats = (survey: LagoonSurvey, filled: number) =>
  survey.isStatusByHand ? survey.isDone : filled >= LAGOON_QUADRATS

export const lagoonSignature = (row: LagoonObservation, index: number) =>
  JSON.stringify([
    index,
    row.count,
    row.category,
    row.typeId,
    row.species,
    row.speciesPending,
    row.size,
    row.pctLiving,
    row.form,
    row.color,
    row.algaeType,
    row.condition,
    row.bleached,
    row.remark,
  ])

export function readLagoonSurvey(row: Row): LagoonSurvey {
  const samplers = typeof row.samplers_by_x === 'string' ? JSON.parse(row.samplers_by_x || '{}') : row.samplers_by_x
  return {
    id: Number(row.transect_id),
    date: String(row.survey_date ?? '').slice(0, 10),
    notes: row.notes ?? '',
    isDone: row.status === 'COMPLETE',
    isStatusByHand: isOn(row.status_by_hand),
    isTest: isOn(row.is_test),
    createdBy: row.created_by ?? '',
    samplersByX: samplers ?? {},
  }
}
