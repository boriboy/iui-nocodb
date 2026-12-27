<script setup lang="ts">
import { useEntryAccess } from '~/composables/useEntryTables'

const router = useRouter()
const { base } = storeToRefs(useBase())
// editors do not get the Home cards, so this is the divers' way in
const { canEnter } = useEntryAccess('coral_transect_observations')

const openCoralEntry = async () => {
  if (!base.value?.id) return
  await router.push(`/nc/${base.value.id}/coral-transects`)
}
</script>

<template>
  <div v-if="base?.id && canEnter" class="flex flex-col gap-1">
    <NcSidebarMenuItem
      class="group !my-0 !h-10 !gap-3 !text-sm"
      data-testid="nc-coral-transect-launcher"
      @click="openCoralEntry()"
    >
      <template #icon>
        <GeneralIcon icon="ncEdit" class="flex-none h-5 w-5" />
      </template>
      <span>Coral Data Entry</span>
    </NcSidebarMenuItem>
  </div>
</template>
