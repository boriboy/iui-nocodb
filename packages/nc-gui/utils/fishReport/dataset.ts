type Row = Record<string, any>

export interface FishReportRows {
  transects: Row[]
  observations: Row[]
  coral: Row[]
  species: Row[]
  families: Row[]
}

// Hebrew label the data entry uses for juveniles that could not be identified (db/seed/fish_report_reference.json)
const HE_UNIDENTIFIED_JUVENILES = 'צעירים לא מזוהים'

const siteLabel = (site: string) => String(site).replace('-', ' ')

const num = (v: any): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const siteRank = (label: string) => {
  const [loc, depth] = label.split(' ')
  return (loc === 'IUI' ? 0 : 1) * 1000 + Number(depth)
}

// Reshapes the rows of the v_fish_report_* views into the structure the report engine computes from.
export function buildFishReportData(rows: FishReportRows) {
  const sites = [...new Set(rows.transects.map((t) => siteLabel(t.site)))].sort((a, b) => siteRank(a) - siteRank(b))

  const txIndex = new Map<string, number>()
  const tx = rows.transects.map((t, i) => {
    txIndex.set(t.transect_code, i)
    return { id: t.transect_code as string, year: Number(t.survey_year), site: siteLabel(t.site), date: String(t.survey_date) }
  })

  const obs: Row[] = []
  for (const o of rows.observations) {
    const i = txIndex.get(o.transect_code)
    const n = num(o.fish_count)
    const area = num(o.area_m2)
    if (i === undefined || n === null || !area) continue
    obs.push({
      tx: i,
      sp: o.species || '',
      fam: o.family || '',
      he: o.hebrew_name || '',
      lvl: o.id_level || '',
      n,
      aj: o.adult_juvenile || '',
      tc0: o.transient_cryptic || '',
      area,
    })
  }

  const coral: Row[] = []
  for (const c of rows.coral) {
    const i = txIndex.get(c.transect_code)
    if (i === undefined) continue
    coral.push({
      id: c.transect_code,
      year: Number(c.survey_year),
      site: siteLabel(c.site),
      kind: c.occupancy === 'with_fish' ? 'W' : 'O',
      n: num(c.colonies),
      area: num(c.area_m2),
    })
  }

  const species = rows.species.map((s) => ({
    s: s.species as string,
    f: s.family as string,
    he: s.hebrew_name || '',
    hab: s.habitat || '',
    sch: s.schooling || '',
    diet: s.diet || '',
    tc: s.transient_cryptic || '',
  }))

  const famHe: Record<string, string> = {}
  const famGroup: Record<string, [string, string]> = {}
  for (const f of rows.families) {
    if (f.hebrew_name) famHe[f.family] = f.hebrew_name
    if (f.habitat_group) {
      const group = f.habitat_group === 'Bento-pelagic' ? 'Bentho-pelagic' : f.habitat_group
      famGroup[f.family] = [group, f.habitat_group_source || '']
    }
  }

  return { sites, tx, obs, coral, species, famHe, famGroup, heUnid: HE_UNIDENTIFIED_JUVENILES }
}
