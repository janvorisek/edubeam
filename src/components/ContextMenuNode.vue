<script setup lang="ts">
import { openModal } from 'jenesius-vue-modal';
import AddNodalLoadDialog from './dialogs/AddNodalLoad.vue';
import MassDialog from './dialogs/MassDialog.vue';
import LoadIcon from './LoadIcon.vue';
import { useViewerStore } from '@/store/viewer';
import { useProjectStore } from '@/store/project';
import { useAppStore } from '@/store/app';
import { deleteNode, nodeLcsAngle, setNodeLcsAngle, toggleSet } from '@/utils';
import { parseNumberInput } from '@/utils/numberInput';
import { computed, ref, watch } from 'vue';
import SupportPicker from './SupportPicker.vue';
import NodeEquilibrium from './NodeEquilibrium.vue';
import { useLayoutStore } from '@/store/layout';
import { i18n } from '@/plugins/i18n';
import { setSupportType } from '@/utils/supports';
import { canMove } from '@/utils/toolTarget';

const projectStore = useProjectStore();
const viewerStore = useViewerStore();
const appStore = useAppStore();
const layoutStore = useLayoutStore();

const lcs = ref('0');

/**
 * The selection can stop resolving while this menu is open - it is cleared, or the node it names
 * is renamed or deleted - and the menu outlives that by a render. Everything here has to cope
 * with there being no node.
 */
const node = computed(() => {
  if (projectStore.selection.label === null) return undefined;

  return projectStore.solver.domain.nodes.get(String(projectStore.selection.label));
});

const angle = computed(() => appStore.angle(nodeLcsAngle(node.value)));

/**
 * Follow the model rather than only reading it once: an undo, or picking a different node, leaves
 * the field showing an angle the node no longer has - and committing that would re-apply it.
 * Typing moves `lcs` alone, so this never fights the user mid-edit.
 */
watch([node, angle], () => (lcs.value = angle.value.toString()), { immediate: true });

const lcsChange = () => {
  const degrees = parseNumberInput(lcs.value);
  if (Number.isFinite(degrees)) setNodeLcsAngle(node.value, appStore.angle(degrees));
  else lcs.value = angle.value.toString();
};

/** Only a solved structure has forces to balance; a node no member reaches has none either */
const solved = computed(() => projectStore.solver.loadCases[0]?.solved === true);

const openEquilibrium = () => {
  if (!node.value) return;
  const label = String(node.value.label);
  layoutStore.openWidget(i18n.global.t('nodes.equilibriumOf', { label }), NodeEquilibrium, { node: label });
  projectStore.selection.type = null;
};

const removeNode = () => {
  if (projectStore.selection.type !== 'node' || projectStore.selection.label === null) return;

  deleteNode(String(projectStore.selection.label));
};
</script>

<template>
  <v-list v-if="node" density="compact" class="py-0">
    <!-- In the modal analysis a node's load is a mass -->
    <v-list-item
      v-if="viewerStore.analysis === 'modal' && canMove(node)"
      link
      class="text-body-2"
      @click="
        openModal(MassDialog, { kind: 'node', target: String(projectStore.selection.label) });
        projectStore.selection.type = null;
      "
    >
      <template #prepend>
        <div class="pr-2"><LoadIcon type="mass" :size="16" /></div>
      </template>
      {{ $t('loads.addNodalMass') }}
    </v-list-item>
    <v-list-item
      v-else-if="viewerStore.analysis === 'static'"
      link
      class="text-body-2"
      @click="
        openModal(AddNodalLoadDialog, { label: projectStore.selection.label });
        projectStore.selection.type = null;
      "
    >
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-arrow-down-thin" /></div>
      </template>
      {{ $t('loads.addLoad') }}
    </v-list-item>
    <v-list-item link class="text-body-2">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-triangle-outline" /></div>
      </template>
      {{ $t('nodes.defineSupports') }}
      <v-menu activator="parent" open-on-click min-width="290" location="end" :close-on-content-click="false">
        <v-list density="compact" class="py-0">
          <SupportPicker class="px-1 pt-1" :bcs="node.bcs" @select="(type) => setSupportType(node, type)" />
          <v-row no-gutters class="px-1">
            <v-col>
              <v-checkbox
                density="compact"
                label="Dx"
                hide-details="auto"
                :model-value="node.bcs.has(0)"
                @click="toggleSet(node, 'bcs', 0)"
              ></v-checkbox>
            </v-col>
            <v-col>
              <v-checkbox
                density="compact"
                :label="`D${appStore.axes.v}`"
                hide-details="auto"
                :model-value="node.bcs.has(2)"
                @click="toggleSet(node, 'bcs', 2)"
              ></v-checkbox>
            </v-col>
            <v-col>
              <v-checkbox
                density="compact"
                :label="`R${appStore.axes.r}`"
                hide-details="auto"
                :model-value="node.bcs.has(4)"
                @click="toggleSet(node, 'bcs', 4)"
              ></v-checkbox>
            </v-col>
          </v-row>
          <v-row no-gutters>
            <v-col>
              <v-text-field
                v-model="lcs"
                :label="$t('nodes.lcsAngle')"
                suffix="°"
                density="compact"
                hide-details="auto"
                :rounded="0"
                @change="lcsChange"
              />
            </v-col>
          </v-row>
        </v-list>
      </v-menu>
    </v-list-item>
    <!-- A settlement moves a support; it changes no mode of vibration, so only the static analysis has it -->
    <v-list-item
      v-if="node.bcs.size > 0 && viewerStore.analysis === 'static'"
      link
      class="text-body-2"
      @click="
        openModal(AddNodalLoadDialog, { label: projectStore.selection.label, type: 'displacement' });
        projectStore.selection.type = null;
      "
    >
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-ruler" /></div>
      </template>
      {{ $t('loads.addPrescribedDisplacement') }}
    </v-list-item>
    <!-- Forces in balance are the static analysis'; the modal one has none -->
    <v-list-item v-if="solved && viewerStore.analysis === 'static'" link class="text-body-2" @click="openEquilibrium">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" icon="mdi-scale-balance" /></div>
      </template>
      {{ $t('nodes.equilibrium') }}
    </v-list-item>
    <v-divider v-if="projectStore.selection.type === 'node'" />
    <v-list-item v-if="projectStore.selection.type === 'node'" link class="text-body-2 text-error" @click="removeNode">
      <template #prepend>
        <div class="pr-2"><v-icon size="16" color="error" icon="mdi-delete" /></div>
      </template>
      {{ $t('common.delete') }}
    </v-list-item>
  </v-list>
</template>
