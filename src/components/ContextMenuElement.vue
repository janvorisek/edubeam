<script setup lang="ts">
import { openModal } from 'jenesius-vue-modal';
import AddElementLoadDialog from './dialogs/AddElementLoad.vue';
import MassDialog from './dialogs/MassDialog.vue';
import LoadIcon from './LoadIcon.vue';
import { useViewerStore } from '@/store/viewer';
import { useProjectStore } from '@/store/project';
import { useLayoutStore } from '@/store/layout';
import StiffnessMatrix from './StiffnessMatrix.vue';
import SectionThumbnail from './SectionThumbnail.vue';
import '@/types/crossSection';
import { ref, computed, onMounted, watch } from 'vue';
import { deleteElement, executeModelMutationWithUndo, setUnsolved, solve, toggleArray } from '../utils';
import { splitBeamInHalf } from '@/utils/splitBeam';
import type { Beam2D } from '@edubeam/fem';

const projectStore = useProjectStore();
const viewerStore = useViewerStore();

/** A different material or cross section is a different structure: it has to be solved again. */
const resolveAgain = () => {
  setUnsolved();
  solve();
};

const selectedShape = computed(() => {
  const cs = element.value?.cs;
  return cs !== undefined ? projectStore.solver.domain.crossSections.get(cs)?.shape : undefined;
});
const layoutStore = useLayoutStore();

const n1 = ref('');
const n2 = ref('');

const element = computed(() => {
  return useProjectStore().solver.domain.getElement(projectStore.selection.label);
});

/** A node at the middle and the member in two there, as one undo step: a finer model in one click */
const splitInHalf = () => {
  const beam = element.value as Beam2D | undefined;
  if (projectStore.selection.type !== 'element' || !beam) return;
  executeModelMutationWithUndo(() => {
    setUnsolved();
    splitBeamInHalf(projectStore.solver, beam);
  });
  projectStore.clearSelection();
  projectStore.clearSelection2();
  solve();
};

const removeElement = () => {
  if (projectStore.selection.type !== 'element' || projectStore.selection.label === null) return;

  deleteElement(String(projectStore.selection.label));
};

onMounted(() => {
  n1.value = element.value.nodes[0];
  n2.value = element.value.nodes[1];
});

watch([n1, n2], () => {
  setUnsolved();
  element.value.nodes = [n1.value, n2.value];
  solve();
});
</script>

<template>
  <v-list density="compact" class="py-0">
    <v-list-item v-if="projectStore.selection.type === 'element'" link class="text-body-2">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-pencil" /></div>
      </template>
      {{ $t('elements.editElement') }}
      <v-menu activator="parent" open-on-click location="end" :close-on-content-click="false">
        <v-list density="compact" class="py-0">
          <v-row no-gutters>
            <v-col>
              <v-select
                v-model="n1"
                density="compact"
                :label="$t('elements.from')"
                hide-details="auto"
                item-title="label"
                item-value="label"
                :items="projectStore.nodes"
                class="menu-select"
                style="width: 90px"
              ></v-select>
              <v-checkbox-btn
                class="hinges px-2"
                density="compact"
                :label="$t('elements.hinge')"
                :model-value="element.hinges[0]"
                @click="toggleArray(element, 'hinges', 0)"
              />
            </v-col>
            <v-col>
              <v-select
                v-model="n2"
                density="compact"
                :label="$t('elements.to')"
                hide-details="auto"
                item-title="label"
                item-value="label"
                :items="projectStore.nodes"
                class="menu-select"
                style="width: 90px"
              ></v-select>
              <v-checkbox-btn
                class="hinges px-2"
                density="compact"
                :label="$t('elements.hinge')"
                :model-value="element.hinges[1]"
                @click="toggleArray(element, 'hinges', 1)"
              />
            </v-col>
          </v-row>
          <v-row no-gutters>
            <v-col cols="12">
              <v-select
                v-model="element.mat"
                density="compact"
                :label="$t('common.material')"
                hide-details="auto"
                item-title="label"
                item-value="label"
                :items="projectStore.materials"
                class="menu-select"
                @update:model-value="resolveAgain"
              ></v-select>
            </v-col>
            <v-col cols="12" class="d-flex align-center ga-2">
              <v-select
                v-model="element.cs"
                density="compact"
                :label="$t('common.crossSection')"
                hide-details="auto"
                item-title="label"
                item-value="label"
                :items="projectStore.crossSections"
                class="menu-select flex-grow-1"
                @update:model-value="resolveAgain"
              >
                <template #item="{ props: itemProps, item }">
                  <v-list-item v-bind="itemProps">
                    <template #prepend>
                      <SectionThumbnail v-if="item.raw.shape" :shape="item.raw.shape" :size="22" class="mr-2" />
                      <v-icon v-else size="18" class="text-disabled mr-2">mdi-vector-polygon-variant</v-icon>
                    </template>
                  </v-list-item>
                </template>
              </v-select>
              <SectionThumbnail v-if="selectedShape" :shape="selectedShape" :size="34" />
            </v-col> </v-row
        ></v-list>
      </v-menu>
    </v-list-item>
    <v-list-item
      v-if="projectStore.selection.type === 'element' && viewerStore.analysis === 'modal'"
      link
      class="text-body-2"
      @click="
        openModal(MassDialog, { kind: 'element', target: String(projectStore.selection.label) });
        projectStore.selection.type = null;
      "
    >
      <template #prepend>
        <div class="pr-2"><LoadIcon type="memberMass" :size="16" /></div>
      </template>
      {{ $t('loads.addElementMass') }}
    </v-list-item>
    <v-list-item
      v-else-if="projectStore.selection.type === 'element'"
      link
      class="text-body-2"
      @click="
        openModal(AddElementLoadDialog, { label: projectStore.selection.label });
        projectStore.selection.type = null;
      "
    >
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-arrow-down-thin" /></div>
      </template>
      {{ $t('loads.addLoad') }}
    </v-list-item>
    <v-list-item v-if="projectStore.selection.type === 'element'" link class="text-body-2" @click="splitInHalf">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-vector-point-plus" /></div>
      </template>
      {{ $t('elements.splitInHalf') }}
    </v-list-item>
    <v-list-item
      v-if="projectStore.selection.type === 'element'"
      link
      class="text-body-2"
      @click="
        layoutStore.openWidget($t('common.stiffnessMatrix'), StiffnessMatrix, { label: projectStore.selection.label });
        projectStore.selection.type = null;
      "
    >
      {{ $t('common.stiffnessMatrix') }}
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-matrix" /></div>
      </template>
    </v-list-item>
    <v-divider v-if="projectStore.selection.type === 'element'" />
    <v-list-item
      v-if="projectStore.selection.type === 'element'"
      link
      class="text-body-2 text-error"
      @click="removeElement"
    >
      <template #prepend>
        <div class="pr-2"><v-icon size="16" color="error" icon="mdi-delete" /></div>
      </template>
      {{ $t('common.delete') }}
    </v-list-item>
  </v-list>
</template>

<style scoped>
/* The hinge label reads as a caption of the select above it, so it matches its floating label. */
.hinges :deep(.v-label) {
  font-size: 0.75em;
  opacity: var(--v-medium-emphasis-opacity);
}
</style>
