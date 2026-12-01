<script setup lang="ts">
import { computed } from 'vue';
import { openModal } from 'jenesius-vue-modal';
import MassDialog from './dialogs/MassDialog.vue';
import { deleteMass, solve } from '@/utils';
import { useProjectStore } from '@/store/project';

/** The menu of a selected mass of the modal analysis, on a node or along a member. */
const projectStore = useProjectStore();

const kind = computed(() => (projectStore.selection.type === 'nodal-mass' ? 'node' : 'element'));
const index = computed(() => {
  const i = Number(projectStore.selection.label);
  return Number.isInteger(i) ? i : null;
});
const mass = computed(() => {
  if (index.value === null) return undefined;
  const lc = projectStore.solver.loadCases[0];
  return (kind.value === 'node' ? lc.nodalMassList : lc.elementMassList)[index.value];
});

const edit = () => {
  if (index.value === null) return;
  openModal(MassDialog, { kind: kind.value, index: index.value });
  projectStore.selection.type = null;
};

const remove = () => {
  if (!mass.value) return;
  deleteMass(mass.value);
  solve();
};
</script>

<template>
  <v-list v-if="mass" density="compact" class="py-0">
    <v-list-item link class="text-body-2" @click="edit">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-pencil" /></div>
      </template>
      {{ $t('dialogs.mass.edit') }}
    </v-list-item>
    <v-divider />
    <v-list-item link class="text-body-2 text-error" @click="remove">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" color="error" icon="mdi-delete" /></div>
      </template>
      {{ $t('common.delete') }}
    </v-list-item>
  </v-list>
</template>
