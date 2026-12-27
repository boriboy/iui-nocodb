import type { ObjectDirective } from 'vue'

type Held = string | number | null | undefined
const text = (value: Held) => String(value ?? '')

/**
 * `v-held` instead of `:value`, for a box that is read when it is left. A bound value is written into its box whenever the
 * page is drawn again, also when it did not change: an autosave that ends while somebody is typing would take the text away.
 */
export const vHeld: ObjectDirective<HTMLInputElement | HTMLTextAreaElement, Held> = {
  beforeMount: (element, { value }) => {
    element.value = text(value)
  },
  updated: (element, { value, oldValue }) => {
    if (value !== oldValue) element.value = text(value)
  },
}
