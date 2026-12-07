/**
 * Builds a spreadsheet-ready dump of the solved results.
 *
 * Values are converted into whatever units the app currently displays and the header
 * carries them, so a table pasted into Excel or Matlab means the same thing as the one
 * on screen — which is the whole point when a student is checking a hand calculation.
 */
import { Beam2D, DofID, type LinearStaticSolver, type Node } from '@edubeam/fem';
import type { Matrix } from 'mathjs';
import { axisLetters, vertical } from './axisConvention';
import { downloadBlob } from './download';

/**
 * Display units to render results in.
 *
 * Passed in rather than read from the store so this stays a pure formatter; the editor
 * builds one from `useAppStore()` via `resultUnitsFromStore`.
 */
export interface ResultUnits {
  lengthLabel: string;
  displacementLabel: string;
  angleLabel: string;
  forceLabel: string;
  momentLabel: string;
  length: (value: number) => number;
  displacement: (value: number) => number;
  force: (value: number) => number;
  moment: (value: number) => number;
}

interface AppStoreUnitsSource {
  units: { Length: string; Displacement: string; Angle: string; Force: string; Moment: string };
  convertLength: (value: number) => number;
  convertDisplacement: (value: number) => number;
  convertForce: (value: number) => number;
  convertMoment: (value: number) => number;
}

export const resultUnitsFromStore = (app: AppStoreUnitsSource): ResultUnits => ({
  lengthLabel: app.units.Length,
  displacementLabel: app.units.Displacement,
  angleLabel: app.units.Angle,
  forceLabel: app.units.Force,
  momentLabel: app.units.Moment,
  length: (value) => app.convertLength(value),
  displacement: (value) => app.convertDisplacement(value),
  force: (value) => app.convertForce(value),
  moment: (value) => app.convertMoment(value),
});

/** Reaction components a 2D model can produce, in table order. */
const REACTION_DOFS: DofID[] = [DofID.Dx, DofID.Dz, DofID.Ry];

/**
 * A node no element touches gets no equation numbers, so the solver has nothing to read back for it
 * - asking anyway throws instead of returning a value. That holds for a supported one's reactions too.
 */
/**
 * Whether the last solve gave the node's DOF an equation. A node supported or connected since then
 * has none yet, until the next solve; its results do not exist and reading them throws.
 */
export const isNumbered = (solver: LinearStaticSolver, node: Node, dof: DofID) =>
  solver.nodeCodeNumbers.get(node.label)?.[dof] !== undefined;

/**
 * Whether the last solve has a reaction for every support of the node. The solver numbers supported
 * DOFs after the free ones and reads a reaction at `code - neq`, so a support added since the solve
 * to a DOF it numbered free reads at a negative index and throws, as does one it did not number.
 */
export const hasSolvedReactions = (solver: LinearStaticSolver, node: Node): boolean => {
  const codes = solver.nodeCodeNumbers.get(node.label);
  return [...node.bcs].every((dof) => {
    const code = codes?.[dof];
    return code !== undefined && code >= solver.neq;
  });
};

const readUnknown = (solver: LinearStaticSolver, node: Node, dof: DofID) => {
  if (!isNumbered(solver, node, dof)) return null;

  return node.getUnknowns(solver.loadCases[0], [dof]) as unknown as number;
};

const readReaction = (solver: LinearStaticSolver, node: Node, dof: DofID) => {
  if (node.bcs.size === 0 || !isNumbered(solver, node, dof) || !hasSolvedReactions(solver, node)) return null;

  const reactions = node.getReactions(solver.loadCases[0], !node.hasLcs());
  const index = reactions.dofs.findIndex((d) => d === dof);

  if (index === -1) return null;

  return 'get' in reactions.values ? (reactions.values as unknown as Matrix).get([index]) : reactions.values[index];
};

/**
 * Below this share of the largest value of its kind, a result is floating-point round-off, not a
 * result: a symmetric structure's midspan node showed a sideways displacement of 8.6e-18 m beside
 * deflections of 1e-2. A double holds about 16 digits; nothing twelve orders under the model's own
 * scale is a value anyone computed on purpose.
 */
export const ROUND_OFF = 1e-12;

/** The largest magnitude of each kind of result in the solved model, in SI. */
export interface ResultScales {
  displacement: number;
  rotation: number;
  force: number;
  moment: number;
}

const NO_SCALES: ResultScales = { displacement: 0, rotation: 0, force: 0, moment: 0 };

export const resultScales = (solver: LinearStaticSolver): ResultScales => {
  if (!solver.loadCases[0].solved) return NO_SCALES;

  const scales = { ...NO_SCALES };
  const grow = (kind: keyof ResultScales, value: number | null) => {
    if (value !== null && Number.isFinite(value)) scales[kind] = Math.max(scales[kind], Math.abs(value));
  };

  for (const node of solver.domain.nodes.values()) {
    grow('displacement', readUnknown(solver, node, DofID.Dx));
    grow('displacement', readUnknown(solver, node, DofID.Dz));
    grow('rotation', readUnknown(solver, node, DofID.Ry));
    grow('force', readReaction(solver, node, DofID.Dx));
    grow('force', readReaction(solver, node, DofID.Dz));
    grow('moment', readReaction(solver, node, DofID.Ry));
  }

  for (const element of solver.domain.elements.values()) {
    if (!(element instanceof Beam2D)) continue;

    const endForces = element.computeEndForces(solver.loadCases[0]).toArray() as number[];
    endForces.forEach((value, i) => grow(i % 3 === 2 ? 'moment' : 'force', value));
  }

  return scales;
};

