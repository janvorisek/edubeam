import { describe, it, expect, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import type { Beam2D } from '@edubeam/fem';
import { useProjectStore } from '@/store/project';
import { importJSON, readHinges, resetModel } from '@/utils';
import { validateSolverModel } from '@/utils/validateSolverModel';

/** A project.json with one simply supported beam, its hinges as given */
const projectFile = (hinges?: unknown) => ({
  edubeam: true,
  domain: {
    materials: [{ label: '1', d: 1, e: 210e9, g: 80e9, alpha: 1.2e-5 }],
    crossSections: [{ label: '1', a: 0.01, iy: 1e-4, h: 0.2, k: 1e20 }],
    nodes: [
      { label: '1', coords: [0, 0, 0], bcs: [0, 2] },
      { label: '2', coords: [4, 0, 0], bcs: [2] },
    ],
    elements: [{ label: '1', nodes: ['1', '2'], mat: '1', cs: '1', ...(hinges === undefined ? {} : { hinges }) }],
    loadCases: [{ label: '1', nodalLoads: [], elementLoads: [], prescribedBC: [] }],
  },
});

const hingesOfFirst = () => ([...useProjectStore().solver.domain.elements.values()][0] as Beam2D).hinges;

describe('hinges in a project file', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    resetModel();
  });

  it('reads none when the field is missing or null, as older files have it', () => {
    importJSON(projectFile());
    expect(hingesOfFirst()).toEqual([false, false]);

    resetModel();
    importJSON(projectFile(null));
    expect(hingesOfFirst()).toEqual([false, false]);
    // The stability check walks the hinges and crashed on null
    expect(() => validateSolverModel(useProjectStore().solver)).not.toThrow();
  });

  it('keeps a pair, read as flags', () => {
    importJSON(projectFile([true, false]));
    expect(hingesOfFirst()).toEqual([true, false]);

    resetModel();
    importJSON(projectFile([0, 1]));
    expect(hingesOfFirst()).toEqual([false, true]);
  });

  it('rejects anything else', () => {
    expect(() => readHinges({ 0: true, 1: false }, '1')).toThrow(/invalid hinges/);
    expect(() => readHinges('true,false', '1')).toThrow(/invalid hinges/);
    expect(() => readHinges([true], '1')).toThrow(/invalid hinges/);
  });
});
