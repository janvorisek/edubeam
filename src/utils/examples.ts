/**
 * The teaching models edubeam ships with.
 *
 * One definition per example, shared by the in-app Examples panel and the gallery on the
 * documentation site, so the two can never drift apart. Titles and blurbs stay English
 * here, matching how the material and cross section libraries name their presets.
 */
import { DofID, LinearStaticSolver, ModalSolver, type Solver } from '@edubeam/fem';

/** Overlays that make each example's point on first sight. */
export interface ExampleViewerFlags {
  showLoads: boolean;
  showReactions: boolean;
  showDeformedShape: boolean;
  showNormalForce: boolean;
  showShearForce: boolean;
  showMoments: boolean;
}

export interface ExampleDefinition {
  /** Also names its title and blurb, under `examples.items.<id>` in the locales. */
  id: string;
  viewer: ExampleViewerFlags;
  /** The analysis it opens in: the static one unless it is a vibration example, with masses */
  analysis?: 'static' | 'modal';
  /** Populates an empty solver that already carries the shared material and section. */
  build: (solver: Solver) => void;
}

/** Cross section stiff in shear, so the examples show pure bending behaviour. */
const EXAMPLE_CROSS_SECTION = {
  a: 1,
  iy: 8.356e-5,
  iz: 1.0,
  dyz: 999991.0,
  h: 1,
  k: 1e32,
  j: 99999.0,
};

const EXAMPLE_MATERIAL = {
  e: 210000e6,
  g: 210000e6 / (2 * (1 + 0.2)),
  alpha: 12.0e-6,
  d: 4000,
};

export const EXAMPLE_MATERIAL_LABEL = 1;
export const EXAMPLE_CROSS_SECTION_LABEL = 1;

/** A floor of the shear frame: a hundred times stiffer in bending than the columns */
const FLOOR_CROSS_SECTION_LABEL = 2;
const FLOOR_CROSS_SECTION = { ...EXAMPLE_CROSS_SECTION, iy: 100 * EXAMPLE_CROSS_SECTION.iy };

const DEFAULT_OVERLAYS: ExampleViewerFlags = {
  showLoads: true,
  showReactions: true,
  showDeformedShape: true,
  showNormalForce: false,
  showShearForce: false,
  showMoments: true,
};

