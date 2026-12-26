import { useStorage } from '@vueuse/core'

const SCALES = [0.9, 1, 1.15, 1.3, 1.5, 1.75]

/** The text size and high-contrast controls that the NMP screens carry. Kept in this browser. */
export const useNmpDisplay = createSharedComposable(() => {
  const settings = useStorage('nmp-display', { scale: 1, hc: false }, undefined, { mergeDefaults: true })
  const index = computed(() => Math.max(0, SCALES.indexOf(settings.value.scale)))

  return {
    settings,
    canShrink: computed(() => index.value > 0),
    canGrow: computed(() => index.value < SCALES.length - 1),
    resize: (step: 1 | -1) => (settings.value.scale = SCALES[index.value + step] ?? settings.value.scale),
    themeClass: computed(() => ({ 'nmp-hc': settings.value.hc })),
    themeStyle: computed(() => ({ zoom: settings.value.scale })),
  }
})
