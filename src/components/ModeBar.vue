<script lang="ts" setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';

/**
 * The modal analysis' readout under the drawing: which mode is shown, its frequency, period and
 * circular frequency, the arrows to step through the modes and the swing's play and pause. With
 * no mass placed yet, what to do instead.
 */
const { t, locale } = useI18n();
const projectStore = useProjectStore();

/** With masses but no modes, the masses sit where nothing moves: that, not a missing mass, is said */
const hasMass = computed(() => {
  const lc = projectStore.solver.loadCases[0];
  return lc.nodalMassList.length + lc.elementMassList.length > 0;
});
const viewerStore = useViewerStore();

const count = computed(() => projectStore.modal?.modes.length ?? 0);

/** Frequencies span orders of magnitude, so significant digits rather than fixed decimals. */
const format = computed(() => new Intl.NumberFormat(locale.value, { maximumSignificantDigits: 4 }));

const values = computed(() => {
  const mode = projectStore.mode;
  if (!mode) return null;
  const f = format.value;
  return {
    frequency: f.format(mode.frequency),
    period: Number.isFinite(mode.period) ? f.format(mode.period) : '∞',
    omega: f.format(mode.omega),
  };
});

const step = (by: number) => {
  projectStore.modeIndex = (projectStore.modeIndex + by + count.value) % count.value;
};
</script>

<template>
  <div
    v-if="projectStore.modal"
    id="modeBar"
    class="d-flex align-center ga-1 px-1 py-1 elevation-2 rounded-lg bg-surface"
  >
    <template v-if="values">
      <v-btn
        icon="mdi:mdi-chevron-left"
        size="28"
        variant="text"
        density="comfortable"
        :disabled="count < 2"
        :title="t('analysis.previousMode')"
        @click="step(-1)"
      />
      <span class="text-body-2 text-no-wrap font-weight-medium">
        <span class="long">{{ t('analysis.modeOf', { n: projectStore.modeIndex + 1, count }) }}</span>
        <span class="short">{{ projectStore.modeIndex + 1 }}/{{ count }}</span>
      </span>
      <v-btn
        icon="mdi:mdi-chevron-right"
        size="28"
        variant="text"
        density="comfortable"
        :disabled="count < 2"
        :title="t('analysis.nextMode')"
        @click="step(1)"
      />
      <span class="text-body-2 text-no-wrap values">
        <i>f</i>&nbsp;=&nbsp;{{ values.frequency }}&nbsp;Hz
        <span class="period"
          ><span class="text-medium-emphasis mx-1">·</span><i>T</i>&nbsp;=&nbsp;{{ values.period }}&nbsp;s</span
        >
        <span class="omega"
          ><span class="text-medium-emphasis mx-1">·</span><i>ω</i>&nbsp;=&nbsp;{{ values.omega }}&nbsp;rad/s</span
        >
      </span>
      <v-btn
        :icon="viewerStore.animateModes ? 'mdi:mdi-pause' : 'mdi:mdi-play'"
        size="28"
        variant="text"
        density="comfortable"
        class="ml-1"
        :title="viewerStore.animateModes ? t('analysis.pause') : t('analysis.play')"
        @click="viewerStore.animateModes = !viewerStore.animateModes"
      />
    </template>
    <span v-else class="text-body-2 px-2 py-1">{{ hasMass ? t('analysis.noModes') : t('analysis.noMass') }}</span>
  </div>
</template>

<style scoped>
#modeBar {
  position: absolute;
  z-index: 100;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  max-width: calc(100% - 32px);
}

.values {
  font-variant-numeric: tabular-nums;
}

.short {
  display: none;
}

/* A finger needs the buttons as large as the viewer's other controls */
@media (pointer: coarse) {
  #modeBar .v-btn {
    width: 40px !important;
    height: 40px !important;
  }
}

/* On a phone, ω gives way: f and T are what a class asks for. The bar stands clear of the axes in
   the corner below it. */
@media (max-width: 600px) {
  .omega,
  .long {
    display: none;
  }

  .short {
    display: inline;
  }

  #modeBar {
    bottom: 64px;
  }
}

/*
 * A phone on its side leaves the drawing a strip: the bar goes up beside undo and redo, as short as
 * it can be (2/6, f), so the drawing keeps its height and the controls on the right their place.
 */
@media (max-height: 480px) {
  #modeBar {
    top: 24px;
    bottom: auto;
    left: 128px;
    transform: none;
    max-width: calc(100% - 128px - 300px);
  }

  .long,
  .period,
  .omega {
    display: none;
  }

  .short {
    display: inline;
  }
}
</style>
