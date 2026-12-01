import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { DofID, LinearStaticSolver } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { exportJSON, importJSON, resetModel } from '@/utils';
import { putToolLoad, toolLoadFits, toolTakes } from '@/utils/toolTarget';
import { readEditorModel } from '@/utils/plotDrawing';
import { splitBeamAtNode } from '@/utils/splitBeam';
import { clearForFirstBeam } from '@/utils/firstBeam';
import { parseSerializedModel } from '@/utils/serializeModel';
import { buildExampleModal, buildExampleSolver, examples } from '@/utils/examples';
import { useClipboardStore } from '@/store/clipboard';

const E = 210e9;
const I = 1e-5;

/** A cantilever, 3 m, with a 500 kg mass at its tip and a 10 kN force there too. */
const build = (solver: LinearStaticSolver) => {
  const domain = solver.domain;
  domain.createMaterial('m', { e: E, g: 1e30, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection('cs', { a: 1e-2, iy: I, h: 0.2, k: 1 });
  domain.createNode('1', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  domain.createNode('2', [3, 0, 0], []);
  domain.createBeam2D('b', ['1', '2'], 'm', 'cs');
  solver.loadCases[0].createNodalLoad('2', { [DofID.Dx]: 0, [DofID.Dz]: 10_000, [DofID.Ry]: 0 });
  solver.loadCases[0].createNodalMass('2', 500);
  return solver;
};

/** `solve` is throttled; let each call through as a separate edit would. */
const solve = () => {
  useProjectStore().solve();
  vi.advanceTimersByTime(100);
};

describe('the modal analysis', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
    vi.stubGlobal('APP_VERSION', 'test');
    vi.stubGlobal('APP_COMMIT', 'test');
  });
  afterEach(() => vi.useRealTimers());

  it('is solved only when the viewer shows it, from the same model', () => {
    const store = useProjectStore();
    build(store.solver);
    solve();
    expect(store.modal).toBeNull();
    expect(store.solver.loadCases[0].solved).toBe(true);

    useViewerStore().analysis = 'modal';
    solve();
    // The tip mass bends the cantilever, 3EI / mL^3, and stretches it, EA / mL
    const [bending, axial] = store.modal!.modes;
    expect(bending.omega ** 2).toBeCloseTo((3 * E * I) / (500 * 27), 6);
    expect(axial.omega ** 2 / ((E * 1e-2) / (500 * 3))).toBeCloseTo(1, 9);
    expect(store.mode).toBe(bending);
  });

  it('draws the shown mode at a largest displacement of 1, and starts again at mode 1 when it is gone', () => {
    const store = useProjectStore();
    build(store.solver);
    useViewerStore().analysis = 'modal';
    solve();
    store.modeIndex = 1;
    const shape = store.modeShape!;
    const largest = Math.max(
      ...[...shape.members.values()].flatMap(({ u, w }) => u.map((ui, i) => Math.hypot(ui, w[i])))
    );
    expect(largest).toBeCloseTo(1, 12);
    // The second mode stretches the member: the tip moves along it
    expect(Math.abs(shape.nodes.get('2')![0])).toBeCloseTo(1, 12);

    store.solver.loadCases[0].nodalMassList[0].target = '1';
    solve();
    expect(store.modal!.modes).toEqual([]);
    expect(store.modeIndex).toBe(0);
    expect(store.modeShape).toBeNull();
  });

  it('shows each analysis its own loads', () => {
    const solver = build(new LinearStaticSolver());
    solver.loadCases[0].createBeamMass('b', 22.4);
    expect(readEditorModel(solver).loads.map((l) => l.kind)).toEqual(['nodalForce']);
    expect(readEditorModel(solver, 'modal').loads.map((l) => l.kind)).toEqual(['nodalMass', 'memberMass']);
  });

  it('selects every load and mass with Ctrl+A, so a copy of everything carries them all', () => {
    const store = useProjectStore();
    build(store.solver);
    useViewerStore().analysis = 'modal';
    store.selectAll2();
    expect(store.selection2.nodalLoads).toEqual([0]);
    expect(store.selection2.nodalMasses).toEqual([0]);
  });

  it('refuses masses that are not positive in a link or a file', () => {
    const store = useProjectStore();
    build(store.solver);
    const file = JSON.parse(JSON.stringify(exportJSON()));
    file.domain.loadCases[0].nodalMasses = [{ target: '2', mass: -5 }];
    resetModel();
    importJSON(file);
    expect(store.solver.loadCases[0].nodalMassList).toEqual([]);
    expect(parseSerializedModel(btoa(JSON.stringify({ nm: [['2', -5]] })))).toBeNull();
    expect(parseSerializedModel(btoa(JSON.stringify({ em: [['b', 0]] })))).toBeNull();
  });

  it('leaves no masses behind for the first-beam task', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createBeamMass('b', 22.4);
    useViewerStore().analysis = 'modal';
    clearForFirstBeam(store.solver);
    expect(store.solver.loadCases[0].nodalMassList).toEqual([]);
    expect(store.solver.loadCases[0].elementMassList).toEqual([]);
  });

  it('takes a node’s and a member’s masses with them when they are deleted', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createBeamMass('b', 22.4);
    store.selection2.nodes = ['2'];
    store.deleteSelection2();
    expect(store.solver.loadCases[0].nodalMassList).toEqual([]);
    expect(store.solver.loadCases[0].elementMassList).toEqual([]);
  });

  it('keeps its masses in a project file, and opens a file without any', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createBeamMass('b', 22.4);
    const file = JSON.parse(JSON.stringify(exportJSON()));
    expect(file.domain.loadCases[0].nodalMasses).toEqual([{ target: '2', mass: 500 }]);
    expect(file.domain.loadCases[0].elementMasses).toEqual([{ target: 'b', mass: 22.4 }]);

    resetModel();
    importJSON(file);
    expect(store.solver.loadCases[0].nodalMassList.map((m) => m.mass)).toEqual([500]);
    expect(store.solver.loadCases[0].elementMassList.map((m) => m.mass)).toEqual([22.4]);

    // As every file before masses, and one with a mass that is no number
    delete file.domain.loadCases[0].nodalMasses;
    file.domain.loadCases[0].elementMasses = [{ target: 'b', mass: 'heavy' }];
    resetModel();
    importJSON(file);
    expect(store.solver.loadCases[0].nodalMassList).toEqual([]);
    expect(store.solver.loadCases[0].elementMassList).toEqual([]);
    expect(store.solver.loadCases[0].nodalLoadList).toHaveLength(1);
  });
});

