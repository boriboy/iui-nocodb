import type { Component } from 'vue'
import IconEntry from '~icons/lucide/square-pen'
import IconFish from '~icons/lucide/fish'
import IconReport from '~icons/lucide/chart-column'
import IconData from '~icons/lucide/table-2'
import IconWaves from '~icons/lucide/waves'
import IconCoral from '~/components/survey-tools/CoralIcon.vue'
import { useEntryAccess } from '~/composables/useEntryTables'

export type SurveyToolKind = 'data' | 'report' | 'entry'

/** One look per kind of page, the same wherever a link to it stands */
export const surveyToolKinds: Record<SurveyToolKind, { label: string; icon: Component; color: string }> = {
  data: { label: 'Browse data', icon: IconData, color: '#2f7de1' },
  report: { label: 'Report', icon: IconReport, color: '#8b5cf6' },
  entry: { label: 'Data entry', icon: IconEntry, color: '#0f9f6e' },
}

interface SurveyTool {
  kind: SurveyToolKind
  /** The page of the base, as in its address */
  page: string
  text: string
  testId: string
}

const SURVEYS = [
  {
    key: 'coral',
    title: 'Coral',
    fullTitle: 'Coral transects',
    icon: IconCoral,
    color: '#e8613c',
    entryTable: 'coral_transect_observations',
    tools: [
      { kind: 'data', page: 'coral-query', text: 'Transects and colonies', testId: 'nc-coral-query-launcher' },
      { kind: 'entry', page: 'coral-transects', text: 'Type in a line transect', testId: 'nc-coral-transect-launcher' },
    ],
  },
  {
    key: 'lagoon',
    title: 'Lagoon',
    fullTitle: 'Lagoon quadrats',
    icon: IconWaves,
    color: '#0d9488',
    entryTable: 'lagoon_observations',
    tools: [
      { kind: 'data', page: 'lagoon-query', text: 'Surveys and quadrats', testId: 'nc-lagoon-query-launcher' },
      { kind: 'entry', page: 'lagoon-entry', text: 'Type in a survey', testId: 'nc-lagoon-entry-launcher' },
    ],
  },
  {
    key: 'fish',
    title: 'Fish',
    fullTitle: 'Fish census',
    icon: IconFish,
    color: '#0b76b8',
    entryTable: 'fish_transects',
    tools: [
      {
        kind: 'data',
        page: 'fish-query',
        text: 'Surveys, counts and species',
        testId: 'nc-fish-query-launcher',
      },
      {
        kind: 'report',
        page: 'fish-report',
        text: 'Statistics and charts',
        testId: 'nc-fish-report-launcher',
      },
      { kind: 'entry', page: 'fish-entry', text: 'Type in a belt transect', testId: 'nc-fish-entry-launcher' },
    ],
  },
] satisfies (Record<string, unknown> & { tools: SurveyTool[] })[]

/** The pages of the three surveys that this person may open, for the sidebar and the home screen */
export function useSurveyTools() {
  const route = useRoute()
  const { base } = storeToRefs(useBase())
  const { resolvedProject } = storeToRefs(useBases())
  const canEnter = Object.fromEntries(SURVEYS.map(({ key, entryTable }) => [key, useEntryAccess(entryTable).canEnter]))

  const baseId = computed(() => base.value?.id || resolvedProject.value?.id)
  const openPage = computed(() => route.path.split('/').filter(Boolean).pop())

  const surveys = computed(() =>
    baseId.value
      ? SURVEYS.map(({ tools, ...survey }) => ({
          ...survey,
          tools: (tools as SurveyTool[])
            .filter((tool) => tool.kind !== 'entry' || canEnter[survey.key].value)
            .map((tool) => ({
              ...tool,
              ...surveyToolKinds[tool.kind],
              to: `/nc/${baseId.value}/${tool.page}`,
              isOpen: openPage.value === tool.page,
            })),
        }))
      : [],
  )
  return { surveys }
}
