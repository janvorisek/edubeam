// Utilities
import { defineStore } from 'pinia';
import { LinearStaticSolver, ModalSolver, Beam2D } from '@edubeam/fem';
import { ref, computed, reactive, shallowRef } from 'vue';
import { max, min } from 'mathjs';
import {
  deleteElement,
  deleteNode,
  deserializeModel,
  executeModelMutationWithUndo,
  serializeModel,
  throttle,
} from '@/utils';
import { ensureDimensionId } from '@/utils/id';
import { isDrawableBeam } from '@/utils/drawableBeam';
import { inPlaneValues } from '@/utils/dofValues';
import type { DimensionLine } from '@/types/dimension';
import {
  emptyDiagnostics,
  findMechanismIssues,
  solveIssue,
  validateSolverModel,
  type SolveDiagnostics,
  type SolveIssue,
} from '@/utils/validateSolverModel';
import { i18n } from '@/plugins/i18n';
import { useViewerStore } from './viewer';

/** Errors about forces alone, which the modal analysis does not read */
const FORCE_ONLY_ERRORS: ReadonlySet<string> = new Set([
  'NODAL_LOAD_MISSING_TARGET',
  'PRESCRIBED_DISPLACEMENT_MISSING_TARGET',
  'ELEMENT_LOAD_MISSING_TARGET',
]);