describe('the modal analysis keeps going', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('past a mass left on a member that is gone, as an old link may have one', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createBeamMass('gone', 50);
    useViewerStore().analysis = 'modal';
    solve();
    expect(store.solveDiagnostics.errors).toEqual([]);
    expect(store.modal!.modes[0].omega ** 2).toBeCloseTo((3 * E * I) / (500 * 27), 6);
  });

  it('past a force on a node that is gone, which it does not read', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createNodalLoad('gone', { [DofID.Dx]: 1, [DofID.Dz]: 0, [DofID.Ry]: 0 });
    useViewerStore().analysis = 'modal';
    solve();
    expect(store.solveDiagnostics.errors).toEqual([]);
    expect(store.modal!.modes).toHaveLength(2);

    useViewerStore().analysis = 'static';
    solve();
    expect(store.solveDiagnostics.errors.map((e) => e.code)).toEqual(['NODAL_LOAD_MISSING_TARGET']);
  });

  it('hides the static results while it is on show', () => {
    const store = useProjectStore();
    build(store.solver);
    useViewerStore().analysis = 'modal';
    solve();
    expect(store.solver.loadCases[0].solved).toBe(false);
  });
});

describe('masses go along', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('with both parts of a member that is split', () => {
    const solver = build(new LinearStaticSolver());
    solver.loadCases[0].createBeamMass('b', 22.4);
    solver.domain.createNode('m', [1, 0, 0], []);
    splitBeamAtNode(solver, solver.domain.elements.get('b') as never, 'm');
    expect(solver.loadCases[0].elementMassList.map((m) => [m.target, m.mass])).toEqual([
      ['ba', 22.4],
      ['bb', 22.4],
    ]);
  });

  it('with what is copied and pasted', () => {
    const store = useProjectStore();
    build(store.solver);
    store.solver.loadCases[0].createBeamMass('b', 22.4);
    useClipboardStore().select({
      nodes: ['1', '2'],
      elements: ['b'],
      nodalLoads: [],
      elementLoads: [],
      prescribedBC: [],
      nodalMasses: [0],
      elementMasses: [0],
      dimensions: [],
    });
    useClipboardStore().paste({ x: 0, z: 5 });
    const lc = store.solver.loadCases[0];
    expect(lc.nodalMassList).toHaveLength(2);
    expect(lc.elementMassList).toHaveLength(2);
    const pasted = lc.nodalMassList[1];
    expect(pasted.mass).toBe(500);
    expect(store.solver.domain.nodes.get(pasted.target)!.coords).toEqual([3, 0, 5]);
  });
});

