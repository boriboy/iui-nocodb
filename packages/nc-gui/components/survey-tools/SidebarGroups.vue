<script setup lang="ts">
import { useStorage } from '@vueuse/core'
import IconChevron from '~icons/lucide/chevron-down'
import { useSurveyTools } from '~/composables/useSurveyTools'

const { surveys } = useSurveyTools()

/** The groups are open unless this person closed them, in this browser */
const closed = useStorage<string[]>('nmp-sidebar-closed-groups', [])
function toggle(key: string) {
  closed.value = closed.value.includes(key) ? closed.value.filter((entry) => entry !== key) : [...closed.value, key]
}
</script>

<template>
  <nav v-if="surveys.length" aria-label="Surveys" class="survey-groups">
    <section v-for="survey in surveys" :key="survey.key" :data-survey-group="survey.key">
      <button
        type="button"
        class="group-title"
        :class="{ 'holds-open': closed.includes(survey.key) && survey.tools.some((tool) => tool.isOpen) }"
        :aria-expanded="!closed.includes(survey.key)"
        :aria-controls="`survey-group-${survey.key}`"
        @click="toggle(survey.key)"
      >
        <component :is="survey.icon" class="survey-icon" :style="{ color: survey.color }" />
        <span class="flex-1 truncate text-left">{{ survey.title }}</span>
        <IconChevron class="chevron" :class="{ closed: closed.includes(survey.key) }" />
      </button>
      <div v-show="!closed.includes(survey.key)" :id="`survey-group-${survey.key}`" class="group-links">
        <NuxtLink
          v-for="tool in survey.tools"
          :key="tool.page"
          :to="tool.to"
          class="link"
          :class="{ open: tool.isOpen }"
          :aria-current="tool.isOpen ? 'page' : undefined"
          :data-testid="tool.testId"
        >
          <span class="kind" :style="{ '--kind': tool.color }"><component :is="tool.icon" /></span>
          <span class="truncate">{{ tool.label }}</span>
        </NuxtLink>
      </div>
    </section>
  </nav>
</template>

<style scoped lang="scss">
.survey-groups {
  @apply flex flex-col gap-1 px-1 pt-2 border-t-1 border-nc-border-gray-medium;
}

.group-title {
  @apply w-full h-8 px-2 flex items-center gap-2 rounded-md text-sm font-semibold text-nc-content-gray transition-colors;

  &:hover {
    @apply bg-nc-bg-gray-medium;
  }

  // a closed group still shows that the page on the screen is one of its own
  &.holds-open {
    @apply bg-primary-selected;
  }
}

.survey-icon {
  @apply flex-none;
  width: 18px;
  height: 18px;
}

.chevron {
  @apply flex-none text-nc-content-gray-muted transition-transform;
  width: 16px;
  height: 16px;

  &.closed {
    transform: rotate(-90deg);
  }
}

// the line under the icon of the group ties its links to it
.group-links {
  @apply flex flex-col border-l-1 border-nc-border-gray-medium;
  margin: 1px 0 4px 16px;
  padding-left: 6px;
}

.link {
  @apply h-7 px-2 flex items-center gap-2 rounded-md font-medium text-nc-content-gray-subtle !no-underline transition-colors;
  font-size: 13px;

  &:hover {
    @apply bg-nc-bg-gray-medium text-nc-content-gray !no-underline;
  }

  &.open {
    @apply bg-primary-selected text-nc-content-gray font-semibold;
  }
}

.kind {
  @apply flex-none flex items-center justify-center rounded;
  width: 20px;
  height: 20px;
  color: var(--kind);
  background: color-mix(in srgb, var(--kind) 14%, transparent);

  :deep(svg) {
    width: 13px;
    height: 13px;
  }
}

.group-title:focus-visible,
.link:focus-visible {
  outline: 2px solid #2f7de1;
  outline-offset: -2px;
}
</style>
