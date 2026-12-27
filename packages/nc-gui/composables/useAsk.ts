export interface Question {
  title: string
  text: string
  ok?: string
  /** Without it there is nothing to choose: the window only tells something */
  cancel?: string
  tone?: 'plain' | 'red'
  /** The label of a text to type; the answer is then the text */
  input?: string
}

/** One window of the page asks or tells something, and the code waits for the answer: false for Cancel, Escape and the x */
export function useAsk() {
  const question = shallowRef<Question | null>(null)
  let settle: ((answer: string | boolean) => void) | null = null

  function ask(next: Question): Promise<string | boolean> {
    settle?.(false)
    question.value = next
    return new Promise((resolve) => (settle = resolve))
  }
  function answer(value: string | boolean) {
    question.value = null
    settle?.(value)
    settle = null
  }
  const tell = (title: string, text: string) => ask({ title, text })
  return { question, ask, tell, answer }
}
