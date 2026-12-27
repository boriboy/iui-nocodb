import { useEventListener } from '@vueuse/core'

/**
 * Leaving a box can make the page grow between the press and the release of the mouse: the button that was pressed has
 * moved from under it, and the browser then clicks nothing. Such a press still counts, when the mouse itself did not move.
 */
export function useSteadyClicks(root: Ref<HTMLElement | null>) {
  const pressable = (event: Event) => (event.target as Element | null)?.closest<HTMLElement>('button, [role=button]') ?? null
  let pressed: { element: HTMLElement; x: number; y: number } | null = null

  useEventListener(
    root,
    'pointerdown',
    (event: PointerEvent) => {
      const element = event.button === 0 ? pressable(event) : null
      pressed = element && { element, x: event.clientX, y: event.clientY }
    },
    true,
  )
  useEventListener(
    window,
    'pointerup',
    (event: PointerEvent) => {
      const press = pressed
      pressed = null
      if (!press || pressable(event) === press.element || !press.element.isConnected) return
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) press.element.click()
    },
    true,
  )
}
