import type { CoralCatalog, CoralValues } from './coralNames'
import { coralGaps, isOn, isWaitingName, nameOf } from './coralNames'

type Row = Record<string, any>

export interface CoralRow extends CoralValues {
  key: number
  from: number
  to: number | null
  /** The split colony it belongs to: 1, 2 ... inside its transect */
  group: number | null
  /** The id of its row in the database, once it is there */
  stored: string | null
  savedSignature: string
  /** What the page itself changed on the row, said once */
  said: string[]
  saidAt: number
}

export interface CoralTransect {
  id: number
  date: string
  siteId: string
  depth: number | null
  number: number | null
  samplerId: number | null
  notes: string
  isTest: boolean
  createdBy: string
  finished: boolean
  rows: CoralRow[]
}

export interface CoralProblem {
  text: string
  row?: number
  field?: 'date' | 'site' | 'sampler'
}

/** The tape is 10 m long, from wherever its first row starts */
export const TAPE_METRES = 10
const HALF_CM = 0.005
const NO_LENGTH = 'length (To is not after From)'

export const toCm = (metres: number) => Math.round(metres * 100) / 100
export const metres = (value: number | null) => (value === null ? '?' : value.toFixed(2))

/** A typed distance: a comma is a decimal point, and it is rounded to the cm. NaN when it is not a distance. */
export function readMetres(typed: string) {
  const text = typed.trim().replace(',', '.')
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? toCm(Number(text)) : Number.NaN
}

export const tapeStart = (rows: CoralRow[]) => rows[0]?.from ?? 0
export const tapeEnd = (rows: CoralRow[]) => toCm(tapeStart(rows) + TAPE_METRES)
/** The furthest To so far, minus the start: a new row, whose To is still empty, does not shorten it */
export function lengthReached(rows: CoralRow[]) {
  const ends = rows.flatMap((row) => (row.to === null ? [] : [row.to]))
  return ends.length ? toCm(Math.max(...ends) - tapeStart(rows)) : 0
}
export const isTapeDone = (rows: CoralRow[]) => lengthReached(rows) >= TAPE_METRES - HALF_CM

export const coralRowName = (row: CoralRow, index: number, catalog: CoralCatalog) => {
  const name = nameOf(row, catalog)
  const what = name ? `, ${name}${row.species && row.species !== 'sp.' ? ` ${row.species}` : ''}` : ''
  return `Row #${index + 1} (${metres(row.from)}-${metres(row.to)} m${what})`
}

// ---------- From and To: the rows stay one after the other along the tape ----------
/** Moves the start of a row, and the end of the row before it with it. Returns why not, or '' when it is done. */
export function setFrom(rows: CoralRow[], index: number, value: number): string {
  const row = rows[index]
  const previous = rows[index - 1]
  if (previous && value <= previous.from) {
    return (
      `From has to be more than ${metres(previous.from)} m, where Row #${index} starts, so ${metres(value)} was not taken.\n\n` +
      `Row #${index} ends where this row starts: it would be left with no length.`
    )
  }
  if (row.to !== null && value >= row.to) {
    return (
      `From has to be less than this row's To (${metres(row.to)} m), so ${metres(value)} was not taken.\n\n` +
      'To move the row further along the tape, change its To first.'
    )
  }
  if (!previous && lengthReached(rows) > 0 && Math.max(...rows.map((entry) => entry.to ?? 0)) > value + TAPE_METRES + HALF_CM) {
    return `The transect would be longer than ${TAPE_METRES} m, so ${metres(value)} was not taken.`
  }
  row.from = value
  if (previous) previous.to = value
  return ''
}

/** Moves the end of a row, and the start of the row after it with it. Returns why not, or '' when it is done. */
export function setTo(rows: CoralRow[], index: number, value: number, nextName = ''): string {
  const row = rows[index]
  const next = rows[index + 1]
  if (value <= row.from) {
    const wholeMetre = Math.floor(row.from) + 1
    return `To has to be more than this row's From (${metres(row.from)} m), so ${metres(value)} was not taken.${
      value >= Math.floor(row.from) ? `\n\nFor the end of a metre type the whole number: for example ${wholeMetre}.` : ''
    }`
  }
  if (value > tapeEnd(rows) + 1e-9) {
    return (
      `Transect length is capped at ${TAPE_METRES} m. With start at ${metres(tapeStart(rows))} m, ` +
      `To cannot exceed ${metres(tapeEnd(rows))} m, so ${metres(value)} was not taken.`
    )
  }
  if (next && next.to !== null && value >= next.to) {
    const what = nextName ? ` (${nextName})` : ''
    return (
      `Row #${index + 2}${what} ends at ${metres(next.to)} m - a To of ${metres(value)} m for row #${
        index + 1
      } would swallow it, ` + `so it was not taken.\n\nType a To below ${metres(next.to)}, or delete row #${index + 2} first.`
    )
  }
  row.to = value
  if (next) next.from = value
  return ''
}

