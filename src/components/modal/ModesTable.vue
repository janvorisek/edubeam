<script lang="ts" setup>
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { DofID } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { useAppStore } from '@/store/app';

/**
 * The modal analysis' results, in two tables as the static results have theirs: every natural mode,
 * lowest first, with its frequency, period and circular frequency (a row shows its mode in the
 * drawing), and the mode on show at the nodes, as the static results list the nodes' displacements.
 */
const props = defineProps<{ height: number }>();

const { t, locale } = useI18n();
const projectStore = useProjectStore();
const appStore = useAppStore();

/** With masses but no modes, the masses sit where nothing moves: that, not a missing mass, is said */
const hasMass = computed(() => {
  const lc = projectStore.solver.loadCases[0];
  return lc.nodalMassList.length + lc.elementMassList.length > 0;
});

const format = computed(() => new Intl.NumberFormat(locale.value, { maximumSignificantDigits: 4 }));

const rows = computed(() =>
  (projectStore.modal?.modes ?? []).map((mode, i) => ({
    n: i + 1,
    frequency: format.value.format(mode.frequency),
    period: Number.isFinite(mode.period) ? format.value.format(mode.period) : '∞',
    omega: format.value.format(mode.omega),
  }))
);

/**
 * The shown mode at each node, in the node's own axes as the static results give them: scaled so
 * the largest displacement of any node is 1, and the rotations by the same factor. A mode has a
 * shape but no size; this is the size the drawing gives it too.
 */
const shape = computed(() => {
  const modal = projectStore.modal;
  const mode = projectStore.mode;
  if (!modal || !mode) return [];
  const values = [...modal.domain.nodes.values()]
    .filter((node) => modal.getNodeDofIDs(node.label).includes(DofID.Dx))
    .map((node) => {
      const [dx, dz, ry] = node.getModeDisplacements(mode, [DofID.Dx, DofID.Dz, DofID.Ry]);
      return { label: node.label, dx, dz, ry: ry ?? 0 };
    });
  const largest = Math.max(0, ...values.map((v) => Math.max(Math.abs(v.dx), Math.abs(v.dz))));
  if (!(largest > 0)) return [];
  // Round-off of the largest value is no movement
  const shown = (v: number) => (Math.abs(v) < 1e-9 ? 0 : v);
  const f = format.value;
  return values.map((v) => ({
    label: v.label,
    dx: f.format(shown(v.dx / largest)),
    dz: f.format(shown(appStore.vertical(v.dz / largest))),
    ry: f.format(shown(v.ry / largest)),
  }));
});

/** Which table is on show, as the static results have nodes and elements */
const tab = ref<'modes' | 'nodes'>('modes');

/** Below the buttons' row, as the static tables */
const tableHeight = computed(() => Math.max(120, props.height - 30));
</script>

<template>
  <div>
    <!-- As the static results: a button for each table, the one on show in the window below -->
    <div class="border-b border-t">
      <v-btn size="small" variant="flat" color="secondary" :rounded="0" @click="tab = 'modes'">
        <v-icon small>mdi-sine-wave</v-icon> {{ t('analysis.modes') }}
      </v-btn>
      <v-btn
        size="small"
        variant="flat"
        color="secondary"
        style="border-left: 1px solid rgba(var(--v-border-color), 0.2)"
        :rounded="0"
        @click="tab = 'nodes'"
      >
        <v-icon small>mdi-square-medium-outline</v-icon> {{ t('results.nodal_results') }}
      </v-btn>
    </div>
    <template v-if="rows.length > 0">
      <v-table v-if="tab === 'modes'" density="compact" fixed-header :height="tableHeight">
        <thead>
          <tr>
            <th>{{ t('analysis.mode') }}</th>
            <th><i>f</i> [Hz]</th>
            <th><i>T</i> [s]</th>
            <th><i>ω</i> [rad/s]</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, i) in rows"
            :key="row.n"
            :class="{ current: i === projectStore.modeIndex }"
            style="cursor: pointer"
            @click="projectStore.modeIndex = i"
          >
            <td>{{ row.n }}</td>
            <td class="number">{{ row.frequency }}</td>
            <td class="number">{{ row.period }}</td>
            <td class="number">{{ row.omega }}</td>
          </tr>
        </tbody>
      </v-table>
      <template v-else>
        <v-table density="compact" fixed-header :height="tableHeight - 24">
          <thead>
            <tr>
              <th>{{ t('common.node') }}</th>
              <th>D<sub>x</sub></th>
              <th>
                D<sub>{{ appStore.axes.v }}</sub>
              </th>
              <th>
                R<sub>{{ appStore.axes.r }}</sub>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="node in shape" :key="node.label">
              <td>{{ node.label }}</td>
              <td class="number">{{ node.dx }}</td>
              <td class="number">{{ node.dz }}</td>
              <td class="number">{{ node.ry }}</td>
            </tr>
          </tbody>
        </v-table>
        <p class="text-caption text-medium-emphasis px-4 note">
          {{ t('analysis.shapeNote', { n: projectStore.modeIndex + 1 }) }}
        </p>
      </template>
    </template>
    <p v-else class="text-body-2 pa-4 text-medium-emphasis">
      {{ hasMass ? t('analysis.noModes') : t('analysis.noMass') }}
    </p>
  </div>
</template>

<style scoped>
.number {
  font-variant-numeric: tabular-nums;
}

.note {
  line-height: 24px;
}

tr.current td {
  font-weight: 600;
  background: rgba(var(--v-theme-primary), 0.08);
}
</style>