/** `value`, or zero when it is round-off against the largest value of its kind. */
export const withoutRoundOff = (value: number, scale: number) => (Math.abs(value) <= ROUND_OFF * scale ? 0 : value);

/** RFC 4180 quoting: only when needed, and doubling any embedded quote. */
const csvCell = (value: string | number | null) => {
  if (value === null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';

  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
};

const toCsv = (rows: (string | number | null)[][]) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');

const sortByLabel = <T extends { label: string }>(items: T[]) =>
  [...items].sort((a, b) => String(a.label).localeCompare(String(b.label), undefined, { numeric: true }));

export const buildNodeResultRows = (solver: LinearStaticSolver, units: ResultUnits) => {
  // Headers and vertical components follow the axis convention on screen, like the units do.
  const { v, r } = axisLetters();

  const rows: (string | number | null)[][] = [
    [
      'Node',
      `x [${units.lengthLabel}]`,
      `${v} [${units.lengthLabel}]`,
      `Dx [${units.displacementLabel}]`,
      `D${v} [${units.displacementLabel}]`,
      `R${r} [${units.angleLabel}]`,
      `Rx [${units.forceLabel}]`,
      `R${v} [${units.forceLabel}]`,
      `M${r} [${units.momentLabel}]`,
    ],
  ];

  const scales = resultScales(solver);

  for (const node of sortByLabel([...solver.domain.nodes.values()])) {
    const displacement = (dof: DofID) => {
      const value = readUnknown(solver, node, dof);

      return value === null ? null : units.displacement(withoutRoundOff(value, scales.displacement));
    };
    const reaction = (dof: DofID) => {
      const raw = readReaction(solver, node, dof);

      if (raw === null) return null;
      const value = withoutRoundOff(raw, dof === DofID.Ry ? scales.moment : scales.force);
      if (dof === DofID.Dz) return vertical(units.force(value));

      return dof === DofID.Ry ? units.moment(value) : units.force(value);
    };
    const rotation = readUnknown(solver, node, DofID.Ry);

    const dz = displacement(DofID.Dz);

    rows.push([
      node.label,
      units.length(node.coords[0]),
      vertical(units.length(node.coords[2])),
      displacement(DofID.Dx),
      dz === null ? null : vertical(dz),
      // Rotations are an angle, not a length, so they bypass the length conversion.
      rotation === null ? null : withoutRoundOff(rotation, scales.rotation),
      ...REACTION_DOFS.map(reaction),
    ]);
  }

  return rows;
};

export const buildElementResultRows = (solver: LinearStaticSolver, units: ResultUnits) => {
  const loadCase = solver.loadCases[0];

  const rows: (string | number | null)[][] = [
    [
      'Element',
      'Node 1',
      'Node 2',
      `N1 [${units.forceLabel}]`,
      `V1 [${units.forceLabel}]`,
      `M1 [${units.momentLabel}]`,
      `N2 [${units.forceLabel}]`,
      `V2 [${units.forceLabel}]`,
      `M2 [${units.momentLabel}]`,
    ],
  ];

  const scales = resultScales(solver);

  for (const element of sortByLabel([...solver.domain.elements.values()])) {
    if (!(element instanceof Beam2D)) continue;

    const endForces = element.computeEndForces(loadCase).toArray() as number[];
    // computeEndForces returns [N, V, M] at the start node followed by [N, V, M] at the end, with V
    // along the local vertical axis.
    const converted = endForces.map((raw, i) => {
      if (i % 3 === 2) return units.moment(withoutRoundOff(raw, scales.moment));

      const value = withoutRoundOff(raw, scales.force);
      return i % 3 === 1 ? vertical(units.force(value)) : units.force(value);
    });

    rows.push([element.label, element.nodes[0], element.nodes[1], ...converted]);
  }

  return rows;
};

/** One CSV holding both tables, separated by a blank line so a spreadsheet keeps them apart. */
export const buildResultsCsv = (solver: LinearStaticSolver, units: ResultUnits) =>
  `${toCsv(buildNodeResultRows(solver, units))}\r\n\r\n${toCsv(buildElementResultRows(solver, units))}\r\n`;

export const downloadResultsCsv = (
  solver: LinearStaticSolver,
  units: ResultUnits,
  filename = 'edubeam-results.csv'
) => {
  // The BOM makes Excel read the file as UTF-8, which matters for non-Latin node labels.
  const blob = new Blob([`\ufeff${buildResultsCsv(solver, units)}`], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, filename);
};

/** Tab separated, because that is what pastes straight into spreadsheet cells. */
export const buildResultsTsv = (solver: LinearStaticSolver, units: ResultUnits) => {
  const toTsv = (rows: (string | number | null)[][]) =>
    rows.map((row) => row.map((cell) => (cell === null ? '' : String(cell))).join('\t')).join('\n');

  return `${toTsv(buildNodeResultRows(solver, units))}\n\n${toTsv(buildElementResultRows(solver, units))}`;
};
