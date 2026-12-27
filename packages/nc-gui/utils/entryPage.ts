/** Two tones: something obligatory is missing. The sound is best-effort. */
export function beepWarning() {
  try {
    const audio = new AudioContext()
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.connect(volume)
    volume.connect(audio.destination)
    tone.type = 'square'
    tone.frequency.value = 660
    volume.gain.value = 0.07
    tone.start()
    setTimeout(() => (tone.frequency.value = 440), 130)
    setTimeout(() => {
      tone.stop()
      audio.close()
    }, 280)
  } catch {}
}

/** Left and Right go to the field before or after, in the same card; in a text only from its edge, so typing is not disturbed */
export function moveBetweenFields(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  const element = event.target as HTMLInputElement
  const isNext = event.key === 'ArrowRight'
  if (element.tagName === 'INPUT' && element.type === 'text') {
    const edge = isNext ? element.value.length : 0
    if (element.selectionStart !== edge || element.selectionEnd !== edge) return
  }
  const fields = [
    ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLInputElement>(
      'input:not([type=checkbox]):not([disabled]), select:not([disabled])',
    ),
  ]
  const index = fields.indexOf(element)
  const next = index < 0 ? undefined : fields[index + (isNext ? 1 : -1)]
  if (!next) return
  event.preventDefault()
  next.focus()
  if (next.tagName === 'INPUT') next.select()
}
