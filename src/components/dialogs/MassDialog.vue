<template>
  <v-dialog v-model="open" max-width="360">
    <v-card @keydown="submitsForm($event) && save()">
      <v-card-title>{{ title }}</v-card-title>
      <v-card-text>
        <v-form v-model="valid" @submit.prevent="save">
          <!-- Opened on a node or an element, or editing, the target is given; from the Loads tab it is chosen -->
          <v-select
            v-if="choose"
            v-model="chosen"
            :items="targets"
            item-title="label"
            item-value="label"
            :label="kind === 'node' ? $t('common.node') : $t('common.element')"
            hide-details="auto"
            class="mb-3"
          />
          <v-text-field
            v-else
            :model-value="target"
            :label="kind === 'node' ? $t('common.node') : $t('common.element')"
            hide-details="auto"
            disabled
            class="mb-3"
          />
          <v-text-field
            v-model="typed"
            :label="kind === 'node' ? 'm' : 'μ'"
            :suffix="kind === 'node' ? appStore.units.Mass : appStore.units.MassDistance"
            :rules="massRules"
            hide-details="auto"
            autofocus
            @keydown="checkNumber($event)"
          />
        </v-form>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn color="green darken-1" @click="save">{{ title }}</v-btn>
        <v-btn color="red darken-1" @click="closeModal">{{ $t('dialogs.common.cancel') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { closeModal } from 'jenesius-vue-modal';
import { useProjectStore } from '@/store/project';
import { useAppStore } from '@/store/app';
import { checkNumber, executeModelMutationWithUndo, parseFloat2, setUnsolved, solve } from '@/utils';
import { submitsForm } from '@/utils/keyboard';
import { canMove } from '@/utils/toolTarget';

/**
 * Adds a mass of the modal analysis to a node or a member, or with `index` edits one: a point mass,
 * or a mass per length along a member.
 */
const props = defineProps<{
  kind: 'node' | 'element';
  /** The node or member it goes on; ignored when editing */
  target?: string;
  /** Edits the mass at this index of its list instead of adding one */
  index?: number;
}>();

const { t } = useI18n();
const projectStore = useProjectStore();
const appStore = useAppStore();

const lc = projectStore.solver.loadCases[0];
const list = props.kind === 'node' ? lc.nodalMassList : lc.elementMassList;
const editing = props.index === undefined ? undefined : list[props.index];

/** Nothing given and nothing edited: the Loads tab's add button, where the target is chosen here */
const choose = !editing && props.target === undefined;
const targets = computed(() => (props.kind === 'node' ? projectStore.nodes : projectStore.beams));
// A node that can move first: a mass on one held in x and z would never swing
const firstTarget =
  props.kind === 'node' ? (projectStore.nodes.find(canMove) ?? projectStore.nodes[0]) : projectStore.beams[0];
const chosen = ref(String(firstTarget?.label ?? ''));
const target = computed(() => editing?.target ?? props.target ?? chosen.value);
const title = computed(() =>
  editing ? t('dialogs.mass.edit') : props.kind === 'node' ? t('loads.addNodalMass') : t('loads.addElementMass')
);

const toDisplay = (si: number) => (props.kind === 'node' ? appStore.convertMass(si) : appStore.convertMassDistance(si));
const toSI = (shown: number) =>
  props.kind === 'node' ? appStore.convertInverseMass(shown) : appStore.convertInverseMassDistance(shown);

const open = ref(true);
const valid = ref(false);
const typed = ref(editing ? String(Number(toDisplay(editing.mass).toPrecision(12))) : '');

const massRules = [(v: string) => parseFloat2(v) > 0 || t('validators.positiveNumber')];

const save = () => {
  if (!valid.value || target.value === '') return;
  const mass = toSI(parseFloat2(typed.value));
  executeModelMutationWithUndo(() => {
    setUnsolved();
    if (editing) editing.mass = mass;
    else if (props.kind === 'node') lc.createNodalMass(target.value, mass);
    else lc.createBeamMass(target.value, mass);
  });
  projectStore.clearSelection();
  solve();
  closeModal();
};
</script>
