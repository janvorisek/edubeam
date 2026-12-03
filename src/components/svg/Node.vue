<script lang="ts" setup>
import { Matrix, multiply } from 'mathjs';
import { Node, DofID, LoadCase, type LinearStaticSolver } from '@edubeam/fem';
import { clampDirection, type Direction } from '@/utils/clampSymbol';
import { hasSolvedReactions } from '@/utils/exportResults';
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    node: Node;
    scale: number;
    showSupports: boolean;
    showReactions: boolean;
    showLabel: boolean;
    convertForce: (f: number) => number;
    convertMoment: (m: number) => number;
    showDeformedShape: boolean;
    loadCase: LoadCase;
    multiplier: number;
    fontSize?: number;
    numberFormat?: Intl.NumberFormat;
  }>(),
  {
    fontSize: 13,
    numberFormat: new Intl.NumberFormat(),
  }
);

const isCantilever = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dx) && sdofs.includes(DofID.Dz) && sdofs.includes(DofID.Ry);
});

const isMovingCantileverX = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dz) && sdofs.includes(DofID.Ry) && !sdofs.includes(DofID.Dx);
});

const isMovingCantileverZ = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dx) && sdofs.includes(DofID.Ry) && !sdofs.includes(DofID.Dz);
});

const isTorsionalCantilever = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Ry) && !sdofs.includes(DofID.Dx) && !sdofs.includes(DofID.Dz);
});

const isHingeXY = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dx) && sdofs.includes(DofID.Dz) && !sdofs.includes(DofID.Ry);
});

const isHingeX = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dx) && sdofs.length === 1;
});

const isHingeZ = computed(() => {
  const sdofs = Array.from(props.node.bcs);

  return sdofs.includes(DofID.Dz) && sdofs.length === 1;
});

const supportMarker = computed(() => {
  // cantilever
  if (isCantilever.value) return `marker-dot`;

  // moving cantilever X
  if (isMovingCantileverX.value) return `marker-dot-moving-x`;

  // moving cantilever Z
  if (isMovingCantileverZ.value) return `marker-dot-moving-x`;

  // torsional cantilever
  if (isTorsionalCantilever.value) return `marker-dot-torsion`;

  // Hinge XY
  if (isHingeXY.value) return `marker-hinge-xy`;

  // Hinge X
  if (isHingeX.value) return `marker-hinge-y`;

  // Hinge Z
  if (isHingeZ.value) return `marker-hinge-x`;

  return `none`;
});

const nodeCoords = computed(() => {
  return `${props.node.coords[0] - 0.5 / props.scale},${props.node.coords[2]} ${props.node.coords[0] + 0.5 / props.scale},${props.node.coords[2]}`;
});

/** Which way each member leaves the node; one left naming a missing node has no direction */
const clampedMembers = (): Direction[] =>
  [...props.node.domain.elements.values()].flatMap((el) => {
    const i = el.nodes.indexOf(props.node.label);
    const other = i === -1 ? undefined : props.node.domain.nodes.get(el.nodes[i === 0 ? 1 : 0]);
    if (!other) return [];
    const x = other.coords[0] - props.node.coords[0];
    const z = other.coords[2] - props.node.coords[2];
    const l = Math.hypot(x, z);
    return l > 0 ? [{ x: x / l, z: z / l }] : [];
  });

