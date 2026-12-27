<script setup lang="ts">
import { useNmpDisplay } from '~/composables/useNmpDisplay'

withDefaults(
  defineProps<{
    title: string
    tone?: 'cyan' | 'blue' | 'teal' | 'green' | 'red' | 'amber' | 'plain'
    width?: string
    role?: 'dialog' | 'alertdialog'
  }>(),
  { tone: 'cyan', width: '460px', role: 'dialog' },
)

/** `close`: the x of the window, or Escape */
const emit = defineEmits<{ close: [] }>()

const { themeClass, themeStyle } = useNmpDisplay()
const boxRef = ref<HTMLElement | null>(null)

const focusable = () =>
  [...(boxRef.value?.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]') ?? [])].filter(
    (element) => !(element as HTMLButtonElement).disabled && element.offsetParent !== null,
  )

// Tab goes round the window and never to the page behind it
function onTab(event: KeyboardEvent) {
  const elements = focusable()
  if (!elements.length) return
  const index = elements.indexOf(document.activeElement as HTMLElement)
  const isLeaving = event.shiftKey ? index <= 0 : index === elements.length - 1
  if (!isLeaving) return
  event.preventDefault()
  elements[event.shiftKey ? elements.length - 1 : 0].focus()
}

onMounted(() => {
  const initial = boxRef.value?.querySelector<HTMLElement>('[data-autofocus]') ?? boxRef.value
  initial?.focus()
})
</script>

<template>
  <Teleport to="body">
    <div :class="themeClass" :style="themeStyle">
      <div class="survey-entry-overlay fixed inset-0 bg-black/40 flex items-start justify-center p-4 overflow-y-auto text-sm">
        <div
          ref="boxRef"
          tabindex="-1"
          :role="role"
          aria-modal="true"
          :aria-label="title"
          class="bg-white text-slate-800 rounded-lg shadow-2xl max-w-full my-auto outline-none"
          :style="{ width }"
          @keydown.tab="onTab"
          @keydown.esc.stop.prevent="emit('close')"
        >
          <div
            class="px-4 py-3 rounded-t-lg flex items-center justify-between gap-3"
            :class="{
              'bg-cyan-900 text-white': tone === 'cyan',
              'bg-[#1e3a8a] text-white': tone === 'blue',
              'bg-teal-900 text-white': tone === 'teal',
              'bg-green-700 text-white': tone === 'green',
              'bg-red-600 text-white': tone === 'red',
              'bg-amber-300 text-amber-900': tone === 'amber',
              'border-b border-slate-200': tone === 'plain',
            }"
          >
            <div class="font-semibold">{{ title }}</div>
            <button
              type="button"
              class="px-2 py-0.5 rounded border-1 text-sm font-semibold"
              :class="
                tone === 'plain' || tone === 'amber'
                  ? 'border-slate-400 hover:bg-white/50'
                  : 'border-white text-white hover:bg-white/20'
              "
              aria-label="Close this window"
              @click="emit('close')"
            >
              &times;
            </button>
          </div>
          <div class="px-4 py-4"><slot /></div>
          <div v-if="$slots.buttons" class="px-4 py-3 bg-slate-50 rounded-b-lg flex flex-wrap justify-end gap-2">
            <slot name="buttons" />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.survey-entry-overlay {
  z-index: 2000;
}
</style>