describe('the load tool with masses', () => {
  const solver = build(new LinearStaticSolver());
  const node = { node: solver.domain.nodes.get('2')! };
  const member = { beam: solver.domain.elements.get('b') as never, at: 1 };

  it('puts a point mass on a node only, and a mass per length along a member only', () => {
    expect(toolTakes('load', { kind: 'mass', mass: 1 })).toBe('node');
    expect(toolTakes('load', { kind: 'memberMass', mass: 1 })).toBe('whole-member');
    expect(toolLoadFits(node, { kind: 'mass', mass: 100 })).toBe(true);
    expect(toolLoadFits(member, { kind: 'mass', mass: 100 })).toBe(false);
    expect(toolLoadFits(member, { kind: 'memberMass', mass: 10 })).toBe(true);
    expect(toolLoadFits(node, { kind: 'memberMass', mass: 10 })).toBe(false);
  });

  it('refuses a node held in x and z, where a mass could never move', () => {
    expect(toolLoadFits({ node: solver.domain.nodes.get('1')! }, { kind: 'mass', mass: 100 })).toBe(false);
  });

  it('refuses a mass that is not positive', () => {
    expect(toolLoadFits(node, { kind: 'mass', mass: 0 })).toBe(false);
    expect(toolLoadFits(node, { kind: 'mass', mass: -5 })).toBe(false);
  });

  it('adds them to the load case', () => {
    const lc = solver.loadCases[0];
    putToolLoad(lc, node, { kind: 'mass', mass: 250 });
    putToolLoad(lc, member, { kind: 'memberMass', mass: 12 });
    expect(lc.nodalMassList.map((m) => [m.target, m.mass])).toEqual([
      ['2', 500],
      ['2', 250],
    ]);
    expect(lc.elementMassList.map((m) => [m.target, m.mass])).toEqual([['b', 12]]);
  });
});

describe('the examples', () => {
  it('open in their own analysis: the static ones carry no masses, the vibration ones solve to modes', () => {
    for (const example of examples) {
      const modal = buildExampleModal(example);
      if (example.analysis === 'modal') {
        expect(modal!.modes.length, example.id).toBeGreaterThan(0);
      } else {
        expect(modal, example.id).toBeNull();
        const solver = buildExampleSolver(example);
        expect(solver.loadCases[0].nodalMassList.length + solver.loadCases[0].elementMassList.length).toBe(0);
      }
    }
  });

  it('the mass on a cantilever checks by hand: omega^2 = 3EI / mL^3', () => {
    const modal = buildExampleModal(examples.find((e) => e.id === 'massOnCantilever')!)!;
    const across = modal.modes[0];
    expect(across.omega ** 2 / ((3 * 210000e6 * 8.356e-5) / (500 * 27))).toBeCloseTo(1, 9);
  });
});