/** The next row takes over the stretch of a deleted one; a colony left with one row is no colony */
export function removeRow(rows: CoralRow[], index: number) {
  const [gone] = rows.splice(index, 1)
  if (rows[index]) rows[index].from = gone.from
  if (gone.group !== null) dissolveSingle(rows, gone.group)
  return gone
}

// ---------- joined rows: one split colony ----------
const CORALS = ['Stony corals', 'Soft corals', 'Dead corals']
export const isJoinable = (row: CoralValues) => CORALS.includes(row.category) && row.typeId !== null
const groupRows = (rows: CoralRow[], group: number) => rows.filter((row) => row.group === group)
export const rowNumbers = (all: CoralRow[], some: CoralRow[]) => some.map((row) => `#${all.indexOf(row) + 1}`).join(', ')

function dissolveSingle(rows: CoralRow[], group: number) {
  const left = groupRows(rows, group)
  if (left.length === 1) left[0].group = null
  return left
}

/** Why these rows cannot be one colony because of what they are, or '' */
function kindProblem(rows: CoralRow[], catalog: CoralCatalog) {
  const live = rows.filter((row) => row.category !== 'Dead corals')
  const genera = [...new Set(live.map((row) => row.typeId))].map((id) => catalog.nameById.get(id as number))
  if (genera.length > 1) return `Mixed live genera (${genera.map((entry) => entry?.name ?? '?').join(', ')})`
  const dead = new Set(rows.filter((row) => row.category === 'Dead corals').map((row) => nameOf(row, catalog)))
  if (dead.has('DBC') && dead.has('DMC')) return "DBC and DMC can't be joined - different colony types"
  const genus = genera[0]
  if (!genus) return ''
  if (dead.has('DBC') && !genus.typicalForms.includes('branching'))
    return `DBC only joins branching corals (${genus.name} isn't branching)`
  if (dead.has('DMC') && !genus.typicalForms.includes('massive'))
    return `DMC only joins massive corals (${genus.name} isn't massive)`
  return ''
}

/** Why these rows cannot be joined, or '' */
export function joinProblem(rows: CoralRow[], catalog: CoralCatalog) {
  if (rows.length < 2) return 'Pick at least 2 rows.'
  const sizes = [...new Set(rows.map((row) => row.size).filter(Boolean))]
  if (sizes.length > 1) return `Sizes don't match (${sizes.join(', ')})`
  if (rows.some((row) => !row.size)) return 'All rows must have a size set'
  return kindProblem(rows, catalog)
}

/** The smallest group that is there already is kept and the others go into it, so the numbers stay stable */
export function joinRows(rows: CoralRow[], chosen: CoralRow[]) {
  const groups = chosen.flatMap((row) => (row.group === null ? [] : [row.group]))
  const group = groups.length ? Math.min(...groups) : Math.max(0, ...rows.map((row) => row.group ?? 0)) + 1
  for (const row of rows) if (chosen.includes(row) || (row.group !== null && groups.includes(row.group))) row.group = group
}

/** Takes a row out of its colony. Returns what happened, in words. */
export function leaveGroup(rows: CoralRow[], row: CoralRow, why = '') {
  const group = row.group
  if (group === null) return ''
  row.group = null
  const left = dissolveSingle(rows, group)
  const text = `Row #${rows.indexOf(row) + 1} was taken out of colony group G${group}${why ? `: ${why}` : ''}.`
  if (left.length === 1) return `${text} G${group} had only row ${rowNumbers(rows, left)} left, so the group was removed.`
  return left.length ? `${text} G${group} keeps rows ${rowNumbers(rows, left)}.` : text
}

/** After a change of name or category: a row that does not go with its colony any more leaves it */
export function recheckGroup(rows: CoralRow[], row: CoralRow, catalog: CoralCatalog) {
  if (row.group === null) return ''
  const name = nameOf(row, catalog)
  if (!isJoinable(row)) return leaveGroup(rows, row, name ? `it is ${name} now, not a coral` : 'it has no observation now')
  const problem = kindProblem(groupRows(rows, row.group), catalog)
  return problem ? leaveGroup(rows, row, `it is ${name} now - ${problem}`) : ''
}

export function groupProblem(rows: CoralRow[], group: number, catalog: CoralCatalog) {
  const members = groupRows(rows, group)
  if (members.length < 2) return 'it has only one row'
  return joinProblem(members, catalog)
}
export const groupNumbers = (rows: CoralRow[]) =>
  [...new Set(rows.flatMap((row) => (row.group === null ? [] : [row.group])))].sort((a, b) => a - b)
