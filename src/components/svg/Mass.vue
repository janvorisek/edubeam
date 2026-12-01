<script lang="ts" setup>
import { computed } from 'vue';
import { NodalMass, type BeamMass } from '@edubeam/fem';

/**
 * A mass of the modal analysis in the classic drawing, as @edubeam/plot draws one: a solid ball on
 * its node, or a row of dots along its member, with its value and unit. Its handle is what the
 * pointer hovers and picks, as a load's is.
 */
const props = withDefaults(
  defineProps<{
    mass: NodalMass | BeamMass;
    scale: number;
    /** The value as shown, with its unit: a mass keeps its unit, unlike a force on the drawing */
    text: string;
    fontSize?: number;
  }>(),
  { fontSize: 13 }
);

/** Ball radius and how far the dots stand off their member, px */
const BALL_PX = 8.5;
const DOTS_PX = 6;

const domain = computed(() => props.mass.domain);

const ball = computed(() => {
  if (!(props.mass instanceof NodalMass)) return null;
  const node = domain.value.nodes.get(props.mass.target);
  return node ? { x: node.coords[0], z: node.coords[2] } : null;
});

const row = computed(() => {
  if (props.mass instanceof NodalMass) return null;
  const element = domain.value.elements.get(props.mass.target);
  const a = element && domain.value.nodes.get(element.nodes[0]);
  const b = element && domain.value.nodes.get(element.nodes[1]);
  if (!a || !b) return null;
  const dx = b.coords[0] - a.coords[0];
  const dz = b.coords[2] - a.coords[2];
  const l = Math.hypot(dx, dz);
  if (!(l > 0)) return null;
  // Above the member as its text reads: the text is turned to read left to right
  let angle = (Math.atan2(dz, dx) * 180) / Math.PI;
  if (angle > 90) angle -= 180;
  if (angle <= -90) angle += 180;
  const r = (angle * Math.PI) / 180;
  const up = { x: Math.sin(r), z: -Math.cos(r) };
  const off = DOTS_PX / props.scale;
  return {
    x1: a.coords[0] + up.x * off,
    z1: a.coords[2] + up.z * off,
    x2: b.coords[0] + up.x * off,
    z2: b.coords[2] + up.z * off,
    mid: {
      x: (a.coords[0] + b.coords[0]) / 2 + (up.x * (DOTS_PX + 8)) / props.scale,
      z: (a.coords[2] + b.coords[2]) / 2 + (up.z * (DOTS_PX + 8)) / props.scale,
    },
    angle,
  };
});
</script>

<template>
  <g v-if="ball" class="mass">
    <circle :cx="ball.x" :cy="ball.z" :r="BALL_PX / scale" class="ball" />
    <text
      :font-size="fontSize / scale"
      text-anchor="start"
      :x="ball.x + (BALL_PX + 4) / scale"
      :y="ball.z - (BALL_PX + 2) / scale"
      >{{ text }}</text
    >
  </g>
  <g v-else-if="row" class="mass">
    <line :x1="row.x1" :y1="row.z1" :x2="row.x2" :y2="row.z2" class="dots" vector-effect="non-scaling-stroke" />
    <line :x1="row.x1" :y1="row.z1" :x2="row.x2" :y2="row.z2" class="handle" vector-effect="non-scaling-stroke" />
    <text
      :font-size="fontSize / scale"
      text-anchor="middle"
      :transform="`translate(${row.mid.x} ${row.mid.z}) rotate(${row.angle})`"
      >{{ text }}</text
    >
  </g>
</template>

<style scoped>
.mass {
  cursor: pointer;
}

.mass text {
  fill: var(--colors-loads);
}

.ball {
  fill: var(--colors-loads);
}

.dots {
  stroke: var(--colors-loads);
  stroke-width: 4;
  stroke-linecap: round;
  stroke-dasharray: 0 8;
}

.handle {
  stroke: transparent;
  stroke-width: 16;
}

.mass.selected .ball {
  fill: var(--eb-select-strong, rgb(0, 55, 149));
}

.mass.selected .dots {
  stroke: var(--eb-select-strong, rgb(0, 55, 149));
}

.mass.selected text {
  fill: var(--eb-select-strong, rgb(0, 55, 149));
}
</style>
