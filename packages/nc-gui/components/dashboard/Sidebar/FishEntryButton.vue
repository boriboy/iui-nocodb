<script setup lang="ts">
import { useEntryAccess } from '~/composables/useEntryTables'

const router = useRouter()
const { base } = storeToRefs(useBase())
// editors do not get the Home cards, so this is the divers' way in
const { canEnter } = useEntryAccess('fish_transects')

const openFishEntry = async () => {
  if (!base.value?.id) return
  await router.push(`/nc/${base.value.id}/fish-entry`)
}
</script>

<template>
  <div v-if="base?.id && canEnter" class="flex flex-col gap-1">
    <NcSidebarMenuItem class="group !my-0 !h-10 !gap-3 !text-sm" data-testid="nc-fish-entry-launcher" @click="openFishEntry()">
      <template #icon>
        <GeneralIcon icon="ncEdit" class="flex-none h-5 w-5" />
      </template>
      <span>Fish Data Entry</span>
    </NcSidebarMenuItem>
  </div>
</template>
