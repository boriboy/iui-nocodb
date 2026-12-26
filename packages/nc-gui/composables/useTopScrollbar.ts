/** A draggable scrollbar above a wide table, kept in step with the table's own horizontal scroll. */
export function useTopScrollbar() {
  const scrollerRef = ref<HTMLElement | null>(null)
  const barRef = ref<HTMLElement | null>(null)
  const thumb = reactive({ visible: false, width: 0, left: 0 })
  let drag: { x: number; left: number } | null = null

  const update = () => {
    const scroller = scrollerRef.value
    if (!scroller) return
    thumb.visible = scroller.scrollWidth > scroller.clientWidth + 4
    if (!thumb.visible) return
    // the bar has no width until it is shown
    nextTick(() => {
      const width = barRef.value?.clientWidth ?? 0
      const maxScroll = scroller.scrollWidth - scroller.clientWidth
      thumb.width = Math.max(40, (width * scroller.clientWidth) / scroller.scrollWidth)
      thumb.left = maxScroll > 0 ? (scroller.scrollLeft / maxScroll) * (width - thumb.width) : 0
    })
  }

  const scrollToThumb = (left: number) => {
    const scroller = scrollerRef.value
    const range = (barRef.value?.clientWidth ?? 0) - thumb.width
    if (!scroller || range <= 0) return
    scroller.scrollLeft = (Math.max(0, Math.min(left, range)) / range) * (scroller.scrollWidth - scroller.clientWidth)
  }

  const onBarMouseDown = (event: MouseEvent) => {
    if (barRef.value) scrollToThumb(event.clientX - barRef.value.getBoundingClientRect().left - thumb.width / 2)
  }
  const onThumbMouseDown = (event: MouseEvent) => {
    drag = { x: event.clientX, left: thumb.left }
  }

  useEventListener(window, 'mousemove', (event: MouseEvent) => {
    if (drag) scrollToThumb(drag.left + event.clientX - drag.x)
  })
  useEventListener(window, 'mouseup', () => (drag = null))
  useEventListener(window, 'resize', update)

  return { scrollerRef, barRef, thumb, update, onBarMouseDown, onThumbMouseDown }
}