const orientedNodeCoords = computed(() => {
  const isOrientedSupport =
    (isSupported(props.node, DofID.Dx) || isSupported(props.node, DofID.Dz)) && !isSupported(props.node, DofID.Ry);

  const isMovingCantilever =
    (isSupported(props.node, DofID.Dx) || isSupported(props.node, DofID.Dz)) &&
    isSupported(props.node, DofID.Ry) &&
    !isCantilever.value;

  const orientBySupportDirection = isOrientedSupport || isMovingCantilever;
  const movingCantileverAngleOffset = isMovingCantileverX.value ? -90 : 0;

  // Rotate support symbols if has lcs
  if (props.node.hasLcs() && orientBySupportDirection) {
    const angle = getSupportAngle(props.node) + movingCantileverAngleOffset;
    const x = props.node.coords[0] + 1 * Math.cos((angle * Math.PI) / 180);
    const z = props.node.coords[2] + 1 * Math.sin((angle * Math.PI) / 180);

    return `${props.node.coords[0]},${props.node.coords[2]} ${x},${z}`;
  }

  // if not cantilever
  if (orientBySupportDirection) {
    if (isMovingCantileverX.value) {
      return `${props.node.coords[0]},${props.node.coords[2]} ${props.node.coords[0]},${props.node.coords[2] - 1e-6}`;
    }

    return `${props.node.coords[0]},${props.node.coords[2]} ${props.node.coords[0] + 1e-6},${props.node.coords[2]}`;
  }

  if (isCantilever.value) {
    const angle = props.node.hasLcs() ? (getSupportAngle(props.node) * Math.PI) / 180 : 0;
    const members = clampedMembers();
    if (angle !== 0 || members.length > 0) {
      const { x, z } = clampDirection(angle, members);
      return `${props.node.coords[0]},${props.node.coords[2]} ${props.node.coords[0] + x},${props.node.coords[2] + z}`;
    }
  }

  // find first element which has this node and can be drawn: one left naming a missing node has no direction
  const elements = props.node.domain.elements.values();

  for (const el of elements) {
    if (el.nodes.includes(props.node.label)) {
      const idx = el.nodes.indexOf(props.node.label);

      const node2 = props.node.domain.nodes.get(el.nodes[idx === 0 ? 1 : 0]);
      if (!node2) continue;

      let n2x = (node2.coords[0] + props.node.coords[0]) / 2;
      let n2z = (node2.coords[2] + props.node.coords[2]) / 2;

      const l = el.computeGeo().l * 0.5;
      const dx = (n2x - props.node.coords[0]) / l;
      const dz = (n2z - props.node.coords[2]) / l;

      n2x = props.node.coords[0] + dx * 1;
      n2z = props.node.coords[2] + dz * 1;

      return `${props.node.coords[0]},${props.node.coords[2]} ${n2x},${n2z}`;
    }
  }

  return nodeCoords.value;
});

const deformedPosition = computed(() => {
  const x = 0;
  // @ts-expect-error wrongly typed getUnknowns
  let dx = (props.node.getUnknowns(props.loadCase, [DofID.Dx]) * props.multiplier) / props.scale;

  const z = 0;
  // @ts-expect-error wrongly typed getUnknowns
  let dz = (props.node.getUnknowns(props.loadCase, [DofID.Dz]) * props.multiplier) / props.scale;

  if (props.node.hasLcs()) {
    const lcs = props.node.lcs;
    const dx1 = multiply(dx, lcs[0]);
    const dz1 = multiply(dz, lcs[2]);

    dx = dx1[0] + dz1[0];
    dz = dx1[2] + dz1[2];
  }

  return `translate(${x + dx}, ${z + dz})`;
});

const reactionLabelX = computed(() => {
  if (props.node.hasLcs()) {
    const rxx = props.node.lcs[0][0];
    const rxz = props.node.lcs[0][2];

    const x = `translate(${props.node.coords[0] - (Math.sign(getReaction(props.node, DofID.Dx)) * 45 * rxx) / props.scale}
              ${props.node.coords[2] - (Math.sign(getReaction(props.node, DofID.Dx)) * 45 * rxz) / props.scale})`;

    return x;
  }

  const x = `translate(${props.node.coords[0] - (Math.sign(getReaction(props.node, DofID.Dx)) * 45) / props.scale}
              ${props.node.coords[2]})`;
  return x;
});

