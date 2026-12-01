<script lang="ts" setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { openModal } from 'jenesius-vue-modal';
import { NodalMass, type BeamMass } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { useAppStore } from '@/store/app';
import { changeItem, changeLoadTarget, checkNumber, deleteMass, solve } from '@/utils';
import EntitySelect from '@/components/EntitySelect.vue';
import MassDialog from '@/components/dialogs/MassDialog.vue';

/**
 * The loads of the modal analysis: every mass, on a node or along a member. Masses are placed with
 * the load tool or from a node's or member's menu; here, as the static loads are, their target and
 * value are edited in place, each change one undo step.
 */
defineProps<{ height: number }>();

const { t } = useI18n();
const projectStore = useProjectStore();
const appStore = useAppStore();

const rows = computed(() => {
  const lc = projectStore.solver.loadCases[0];
  const row = (mass: NodalMass | BeamMass, index: number) => {
    const node = mass instanceof NodalMass;
    return {
      key: `${node ? 'n' : 'e'}${index}`,
      kind: node ? ('node' as const) : ('element' as const),
      index,
      mass,
      type: node ? t('loads.nodalMass') : t('loads.elementMass'),
      target: mass.target,
      // As typed into the field: the number alone, in the units on show
      shown: Number((node ? appStore.convertMass(mass.mass) : appStore.convertMassDistance(mass.mass)).toPrecision(12)),
      toSI: node ? appStore.convertInverseMass : appStore.convertInverseMassDistance,
      unit: node ? appStore.units.Mass : appStore.units.MassDistance,
      selected: (node ? projectStore.selection2.nodalMasses : projectStore.selection2.elementMasses).includes(index),
    };
  };
  return [...lc.nodalMassList.map(row), ...lc.elementMassList.map(row)];
});

const remove = (mass: NodalMass | BeamMass) => {
  deleteMass(mass);
  solve();
};
</script>

<template>
  <div>
    <!-- As the static loads: the add buttons above, and the same columns below -->
    <div class="border-b border-t">
      <v-btn
        size="small"
        variant="flat"
        color="secondary"
        :rounded="0"
        @click.stop="if (projectStore.solver.domain.nodes.size > 0) openModal(MassDialog, { kind: 'node' });"
      >
        <v-icon small>mdi-plus</v-icon> {{ t('loads.addNodalMass') }}
      </v-btn>
      <v-btn
        size="small"
        variant="flat"
        color="secondary"
        style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
        :rounded="0"
        @click.stop="if (projectStore.beams.length > 0) openModal(MassDialog, { kind: 'element' });"
      >
        <v-icon small>mdi-plus</v-icon> {{ t('loads.addElementMass') }}
      </v-btn>
    </div>
    <v-table v-if="rows.length > 0" density="compact" fixed-header :height="height - 30" class="masses">
      <colgroup>
        <col style="width: 120px" />
        <col style="width: 140px" />
        <col />
        <col style="width: 155px" />
      </colgroup>
      <thead>
        <tr>
          <th>{{ t('common.type') }}</th>
          <th>{{ t('common.target') }}</th>
          <th>{{ t('common.components') }}</th>
          <th>{{ t('common.actions') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key" :class="{ current: row.selected }">
          <td class="text-no-wrap">{{ row.type }}</td>
          <td>
            <EntitySelect
              :model-value="row.target"
              :items="row.kind === 'node' ? projectStore.nodes : projectStore.beams"
              :prefix="row.kind === 'node' ? t('common.node') : t('common.element')"
              style="width: 100%"
              @update:model-value="changeLoadTarget(row.mass, $event)"
            />
          </td>
          <td>
            <div class="inline-edit-group load mr-2">
              <label class="input-before">{{ row.kind === 'node' ? 'm' : 'μ' }}</label>
              <input
                :value="row.shown"
                class="inline-edit"
                @keydown="checkNumber($event)"
                @change="changeItem(row.mass, 'mass', $event.target as HTMLInputElement, row.toSI, { positive: true })"
              />
              <div class="input-after">{{ row.unit }}</div>
            </div>
          </td>
          <td>
            <div class="d-flex">
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-pencil"
                :title="t('dialogs.mass.edit')"
                :aria-label="t('dialogs.mass.edit')"
                @click="openModal(MassDialog, { kind: row.kind, index: row.index })"
              />
              <v-btn
                density="compact"
                variant="text"
                icon="mdi-close"
                :title="t('common.delete')"
                :aria-label="t('common.delete')"
                @click="remove(row.mass)"
              />
            </div>
          </td>
        </tr>
      </tbody>
    </v-table>
    <p v-else class="text-body-2 pa-4 text-medium-emphasis">{{ t('analysis.noMass') }}</p>
  </div>
</template>

<style scoped>
.masses :deep(table) {
  table-layout: fixed;
}

tr.current td {
  background: rgba(var(--v-theme-primary), 0.08);
}
</style>
