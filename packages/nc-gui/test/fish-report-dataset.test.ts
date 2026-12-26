import { describe, expect, it } from 'vitest'
import { buildFishReportData } from '../utils/fishReport/dataset'

describe('fish report habitat groups', () => {
  it('uses the corrected group name for both historical and updated data', () => {
    const report = buildFishReportData({
      transects: [],
      observations: [],
      coral: [],
      species: [],
      families: [
        { family: 'Old', habitat_group: 'Bento-pelagic', habitat_group_source: 'reference' },
        { family: 'New', habitat_group: 'Bentho-pelagic', habitat_group_source: 'reference' },
      ],
    })

    expect(report.famGroup.Old).toEqual(['Bentho-pelagic', 'reference'])
    expect(report.famGroup.New).toEqual(['Bentho-pelagic', 'reference'])
  })
})
