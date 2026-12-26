<script setup lang="ts">
const router = useRouter()
const { base } = storeToRefs(useBase())
const { resolvedProject } = storeToRefs(useBases())

const openFishData = async () => {
  const targetBaseId = base.value?.id || resolvedProject.value?.id
  if (!targetBaseId) return
  await router.push(`/nc/${targetBaseId}/fish-query`)
}
</script>

<template>
  <div v-if="base?.id || resolvedProject?.id" class="flex flex-col gap-1">
    <NcSidebarMenuItem class="group !my-0 !h-10 !gap-3 !text-sm" data-testid="nc-fish-query-launcher" @click="openFishData()">
      <template #icon>
        <GeneralIcon icon="ncTable" class="flex-none h-5 w-5" />
      </template>
      <span>Fish Data</span>
    </NcSidebarMenuItem>
  </div>
</template>
