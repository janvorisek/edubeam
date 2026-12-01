<script lang="ts" setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';

/**
 * The shown vibration mode, drawn over the structure in model coordinates and swinging through its
 * shape, so it reads the same in either renderer. Its size is the deformed shape's, in screen
 * pixels: a mode has no size of its own, only a shape.
 */
const props = defineProps<{ scale: number }>();

const projectStore = useProjectStore();
const viewerStore = useViewerStore();

/** One full swing, there and back: slow enough to follow, unrelated to the real frequency. */
const PERIOD_MS = 2000;

const reducedMotion =
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
const still = computed(() => reducedMotion || !viewerStore.animateModes);

/** Where the swing is, from -1 to 1; 1 when it stands still. */
const phase = ref(1);
let frame = 0;
let startedAt = 0;

const stop = () => {
  cancelAnimationFrame(frame);
  frame = 0;
  phase.value = 1;
};

const tick = (time: number) => {
  // A quarter period in, so the swing starts from full amplitude rather than from nothing
  phase.value = Math.cos((2 * Math.PI * (time - startedAt)) / PERIOD_MS);
  frame = requestAnimationFrame(tick);
};

watch(
  [() => projectStore.modeShape !== null, still],
  ([shown, isStill]) => {
    if (!shown || isStill) return stop();
    if (frame === 0) {
      startedAt = performance.now();
      frame = requestAnimationFrame(tick);
    }
  },
  { immediate: true }
);

onBeforeUnmount(stop);

const paths = computed(() => {
  const shape = projectStore.modeShape;
  if (!shape) return [];
  const amplitude = (viewerStore.resultsScalePx_ / (props.scale || 1)) * phase.value;
  const domain = projectStore.solver.domain;

  return [...shape.members].flatMap(([label, { u, w }]) => {
    const element = domain.elements.get(label);
    const a = element && domain.nodes.get(element.nodes[0]);
    const b = element && domain.nodes.get(element.nodes[1]);
    if (!a || !b) return [];
    const n = u.length - 1;
    const points = u.map((ui, i) => {
      const x = a.coords[0] + ((b.coords[0] - a.coords[0]) * i) / n + ui * amplitude;
      const z = a.coords[2] + ((b.coords[2] - a.coords[2]) * i) / n + w[i] * amplitude;
      return `${x},${z}`;
    });
    return [{ key: label, points: points.join(' ') }];
  });
});
</script>

<template>
  <g class="mode-shape" data-fit-ignore="mode-shape" pointer-events="none">
    <polyline
      v-for="p in paths"
      :key="p.key"
      :points="p.points"
      :stroke="viewerStore.colors.deformedShape"
      vector-effect="non-scaling-stroke"
    />
  </g>
</template>

<style scoped>
.mode-shape polyline {
  fill: none;
  stroke-width: 2.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