export const useProjectStore = defineStore(
  'project',
  () => {
    const _solver = ref('');
    const solver = ref(new LinearStaticSolver());

    /**
     * The modal analysis of the same model, solved on a copy of it: the editor's solver stays the
     * one every load list, selection index and diagnostic refers to. Null unless the viewer shows
     * the modal analysis and the model solved.
     */
    const modal = shallowRef<ModalSolver | null>(null);
    /** The mode shown, an index into `modal.modes` (lowest frequency first). */
    const modeIndex = ref(0);
    const mode = computed(() => modal.value?.modes[modeIndex.value] ?? null);

    /**
     * The shown mode along every member and at every node, in global axes, scaled so its largest
     * displacement is 1: worked out once per mode, as the animation only rescales it.
     */
    const modeShape = computed(() => {
      const m = modal.value;
      const current = mode.value;
      if (!m || !current) return null;

      const NSEG = 16;
      const members = new Map<string, { u: number[]; w: number[] }>();
      const nodes = new Map<string, [number, number]>();
      let largest = 0;
      for (const element of m.domain.elements.values()) {
        const shape = (element as Beam2D).computeGlobalModeShape(current, NSEG);
        members.set(element.label, shape);
        for (let i = 0; i <= NSEG; i++) largest = Math.max(largest, Math.hypot(shape.u[i], shape.w[i]));
        // From the member's ends, which are in global axes; a node's own may be a rotated support's
        nodes.set(element.nodes[0], [shape.u[0], shape.w[0]]);
        nodes.set(element.nodes[1], [shape.u[NSEG], shape.w[NSEG]]);
      }
      if (!(largest > 0)) return null;
      for (const shape of members.values()) {
        shape.u = shape.u.map((v) => v / largest);
        shape.w = shape.w.map((v) => v / largest);
      }
      for (const [label, [dx, dz]] of nodes) nodes.set(label, [dx / largest, dz / largest]);
      return { members, nodes };
    });

    const defoScale = ref(1);
    const normalForceScale = ref(1);
    const bendingMomentScale = ref(1);
    const shearForceScale = ref(1);

    const selection: {
      label: number | string | null;
      type: string | null;
      x: number;
      y: number;
    } = reactive({
      label: null,
      type: null,
      x: -999,
      y: -999,
    });

    const selection2 = reactive<{
      nodes: string[];
      elements: string[];
      nodalLoads: number[];
      elementLoads: number[];
      prescribedBC: number[];
      /** Masses of the modal analysis: indices into nodalMassList and elementMassList */
      nodalMasses: number[];
      elementMasses: number[];
      dimensions: string[];
    }>({
      nodes: [],
      elements: [],
      nodalLoads: [],
      elementLoads: [],
      prescribedBC: [],
      nodalMasses: [],
      elementMasses: [],
      dimensions: [],
    });

    const clearSelection = () => {
      selection.label = null;
      selection.type = null;
      selection.x = -999;
      selection.y = -999;
    };

    const clearSelection2 = () => {
      selection2.nodes = [];
      selection2.elements = [];
      selection2.nodalLoads = [];
      selection2.elementLoads = [];
      selection2.prescribedBC = [];
      selection2.nodalMasses = [];
      selection2.elementMasses = [];
      selection2.dimensions = [];
    };

    /**
     * Drops whatever the selection names that the model no longer has. Clearing the model, a delete
     * or an undo can take an item away while it is selected, and the panels that list the selection
     * look each one up.
     */
    const pruneSelection2 = () => {
      const { domain } = solver.value;
      const loadCase = solver.value.loadCases[0];
      const dimensionIds = new Set(dimensions.value.map((dim) => dim.id));

      // The same array back when nothing went, so the panels listing the selection are not redrawn.
      const keep = <T>(items: T[], exists: (item: T) => boolean) => {
        const kept = items.filter(exists);
        return kept.length === items.length ? items : kept;
      };

      selection2.nodes = keep(selection2.nodes, (label) => domain.nodes.has(label));
      selection2.elements = keep(selection2.elements, (label) => domain.elements.has(label));
      selection2.nodalLoads = keep(selection2.nodalLoads, (i) => i < (loadCase?.nodalLoadList.length ?? 0));
      selection2.elementLoads = keep(selection2.elementLoads, (i) => i < (loadCase?.elementLoadList.length ?? 0));
      selection2.prescribedBC = keep(selection2.prescribedBC, (i) => i < (loadCase?.prescribedBC.length ?? 0));
      selection2.nodalMasses = keep(selection2.nodalMasses, (i) => i < (loadCase?.nodalMassList.length ?? 0));
      selection2.elementMasses = keep(selection2.elementMasses, (i) => i < (loadCase?.elementMassList.length ?? 0));
      selection2.dimensions = keep(selection2.dimensions, (id) => dimensionIds.has(id));
    };

    const isAnythingSelected2 = () => {
      return (
        selection2.nodes.length > 0 ||
        selection2.elements.length > 0 ||
        selection2.nodalLoads.length > 0 ||
        selection2.elementLoads.length > 0 ||
        selection2.prescribedBC.length > 0 ||
        selection2.nodalMasses.length > 0 ||
        selection2.elementMasses.length > 0 ||
        selection2.dimensions.length > 0
      );
    };

    const hover: {
      label: number | string | null;
      type: string | null;
      x: number;
      y: number;
    } = {
      label: null,
      type: null,
      x: -999,
      y: -999,
    };

    const nodes = computed(() => {
      return [...solver.value.domain.nodes.values()];
    });

    const materials = computed(() => {
      return [...solver.value.domain.materials.values()];
    });

    const crossSections = computed(() => {
      return [...solver.value.domain.crossSections.values()];
    });

    const solveDiagnostics = ref<SolveDiagnostics>(emptyDiagnostics());

    /**
     * Kinds of warning the user closed, for this session. Closing says "I know about unconnected
     * nodes", not "about node 5": adding nodes one at a time would otherwise bring the same
     * warning straight back. A different kind still shows, and errors cannot be dismissed at all,
     * they are why there are no results.
     */
    const dismissedWarnings = ref<string[]>([]);

    const visibleWarnings = computed(() =>
      solveDiagnostics.value.warnings.filter((issue) => !dismissedWarnings.value.includes(issue.code))
    );

    const dismissWarnings = () => {
      dismissedWarnings.value = [
        ...new Set([...dismissedWarnings.value, ...solveDiagnostics.value.warnings.map((issue) => issue.code)]),
      ];
    };

    const beams = computed(() => {
      const domain = solver.value.domain;
      return [...domain.elements.values()].filter((e) => isDrawableBeam(domain, e));
    });

    const _solve = () => {
      solver.value.codeNumberGenerated = false;
      modal.value = null;

      const validated = validateSolverModel(solver.value);
      // The modal analysis reads no forces: a force on something gone is no error of its
      const diagnostics =
        useViewerStore().analysis === 'modal'
          ? { ...validated, errors: validated.errors.filter((issue) => !FORCE_ONLY_ERRORS.has(issue.code)) }
          : validated;
      solveDiagnostics.value = diagnostics;

      if (diagnostics.errors.length > 0 || diagnostics.incomplete.length > 0) {
        solver.value.loadCases[0].solved = false;
        return;
      }

      if (diagnostics.errors.length < validated.errors.length) {
        // The static solve would fail on those forces; the modal one does not need it
        solver.value.loadCases[0].solved = false;
        solveModal();
        return;
      }

      if (solver.value.domain.elements.size === 0 || solver.value.domain.nodes.size === 0) return;

      const failWith = (...issues: SolveIssue[]) => {
        solveDiagnostics.value = { ...diagnostics, errors: [...diagnostics.errors, ...issues] };
        solver.value.loadCases[0].solved = false;
      };

      try {
        solver.value.solve();
      } catch (e) {
        // mathjs reports an exactly singular system, which for a structure means a mechanism.
        const isSingular = /singular/i.test(e instanceof Error ? e.message : String(e));

        failWith(
          isSingular
            ? solveIssue(
                'error',
                'SINGULAR_STIFFNESS_MATRIX',
                () => i18n.global.t('solveDiagnostics.issues.singularMatrix'),
                { summary: () => i18n.global.t('solveDiagnostics.issues.singularMatrixShort') }
              )
            : solveIssue('error', 'SOLVER_RUNTIME_EXCEPTION', () =>
                i18n.global.t('solveDiagnostics.issues.solverFailed')
              )
        );
        return;
      }

      // Insufficient supports are already reported by validateSolverModel before we get here.
      // What is left is a structure that is restrained on paper but still a mechanism, which
      // the solver answers with runaway displacements rather than an exception.
      const mechanismIssues = findMechanismIssues(solver.value);

      if (mechanismIssues.length > 0) {
        failWith(...mechanismIssues);
        return;
      }

      let maxDefo = 1e-32; //Math.max(Math.abs(max(r)), Math.abs(min(r)));
      let maxNormalForce = 1e-32;
      let maxBendingMoment = 1e-32;
      let maxShearForce = 1e-32;

      for (const beam of solver.value.domain.elements.values()) {
        const def = (beam as Beam2D).computeGlobalDefl(solver.value.loadCases[0], 10);

        const n = (beam as Beam2D).computeNormalForce(solver.value.loadCases[0], 10).N as number[];
        const v = (beam as Beam2D).computeShearForce(solver.value.loadCases[0], 10).V as number[];
        const m = (beam as Beam2D).computeBendingMoment(solver.value.loadCases[0], 10).M as number[];

        maxDefo = Math.max(
          maxDefo,
          Math.abs(max(def.u)),
          Math.abs(min(def.u)),
          Math.abs(max(def.w)),
          Math.abs(min(def.w))
        );

        maxNormalForce = Math.max(maxNormalForce, Math.abs(max(n)), Math.abs(min(n)));

        maxBendingMoment = Math.max(maxBendingMoment, Math.abs(max(m)), Math.abs(min(m)));

        maxShearForce = Math.max(maxShearForce, Math.abs(max(v)), Math.abs(min(v)));
      }

      if (maxDefo === 1e-32 && solver.value.loadCases[0].prescribedBC.length > 0) {
        for (const bc of solver.value.loadCases[0].prescribedBC) {
          const { 0: ux, 2: uz } = inPlaneValues(bc.prescribedValues);
          maxDefo = Math.max(maxDefo, Math.abs(ux), Math.abs(uz));
        }
      }

      // Every diagram is scaled to its own largest value, which turns a quantity that is zero -
      // no normal force in a beam, say - into a full height plot of floating point dust. Such a
      // quantity gets no scale at all, so it is drawn flat on its axis.
      const NEGLIGIBLE_RATIO = 1e-6;
      const largestForce = Math.max(maxNormalForce, maxShearForce, maxBendingMoment);

      const scaleFor = (value: number, reference: number) => (value > reference * NEGLIGIBLE_RATIO ? 1 / value : 0);

      useProjectStore().defoScale = maxDefo > 1e-30 ? 1 / maxDefo : 0;
      useProjectStore().normalForceScale = scaleFor(maxNormalForce, largestForce);
      useProjectStore().bendingMomentScale = scaleFor(maxBendingMoment, largestForce);
      useProjectStore().shearForceScale = scaleFor(maxShearForce, largestForce);

      solveModal();
    };

    /**
     * The natural modes of the model the static solve just accepted, when the viewer shows them.
     * Its masses are loads like any other, so a copy through the share-link format carries them.
     */
    const solveModal = () => {
      if (useViewerStore().analysis !== 'modal') return;
      // The static results stay behind the modal analysis: no tooltip, readout or table shows
      // displacements and forces of loads it does not apply
      solver.value.loadCases[0].solved = false;

      const copy = new ModalSolver();
      deserializeModel(serializeModel(solver.value, []), copy, []);
      // A mass on a node or member that is gone (left by a version that did not move it along) is
      // left out, as the drawing leaves it out, rather than failing the whole analysis
      const lc = copy.loadCases[0];
      lc.nodalMassList = lc.nodalMassList.filter((m) => copy.domain.nodes.has(m.target));
      lc.elementMassList = lc.elementMassList.filter((m) => copy.domain.elements.has(m.target));
      try {
        copy.solve();
      } catch (e) {
        // A part without mass that moves freely is a mechanism, as the static solve would call it;
        // anything else is the solver failing, and is reported as that
        // (fem throws RangeError for a missing entity too, so the message tells them apart)
        const mechanism = /mechanism|positive definite/i.test(e instanceof Error ? e.message : String(e));
        solveDiagnostics.value = {
          ...solveDiagnostics.value,
          errors: [
            ...solveDiagnostics.value.errors,
            mechanism
              ? solveIssue(
                  'error',
                  'SINGULAR_STIFFNESS_MATRIX',
                  () => i18n.global.t('solveDiagnostics.issues.singularMatrix'),
                  {
                    summary: () => i18n.global.t('solveDiagnostics.issues.singularMatrixShort'),
                  }
                )
              : solveIssue('error', 'SOLVER_RUNTIME_EXCEPTION', () =>
                  i18n.global.t('solveDiagnostics.issues.solverFailed')
                ),
          ],
        };
        return;
      }
      modal.value = copy;
      if (modeIndex.value >= copy.modes.length) modeIndex.value = 0;
    };

    const solve = throttle(_solve, 50);

    const selectAll2 = () => {
      clearSelection2();

      for (const node of solver.value.domain.nodes.values()) {
        selection2.nodes.push(node.label);
      }

      for (const element of solver.value.domain.elements.values()) {
        selection2.elements.push(element.label);
      }

      // Every load and mass, whichever analysis is on show: a copy of everything carries them all
      const lc = solver.value.loadCases[0];
      const indices = (list: unknown[]) => list.map((_, i) => i);
      selection2.nodalLoads = indices(lc.nodalLoadList);
      selection2.elementLoads = indices(lc.elementLoadList);
      selection2.prescribedBC = indices(lc.prescribedBC);
      selection2.nodalMasses = indices(lc.nodalMassList);
      selection2.elementMasses = indices(lc.elementMassList);

      for (const dim of dimensions.value) {
        selection2.dimensions.push(ensureDimensionId(dim));
      }
    };

    const deleteSelection2 = () => {
      executeModelMutationWithUndo(() => {
        const loadCase = solver.value.loadCases[0];

        // The selected loads by what they are, not where they sit: deleting a node or an element
        // takes its loads with it, the rest of a list closes up, and the indices selected before
        // then name other loads - a window around one structure deleted a load on another.
        const picked = <T>(list: T[], indices: number[]) =>
          indices.map((i) => list[i]).filter((item): item is T => item !== undefined);
        const nodalLoads = picked(loadCase.nodalLoadList, selection2.nodalLoads);
        const elementLoads = picked(loadCase.elementLoadList, selection2.elementLoads);
        const prescribedBC = picked(loadCase.prescribedBC, selection2.prescribedBC);
        const nodalMasses = picked(loadCase.nodalMassList, selection2.nodalMasses);
        const elementMasses = picked(loadCase.elementMassList, selection2.elementMasses);

        let toDelete = [];
        for (const element of selection2.elements) {
          toDelete.push(element);
        }

        for (const element of toDelete) {
          deleteElement(element, false);
        }

        toDelete = [];
        for (const node of selection2.nodes) {
          toDelete.push(node);
        }

        for (const node of toDelete) {
          deleteNode(node, false);
        }

        // whatever of them a node or an element did not already take with it
        const remove = <T>(list: T[], items: T[]) => {
          for (const item of items) {
            const i = list.indexOf(item);
            if (i === -1) continue;

            loadCase.solved = false;
            list.splice(i, 1);
          }
        };

        remove(loadCase.nodalLoadList, nodalLoads);
        remove(loadCase.elementLoadList, elementLoads);
        remove(loadCase.prescribedBC, prescribedBC);
        remove(loadCase.nodalMassList, nodalMasses);
        remove(loadCase.elementMassList, elementMasses);

        if (selection2.dimensions.length > 0) {
          const toDelete = new Set(selection2.dimensions);
          dimensions.value = dimensions.value.filter((dim) => !toDelete.has(ensureDimensionId(dim)));
        }

        clearSelection();
        clearSelection2();
      });
    };

    const dimensions = ref<DimensionLine[]>([]);

    return {
      solve,
      selection,
      selection2,
      clearSelection,
      clearSelection2,
      pruneSelection2,
      deleteSelection2,
      selectAll2,
      isAnythingSelected2,
      hover,
      _solver,
      solver,
      modal,
      modeIndex,
      mode,
      modeShape,
      defoScale,
      normalForceScale,
      bendingMomentScale,
      shearForceScale,

      nodes,
      beams,
      materials,
      crossSections,
      dimensions,
      solveDiagnostics,
      visibleWarnings,
      dismissWarnings,
    };
  },
  {
    persist: {
      pick: ['solver', 'dimensions', '_solver'],
      serializer: {
        serialize: (value) => {
          return serializeModel(value.solver, value.dimensions);
        },
        deserialize: (value) => {
          if (value === undefined) return { _solver: '' };
          return { _solver: value };
        },
      },
      afterHydrate: (ctx) => {
        // console.log(ctx.store.$state);
        if (ctx.store._solver === '') return;

        try {
          deserializeModel(ctx.store._solver, ctx.store.solver, ctx.store.dimensions);
        } catch (e) {
          console.error(e);
        }
      },
    },
  }
);
