<script setup lang="ts">
import IconArrow from '~icons/lucide/chevron-right'
import { useSurveyTools } from '~/composables/useSurveyTools'

const { surveys } = useSurveyTools()
</script>

<template>
  <div class="cards">
    <article
      v-for="survey in surveys"
      :key="survey.key"
      class="card"
      :style="{ '--survey': survey.color }"
      :data-survey-card="survey.key"
    >
      <header>
        <span class="emblem"><component :is="survey.icon" /></span>
        <h3>{{ survey.fullTitle }}</h3>
      </header>
      <ul>
        <li v-for="tool in survey.tools" :key="tool.page">
          <NuxtLink :to="tool.to" class="link">
            <span class="kind" :style="{ '--kind': tool.color }"><component :is="tool.icon" /></span>
            <span class="flex-1 min-w-0">
              <span class="label">{{ tool.label }}</span>
              <span class="text">{{ tool.text }}</span>
            </span>
            <IconArrow class="arrow" />
          </NuxtLink>
        </li>
      </ul>
    </article>
  </div>
</template>

<style scoped lang="scss">
.cards {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 20px;
}

.card {
  @apply flex flex-col rounded-xl border-1 border-nc-border-gray-medium bg-nc-bg-default overflow-hidden;
  border-top: 3px solid var(--survey);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
}

header {
  @apply flex items-center gap-4;
  padding: 16px 20px;
}

.emblem {
  @apply flex-none flex items-center justify-center rounded-xl;
  width: 48px;
  height: 48px;
  color: var(--survey);
  background: color-mix(in srgb, var(--survey) 12%, transparent);

  :deep(svg) {
    width: 28px;
    height: 28px;
  }
}

h3 {
  @apply m-0 text-nc-content-gray font-semibold;
  font-size: 17px;
  line-height: 24px;
}

ul {
  @apply list-none m-0 border-t-1 border-nc-border-gray-medium;
  padding: 8px;
}

.link {
  @apply flex items-center gap-3 rounded-lg text-nc-content-gray !no-underline transition-colors;
  padding: 10px 12px;

  &:hover {
    @apply bg-nc-bg-gray-light text-nc-content-gray !no-underline;

    .arrow {
      transform: translateX(2px);
      color: var(--survey);
    }
  }

  &:focus-visible {
    outline: 2px solid var(--survey);
    outline-offset: -2px;
  }
}

.kind {
  @apply flex-none flex items-center justify-center rounded-lg;
  width: 32px;
  height: 32px;
  color: var(--kind);
  background: color-mix(in srgb, var(--kind) 12%, transparent);

  :deep(svg) {
    width: 17px;
    height: 17px;
  }
}

.label {
  @apply block font-semibold;
  font-size: 14px;
  line-height: 20px;
}

.text {
  @apply block text-nc-content-gray-muted;
  font-size: 12px;
  line-height: 17px;
}

.arrow {
  @apply flex-none text-nc-content-gray-muted;
  width: 18px;
  height: 18px;
  transition: transform 0.15s ease, color 0.15s ease;
}
</style>