export const examples: ExampleDefinition[] = [
  {
    id: 'welcome',
    viewer: { ...DEFAULT_OVERLAYS, showShearForce: true },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
      domain.createNode('B', [3, 0, 0], [DofID.Dz]);
      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      solver.loadCases[0].createBeamElementUniformEdgeLoad('E1', [0, 10000], true);
    },
  },
  {
    id: 'cantilever',
    viewer: { ...DEFAULT_OVERLAYS },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
      domain.createNode('B', [4, 0, 0], []);
      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      // Positive z points down: the 18 kN acts downward, as the blurb says.
      solver.loadCases[0].createNodalLoad('B', { [DofID.Dx]: 0, [DofID.Dz]: 18000, [DofID.Ry]: 0 });
    },
  },
  {
    // A Warren truss (alternating diagonals, no verticals). The id is older than the title and
    // keys its locale texts and the docs gallery, so it stays.
    id: 'pratt',
    // Axial force labels crowd the small preview cards, so the truss leads with its deflected shape.
    viewer: { ...DEFAULT_OVERLAYS, showMoments: false },
    build: (solver) => {
      const domain = solver.domain;
      const nodes: [string, number[], DofID[]][] = [
        ['A', [0, 0, 0], [DofID.Dx, DofID.Dz]],
        ['B', [3, 0, 0], []],
        ['C', [6, 0, 0], []],
        ['D', [9, 0, 0], [DofID.Dz]],
        ['E', [1.5, 0, -1.8], []],
        ['F', [4.5, 0, -1.8], []],
        ['G', [7.5, 0, -1.8], []],
      ];

      nodes.forEach(([label, coords, dofs]) => domain.createNode(label, coords, dofs));

      const elements: [string, string, string][] = [
        ['E1', 'A', 'B'],
        ['E2', 'B', 'C'],
        ['E3', 'C', 'D'],
        ['E4', 'E', 'F'],
        ['E5', 'F', 'G'],
        ['E6', 'A', 'E'],
        ['E7', 'E', 'B'],
        ['E8', 'B', 'F'],
        ['E9', 'F', 'C'],
        ['E10', 'C', 'G'],
        ['E11', 'G', 'D'],
      ];

      elements.forEach(([label, start, end]) =>
        domain.createBeam2D(label, [start, end], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL)
      );

      ['E', 'F', 'G'].forEach((label) => {
        solver.loadCases[0].createNodalLoad(label, { [DofID.Dx]: 0, [DofID.Dz]: 8000, [DofID.Ry]: 0 });
      });
    },
  },
  {
    id: 'continuous',
    viewer: { ...DEFAULT_OVERLAYS, showShearForce: true },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz]);
      domain.createNode('B', [5, 0, 0], []);
      domain.createNode('C', [11, 0, 0], []);
      domain.createNode('D', [16, 0, 0], [DofID.Dz]);

      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E2', ['B', 'C'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E3', ['C', 'D'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);

      solver.loadCases[0].createBeamElementUniformEdgeLoad('E1', [0, 8000], true);
      solver.loadCases[0].createNodalLoad('C', { [DofID.Dx]: 0, [DofID.Dz]: 20000, [DofID.Ry]: 0 });
      solver.loadCases[0].createBeamElementUniformEdgeLoad('E3', [0, 6000], true);
    },
  },
  {
    id: 'portal',
    viewer: { ...DEFAULT_OVERLAYS },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
      domain.createNode('B', [0, 0, -6], []);
      domain.createNode('C', [8, 0, -6], []);
      domain.createNode('D', [8, 0, 0], [DofID.Dz]);

      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E2', ['B', 'C'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E3', ['C', 'D'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);

      solver.loadCases[0].createBeamElementUniformEdgeLoad('E2', [0, 10000], true);
      solver.loadCases[0].createNodalLoad('C', { [DofID.Dx]: -8000, [DofID.Dz]: 10000, [DofID.Ry]: 0 });
    },
  },
  {
    id: 'temperature',
    viewer: { ...DEFAULT_OVERLAYS },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz]);
      domain.createNode('B', [8, 0, 0], [DofID.Dz]);

      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);

      solver.loadCases[0].createBeamTemperatureLoad('E1', [20, -10, 0]);
    },
  },
  /* ── The modal analysis: masses and the modes they swing in ───────────────────────────────── */
  {
    // One mass on a light cantilever, a single degree of freedom: omega^2 = 3EI / mL^3 by hand
    id: 'massOnCantilever',
    analysis: 'modal',
    viewer: { ...DEFAULT_OVERLAYS, showReactions: false, showMoments: false },
    build: (solver) => {
      const domain = solver.domain;
      domain.createNode('A', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
      domain.createNode('B', [3, 0, 0], []);
      domain.createBeam2D('E1', ['A', 'B'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      solver.loadCases[0].createNodalMass('B', 500);
    },
  },
  {
    // A shear frame: floors far stiffer than the columns, so each storey sways as a whole
    id: 'shearFrame',
    analysis: 'modal',
    viewer: { ...DEFAULT_OVERLAYS, showReactions: false, showMoments: false },
    build: (solver) => {
      const domain = solver.domain;
      domain.createCrossSection(FLOOR_CROSS_SECTION_LABEL, FLOOR_CROSS_SECTION);
      const nodes: [string, number[], DofID[]][] = [
        ['A', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]],
        ['B', [5, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]],
        ['C', [0, 0, -3], []],
        ['D', [5, 0, -3], []],
        ['E', [0, 0, -6], []],
        ['F', [5, 0, -6], []],
      ];
      nodes.forEach(([label, coords, dofs]) => domain.createNode(label, coords, dofs));
      domain.createBeam2D('E1', ['A', 'C'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E2', ['B', 'D'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E3', ['C', 'E'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E4', ['D', 'F'], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
      domain.createBeam2D('E5', ['C', 'D'], EXAMPLE_MATERIAL_LABEL, FLOOR_CROSS_SECTION_LABEL);
      domain.createBeam2D('E6', ['E', 'F'], EXAMPLE_MATERIAL_LABEL, FLOOR_CROSS_SECTION_LABEL);
      // Each floor's mass, half at either end of it
      ['C', 'D', 'E', 'F'].forEach((label) => solver.loadCases[0].createNodalMass(label, 2000));
    },
  },
  {
    // A beam's own mass, in three members so its lowest modes come out close to (n pi / L)^2 sqrt(EI / mu)
    id: 'beamOwnMass',
    analysis: 'modal',
    viewer: { ...DEFAULT_OVERLAYS, showReactions: false, showMoments: false },
    build: (solver) => {
      const domain = solver.domain;
      const n = 3;
      for (let i = 0; i <= n; i++) {
        const bcs = i === 0 ? [DofID.Dx, DofID.Dz] : i === n ? [DofID.Dz] : [];
        domain.createNode(String(i + 1), [2 * i, 0, 0], bcs);
      }
      for (let i = 1; i <= n; i++) {
        domain.createBeam2D(`E${i}`, [String(i), String(i + 1)], EXAMPLE_MATERIAL_LABEL, EXAMPLE_CROSS_SECTION_LABEL);
        solver.loadCases[0].createBeamMass(`E${i}`, 50);
      }
    },
  },
];

export const getExample = (id: string) => examples.find((example) => example.id === id) ?? null;

/** Adds the material and cross section every example refers to. */
export const createExampleLibrary = (solver: Solver) => {
  solver.domain.createCrossSection(EXAMPLE_CROSS_SECTION_LABEL, EXAMPLE_CROSS_SECTION);
  solver.domain.createMaterial(EXAMPLE_MATERIAL_LABEL, EXAMPLE_MATERIAL);
};

/** Builds and solves one example into a fresh solver, for previews and the docs gallery. */
export const buildExampleSolver = (example: ExampleDefinition) => {
  const solver = new LinearStaticSolver();

  createExampleLibrary(solver);
  example.build(solver);
  solver.solve();

  return solver;
};

/** The modal analysis of a vibration example, solved, for its preview; null for a static one */
export const buildExampleModal = (example: ExampleDefinition): ModalSolver | null => {
  if (example.analysis !== 'modal') return null;
  const solver = new ModalSolver();
  createExampleLibrary(solver);
  example.build(solver);
  solver.solve();
  return solver;
};