const reactionLabelZ = computed(() => {
  if (props.node.hasLcs()) {
    const rzx = props.node.lcs[2][0];
    const rzz = props.node.lcs[2][2];

    const z = `translate(${props.node.coords[0] - (Math.sign(getReaction(props.node, DofID.Dz)) * 45 * rzx) / props.scale}
              ${props.node.coords[2] - (Math.sign(getReaction(props.node, DofID.Dz)) * 45 * rzz) / props.scale})`;

    return z;
  }

  const z = `translate(${props.node.coords[0] - 5 / props.scale}
              ${props.node.coords[2] - (Math.sign(getReaction(props.node, DofID.Dz)) * 40) / props.scale})`;

  return z;
});

const isConnected = computed(() => {
  return [...props.node.domain.elements.values()].some((element) => element.nodes.includes(props.node.label));
});

const isSupported = (node: Node, dof: DofID) => {
  return node.bcs.has(dof);
};

const isSupportedAtAll = computed(() => {
  return props.node.bcs.size > 0;
});

const getReaction = (node: Node, dof: DofID) => {
  // Drawn between an edit and the solve after it, a support the last solve did not number as one
  // has no reaction yet - only the next solve gives it one
  if (!hasSolvedReactions(node.domain.solver as LinearStaticSolver, node)) return 0;

  const r = node.getReactions(props.loadCase, !node.hasLcs());
  const i = r.dofs.findIndex((e) => e === dof);

  if (i === -1) return 0;

  return 'get' in r.values ? (r.values as unknown as Matrix).get([i]) : r.values[i];
};

const getSupportAngle = (node: Node) => {
  if (!node.hasLcs()) return 90;

  const lx = node.lcs[0];

  return Math.atan2(lx[2], lx[0]) * (180 / Math.PI);
};

const getRotSupportAngle = (node: Node) => {
  if (!node.hasLcs()) return 0;

  const angle = getSupportAngle(node);

  return angle;
};

const emit = defineEmits(['nodemousemove', 'nodepointerdown', 'nodepointerup', 'nodedefomousemove']);

/*
 * The label and the reaction values are `pointer-events-none`: they only show, and let the pointer
 * through to the node and the elements below. WebKit hit-tests text this small in model units by a
 * box far larger than the glyphs, which made a dead spot over the members around a labelled node.
 * (Here rather than in the template, where a comment would be copied into every exported SVG.)
 */
</script>