export const membersOf = groupRows

// ---------- what is still open ----------
export function coralRowGaps(row: CoralRow) {
  const gaps = row.to === null ? ['To'] : row.to <= row.from ? [NO_LENGTH] : []
  return [...gaps, ...coralGaps(row)]
}

export function coralProblems(transect: CoralTransect, catalog: CoralCatalog): CoralProblem[] {
  const { rows } = transect
  const problems: CoralProblem[] = []
  if (!transect.date) problems.push({ field: 'date', text: 'No date' })
  if (!transect.siteId) problems.push({ field: 'site', text: 'No site' })
  if (!transect.samplerId) problems.push({ field: 'sampler', text: 'No sampler' })
  if (!rows.length) problems.push({ text: 'No rows entered' })
  rows.forEach((row, index) => {
    const gaps = coralRowGaps(row).map((gap) => (gap === NO_LENGTH ? 'To is not after From (0 cm or less)' : `no ${gap}`))
    if (gaps.length) problems.push({ row: index, text: `${coralRowName(row, index, catalog)}: ${gaps.join(', ')}` })
  })
  for (const group of groupNumbers(rows)) {
    const why = groupProblem(rows, group, catalog)
    const members = groupRows(rows, group)
    if (why) {
      problems.push({
        row: rows.indexOf(members[0]),
        text: `Colony group G${group} (row${members.length > 1 ? 's' : ''} ${rowNumbers(
          rows,
          members,
        )}): ${why} - fix it, or open a row of it and press Remove from colony`,
      })
    }
  }
  const length = lengthReached(rows)
  if (rows.length && Math.abs(length - TAPE_METRES) > HALF_CM) {
    problems.push({
      row: rows.length - 1,
      text: `The transect reaches ${metres(length)} m - it should be ${TAPE_METRES}.00 m`,
    })
  }
  return problems
}

/** The names that wait, with their rows. Nothing the diver can fix, so they are not among the problems. */
export function coralWaiting(rows: CoralRow[], catalog: CoralCatalog) {
  const found = new Map<string, number[]>()
  rows.forEach((row, index) => {
    const name = nameOf(row, catalog)
    const key = isWaitingName(row, catalog)
      ? `${name} (new name`
      : row.speciesPending
      ? `${name} ${row.species} (new species`
      : ''
    if (key) found.set(key, [...(found.get(key) ?? []), index + 1])
  })
  return [...found].map(([key, at]) => `${key}, row${at.length > 1 ? 's' : ''} #${at.join(', #')})`)
}

export function coralStatus(transect: CoralTransect, catalog: CoralCatalog) {
  if (transect.finished) {
    const open = coralProblems(transect, catalog).length
    return open ? { kind: 'open' as const, text: `Finished - ${open} open` } : { kind: 'done' as const, text: '✓ Finished' }
  }
  return isTapeDone(transect.rows)
    ? { kind: 'ready' as const, text: 'Press Finish' }
    : { kind: 'progress' as const, text: 'Incomplete' }
}

// ---------- numbers and the database row ----------
/**
 * The next free number of the site and year, in the order of entry (C2). Practice at a real site is counted apart, as
 * -1, -2 ...: the numbers of a site and year are unique in the database, and practice never takes a real one.
 */
export function nextCoralNumber(transects: Row[], year: string, isPractice = false) {
  const numbers = transects
    .filter((row) => String(row.survey_date).slice(0, 4) === year)
    .map((row) => Number(row.transect_number) || 0)
  return isPractice ? Math.min(0, ...numbers) - 1 : Math.max(0, ...numbers) + 1
}
export const coralLabel = ({ siteId, date, number, isTest }: Pick<CoralTransect, 'siteId' | 'date' | 'number' | 'isTest'>) =>
  `${siteId.replace('-', '')}-${date.slice(0, 4)}-${number ?? '?'}${isTest && siteId !== 'TEST' ? '-TEST' : ''}`

export const coralRowSignature = (row: CoralRow, index: number) =>
  JSON.stringify([
    index,
    row.from,
    row.to,
    row.group,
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

export const readCoralTransect = (row: Row): Omit<CoralTransect, 'rows'> => ({
  id: Number(row.transect_id),
  date: String(row.survey_date ?? '').slice(0, 10),
  siteId: row.site_id ?? '',
  depth: row.depth_m == null ? null : Number(row.depth_m),
  number: row.transect_number == null ? null : Math.abs(Number(row.transect_number)),
  samplerId: row.sampler_id == null ? null : Number(row.sampler_id),
  notes: row.notes ?? '',
  isTest: isOn(row.is_test),
  createdBy: row.created_by ?? '',
  finished: row.status === 'COMPLETE',
})