<template>
  <g class="node">
    <template v-if="showSupports && isSupportedAtAll">
      <polyline
        v-if="isCantilever"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isMovingCantileverX"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isMovingCantileverZ"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isTorsionalCantilever"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isHingeXY"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isHingeX"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />

      <polyline
        v-if="isHingeZ"
        :points="orientedNodeCoords"
        :class="supportMarker"
        stroke-width="1"
        class="decoration"
      />
    </template>

    <polyline :data-label="node.label" :points="nodeCoords" class="drawable" />

    <polyline
      v-if="
        loadCase.solved &&
        showReactions &&
        (node.hasLcs() || isSupported(node, DofID.Dz)) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Dz)) > 1e-32
      "
      data-fit-ignore="results"
      points="0,0 0.0001,0.0001"
      class="decoration marker-reaction"
      :transform="`translate(${node.coords[0]} ${node.coords[2]}) rotate(${
        (Math.sign(getReaction(node, DofID.Dz)) >= 0 ? 0 : 180) + getRotSupportAngle(node)
      })`"
    />

    <text
      v-if="
        loadCase.solved &&
        showReactions &&
        (node.hasLcs() || isSupported(node, DofID.Dz)) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Dz)) > 1e-32
      "
      data-fit-ignore="results"
      class="reaction pointer-events-none"
      :font-size="fontSize / scale"
      font-weight="normal"
      text-anchor="end"
      dominant-baseline="baseline"
      :transform="reactionLabelZ"
    >
      {{ numberFormat.format(convertForce(Math.abs(getReaction(node, DofID.Dz)))) }}
    </text>

    <polyline
      v-if="
        loadCase.solved &&
        showReactions &&
        (node.hasLcs() || isSupported(node, DofID.Dx)) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Dx)) > 1e-32
      "
      data-fit-ignore="results"
      points="0,0 0.0001,0.0001"
      class="decoration marker-reaction"
      :transform="`translate(${node.coords[0]} ${node.coords[2]}) rotate(${
        -90 * Math.sign(getReaction(node, DofID.Dx)) + getRotSupportAngle(node)
      })`"
    />

    <text
      v-if="
        loadCase.solved &&
        showReactions &&
        (node.hasLcs() || isSupported(node, DofID.Dx)) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Dx)) > 1e-32
      "
      data-fit-ignore="results"
      class="reaction pointer-events-none"
      :font-size="fontSize / scale"
      font-weight="normal"
      :text-anchor="getReaction(node, DofID.Dx) > 0 ? 'end' : 'start'"
      dominant-baseline="baseline"
      :transform="reactionLabelX"
    >
      {{ numberFormat.format(convertForce(Math.abs(getReaction(node, DofID.Dx)))) }}
    </text>

    <polyline
      v-if="
        loadCase.solved &&
        showReactions &&
        isSupported(node, DofID.Ry) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Ry)) > 1e-32
      "
      data-fit-ignore="results"
      points="0,0 0.0001,0.0001"
      class="decoration"
      :class="`marker-${getReaction(node, DofID.Ry) > 0 ? 'moment_reaction_ccw' : 'moment_reaction_cw'}`"
      :transform="`translate(${node.coords[0]} ${node.coords[2]})`"
    />

    <text
      v-if="
        loadCase.solved &&
        showReactions &&
        isSupported(node, DofID.Ry) &&
        isConnected &&
        Math.abs(getReaction(node, DofID.Ry)) > 1e-32
      "
      data-fit-ignore="results"
      class="reaction pointer-events-none"
      :font-size="fontSize / scale"
      font-weight="normal"
      text-anchor="start"
      dominant-baseline="baseline"
      :transform="`translate(${node.coords[0] + 15 / scale}
              ${node.coords[2] - 15 / scale})`"
    >
      {{ numberFormat.format(convertMoment(Math.abs(getReaction(node, DofID.Ry)))) }}
    </text>

    <g
      v-if="loadCase.solved && showDeformedShape && isConnected"
      data-fit-ignore="results"
      :transform="deformedPosition"
    >
      <polyline :points="nodeCoords" class="drawable deformed" />

      <polyline
        :points="nodeCoords"
        class="handle"
        :data-node-id="node.label"
        @mousemove="emit('nodedefomousemove', $event, node)"
        @pointerdown="emit('nodepointerdown', $event, node)"
      />
    </g>

    <g
      v-if="showLabel"
      class="pointer-events-none"
      :transform="`translate(${(-12 - (node.label.toString().length - 1) * 2) / scale}, ${-12 / scale})`"
    >
      <circle
        :cx="node.coords[0]"
        :cy="node.coords[2]"
        :r="(1 + (fontSize / 2) * (1 + Math.pow(node.label.toString().length - 1, 1.7) * 0.3)) / scale"
        style="fill: var(--eb-paper, #fff); fill-opacity: 0.8; stroke: var(--eb-ink, black)"
        vector-effect="non-scaling-stroke"
      ></circle>
      <text
        :x="node.coords[0]"
        :y="node.coords[2]"
        :font-size="fontSize / scale"
        font-weight="normal"
        text-anchor="middle"
        dy="0.35em"
      >
        {{ node.label }}
      </text>
    </g>

    <polyline
      :points="nodeCoords"
      class="handle"
      :data-node-id="node.label"
      @mousemove="emit('nodemousemove', $event, node)"
      @pointerdown="emit('nodepointerdown', $event, node)"
      @pointerup="emit('nodepointerup', $event)"
    />
  </g>
</template>
