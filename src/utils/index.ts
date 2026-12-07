import { Beam2D, BeamElementTrapezoidalEdgeLoad, BeamMass, Element, NodalLoad, NodalMass, Node } from '@edubeam/fem';
import { availableLocales, i18n } from '../plugins/i18n';
import { useProjectStore } from '../store/project';
import { Command, IKeyValue, undoRedoManager } from '../CommandManager';
import { useViewerStore } from '../store/viewer';
import { useRecentStructuresStore, type RecentStructureReason } from '../store/recentStructures';

import { loadType } from './loadType';
import { ensureDimensionId, createDimensionId } from './id';
import { deserializeModel, parseSerializedModel, serializeModel } from './serializeModel';
import { deserializeShape, serializeShape } from './sectionProperties';
import { createDimensionPoint, createDimensionPointFromNode, type DimensionPoint } from '@/types/dimension';
import { applyNodeLcsAngle, nodeLcsAngle } from './nodalLcs';
import { angle, axisLetters } from './axisConvention';
import { isNumberInputCharacter, parseNumberInput } from './numberInput';
import { nextTick } from 'vue';

export type EntityWithLabel = { label: string & { [key: string]: unknown } };

export { throttle } from './throttle';
export { debounce } from './debounce';

export { serializeModel };
export { deserializeModel };
export { parseSerializedModel };

export { smoothPath } from './smoothPath';
export { loadType } from './loadType';

export { formatScientificNumber, formatCompactNumber } from './formatScientificNumber';

export { nodeLcsAngle, applyNodeLcsAngle } from './nodalLcs';

type ProjectSnapshot = {
  model: string | null;
  selection2: {
    nodes: string[];
    elements: string[];
    nodalLoads: number[];
    elementLoads: number[];
    prescribedBC: number[];
    nodalMasses: number[];
    elementMasses: number[];
    dimensions: string[];
  };
};

let modelMutationDepth = 0;

const captureProjectSnapshot = (): ProjectSnapshot => {
  const projectStore = useProjectStore();

  return {
    model: serializeModel(projectStore.solver, projectStore.dimensions),
    selection2: {
      nodes: [...projectStore.selection2.nodes],
      elements: [...projectStore.selection2.elements],
      nodalLoads: [...projectStore.selection2.nodalLoads],
      elementLoads: [...projectStore.selection2.elementLoads],
      prescribedBC: [...projectStore.selection2.prescribedBC],
      nodalMasses: [...projectStore.selection2.nodalMasses],
      elementMasses: [...projectStore.selection2.elementMasses],
      dimensions: [...projectStore.selection2.dimensions],
    },
  };
};

const restoreProjectSnapshot = (snapshot: ProjectSnapshot) => {
  const projectStore = useProjectStore();

  resetModel();

  if (snapshot.model && !deserializeModel(snapshot.model, projectStore.solver, projectStore.dimensions)) {
    console.error('Could not restore project snapshot');
  }

  // The floating selection panel is deliberately left alone: it is anchored to screen coordinates
  // that mean nothing once the view has moved. `undoModelChange` closes it. What was highlighted
  // does come back.
  projectStore.selection2.nodes = [...snapshot.selection2.nodes];
  projectStore.selection2.elements = [...snapshot.selection2.elements];
  projectStore.selection2.nodalLoads = [...snapshot.selection2.nodalLoads];
  projectStore.selection2.elementLoads = [...snapshot.selection2.elementLoads];
  projectStore.selection2.prescribedBC = [...snapshot.selection2.prescribedBC];
  projectStore.selection2.nodalMasses = [...snapshot.selection2.nodalMasses];
  projectStore.selection2.elementMasses = [...snapshot.selection2.elementMasses];
  projectStore.selection2.dimensions = [...snapshot.selection2.dimensions];
  projectStore.pruneSelection2();

  solve();
};

export const executeModelMutationWithUndo = (mutate: () => void) => {
  if (modelMutationDepth > 0) {
    mutate();
    return;
  }

  const prev = captureProjectSnapshot();

  modelMutationDepth++;

  try {
    mutate();
  } finally {
    modelMutationDepth--;
  }

  // Before the snapshot, so a redo never brings back a selection of something deleted.
  useProjectStore().pruneSelection2();
  const next = captureProjectSnapshot();
  if (prev.model === null || next.model === null || prev.model === next.model) {
    solve();
    return;
  }

  const setCommand = new Command<IKeyValue>(
    (value) => {
      restoreProjectSnapshot((value as { prev: ProjectSnapshot; next: ProjectSnapshot }).next);
    },
    (value) => {
      restoreProjectSnapshot((value as { prev: ProjectSnapshot; next: ProjectSnapshot }).prev);
    },
    { prev, next }
  );

  undoRedoManager.executeCommand(setCommand);
};

/**
 * Empties the model. Materials and cross sections stay unless asked for, as the clear dialog
 * offers keeping them.
 */
export const resetModel = ({ materials = true, crossSections = true } = {}) => {
  const projectStore = useProjectStore();

  for (const loadCase of projectStore.solver.loadCases) {
    loadCase.solved = false;
    loadCase.prescribedBC = [];
    loadCase.nodalLoadList = [];
    loadCase.elementLoadList = [];
    loadCase.nodalMassList = [];
    loadCase.elementMassList = [];
  }

  projectStore.solver.domain.elements.clear();
  projectStore.solver.domain.nodes.clear();
  if (materials) projectStore.solver.domain.materials.clear();
  if (crossSections) projectStore.solver.domain.crossSections.clear();
  projectStore.dimensions = [];
};

/**
 * Replaces the whole model - clearing it, or loading a link, a file or an example over it - as
 * one undoable step, with the model it replaces saved to the recent structures so it survives a
 * reload too. If `replace` throws, the previous model is put back before the error is rethrown,
 * so a broken import never leaves a half-cleared model behind.
 *
 * Returns whether the previous model was saved; an empty or untouched starter model is not.
 */
export const replaceModel = (reason: RecentStructureReason, replace: () => void): boolean => {
  const before = captureProjectSnapshot();

  try {
    // A different model: the old one's labels would select unrelated items in it, or nothing at all.
    executeModelMutationWithUndo(() => {
      useProjectStore().clearSelection2();
      replace();
    });
  } catch (e) {
    if (before.model !== null) restoreProjectSnapshot(before);
    throw e;
  }

  const after = serializeModel(useProjectStore().solver, useProjectStore().dimensions);
  if (after === before.model) return false;

  return useRecentStructuresStore().remember(before.model, reason);
};

/**
 * Undo and redo, with the floating selection panel closed. Reopening it over a model the user has
 * just reverted is not what the gesture asked for, and its screen anchor may be stale by then.
 */
export const undoModelChange = () => {
  undoRedoManager.undo();
  useProjectStore().clearSelection();
};

export const redoModelChange = () => {
  undoRedoManager.redo();
  useProjectStore().clearSelection();
};

export const capitalize = (s: string) => {
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const checkNumber = (e: KeyboardEvent) => {
  if (e.key === 'Escape') if ('activeElement' in document) (document.activeElement as HTMLElement).blur();

  // Android soft keyboards and IMEs report 'Unidentified' or 'Process' and deliver the text
  // separately; blocking those keys would block typing itself. Let them through unjudged. So does
  // an event with no key at all, as Chrome's autofill and some input methods send.
  if (typeof e.key !== 'string' || e.key === 'Unidentified' || e.key === 'Process' || e.isComposing) return;

  // Only a typed character can be wrong. Keys that type nothing - arrows, Tab, Enter, Backspace -
  // and every shortcut, Ctrl/Cmd+Z included, are left to the field.
  if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;

  if (isNumberInputCharacter(e.key)) return;

  e.stopPropagation();
  e.preventDefault();
};

export const download = (filename: string, text: string) => {
  const element = document.createElement('a');
  element.setAttribute('href', 'data:text/plain;charset=utf-8,' + encodeURIComponent(text));
  element.setAttribute('download', filename);

  element.style.display = 'none';
  document.body.appendChild(element);

  element.click();

  document.body.removeChild(element);
};

export const exportJSON = () => {
  const nodes = [...useProjectStore().solver.domain.nodes.values()].map((n) => {
    return {
      label: n.label,
      coords: n.coords,
      bcs: [...n.bcs.values()],
      lcs: n.lcs,
    };
  });

  const elements = [...useProjectStore().beams].map((e) => {
    return {
      label: e.label,
      nodes: e.nodes,
      mat: e.mat,
      cs: e.cs,
      hinges: e.hinges,
    };
  });

  const materials = [...useProjectStore().solver.domain.materials.values()].map((m) => {
    return {
      label: m.label,
      d: m.d,
      e: m.e,
      g: m.g,
      alpha: m.alpha,
    };
  });

  const crossSections = [...useProjectStore().solver.domain.crossSections.values()].map((cs) => {
    return {
      label: cs.label,
      a: cs.a,
      iy: cs.iy,
      h: cs.h,
      k: cs.k,
      ...(cs.shape ? { shape: serializeShape(cs.shape) } : {}),
    };
  });

  const loadCases = [...useProjectStore().solver.loadCases].map((lc) => {
    return {
      label: lc.label,
      nodalLoads: lc.nodalLoadList.map((nl) => {
        return {
          target: nl.target,
          values: nl.values,
          // Only for a load in the node's own axes; files without it are in the global axes
          ...(nl.lcs ? { lcs: true } : {}),
        };
      }),
      elementLoads: lc.elementLoadList.map((el) => {
        const base = {
          type: loadType(el),
          target: el.target,
          lcs: el.lcs,
        };

        if (el instanceof BeamElementTrapezoidalEdgeLoad) {
          return {
            ...base,
            startValues: [...el.startValues],
            endValues: [...el.endValues],
          };
        }

        return {
          ...base,
          values: el.values,
        };
      }),
      prescribedBC: lc.prescribedBC.map((pbc) => {
        return {
          target: pbc.target,
          prescribedValues: pbc.prescribedValues,
        };
      }),
      // Only when there are any, so files without masses stay as they were
      ...(lc.nodalMassList.length > 0
        ? { nodalMasses: lc.nodalMassList.map((m) => ({ target: m.target, mass: m.mass })) }
        : {}),
      ...(lc.elementMassList.length > 0
        ? { elementMasses: lc.elementMassList.map((m) => ({ target: m.target, mass: m.mass })) }
        : {}),
    };
  });

  const dimensions = useProjectStore().dimensions.map((dim) => {
    const id = ensureDimensionId(dim);
    return {
      id,
      distance: dim.distance,
      distanceUnit: dim.distanceUnit ?? 'world',
      points: dim.points.map((point) => ({
        x: point.x,
        y: point.y,
        sourceNodeLabel: point.sourceNodeLabel ?? null,
      })),
    };
  });

  return {
    edubeam: true,
    date: new Date(),
    version: APP_VERSION,
    commit: APP_COMMIT,
    domain: {
      materials,
      crossSections,
      nodes,
      elements,
      loadCases,
    },
    dimensions,
  };
};

/**
 * An element's end hinges as a project.json gives them. Missing or null means none; a pair is read
 * as truthy flags (some files carry 0/1). Anything else rejects the file, as the solver's stability
 * check would otherwise crash on it later.
 */
export const readHinges = (value: unknown, label: unknown): [boolean, boolean] => {
  if (value === undefined || value === null) return [false, false];
  if (Array.isArray(value) && value.length === 2) return [Boolean(value[0]), Boolean(value[1])];
  throw new Error(`Element ${String(label)} has invalid hinges`);
};

export const importJSON = (json: any) => {
  const jObj = json;

  useProjectStore().dimensions = [];

  // Parse materials
  if (jObj.domain.materials) {
    for (const material of jObj.domain.materials) {
      useProjectStore().solver.domain.createMaterial(material.label, material);
    }
  }

  // Parse cross sections
  if (jObj.domain.crossSections) {
    for (const cs of jObj.domain.crossSections) {
      const { shape, ...params } = cs;
      const created = useProjectStore().solver.domain.createCrossSection(cs.label, params);
      const parsed = deserializeShape(shape);
      if (parsed) created.shape = parsed;
    }
  }

  // Parse nodes
  if (jObj.domain.nodes) {
    for (const node of jObj.domain.nodes) {
      const n = useProjectStore().solver.domain.createNode(node.label, node.coords, node.bcs);

      if (node.lcs) n.updateLcs({ locx: node.lcs[0], locy: node.lcs[1] });
    }
  }

  // Parse elements
  if (jObj.domain.elements) {
    for (const element of jObj.domain.elements) {
      useProjectStore().solver.domain.createBeam2D(
        element.label,
        element.nodes,
        element.mat,
        element.cs,
        readHinges(element.hinges, element.label)
      );
    }
  }

  // Parse load cases
  if (jObj.domain.loadCases) {
    for (const loadCase of jObj.domain.loadCases) {
      useProjectStore().solver.loadCases[0].label = loadCase.label;

      for (const nl of loadCase.nodalLoads) {
        useProjectStore().solver.loadCases[0].createNodalLoad(nl.target, nl.values, nl.lcs === true);
      }

      for (const el of loadCase.elementLoads) {
        if (!('type' in el) || el.type === 'udl')
          useProjectStore().solver.loadCases[0].createBeamElementUniformEdgeLoad(el.target, el.values, el.lcs ?? true);
        else if ('type' in el && el.type === 'concentrated')
          useProjectStore().solver.loadCases[0].createBeamConcentratedLoad(el.target, el.values, el.lcs ?? true);
        else if ('type' in el && el.type === 'trapezoidal') {
          const startValues = Array.isArray(el.startValues)
            ? el.startValues
            : Array.isArray(el.values)
              ? el.values
              : [0, 0];
          const endValues = Array.isArray(el.endValues) ? el.endValues : startValues;

          useProjectStore().solver.loadCases[0].createBeamElementTrapezoidalEdgeLoad(
            el.target,
            startValues,
            endValues,
            el.lcs ?? true
          );
        } else if ('type' in el && el.type === 'temperature')
          useProjectStore().solver.loadCases[0].createBeamTemperatureLoad(el.target, el.values);
      }

      for (const pbc of loadCase.prescribedBC) {
        useProjectStore().solver.loadCases[0].createPrescribedDisplacement(pbc.target, pbc.prescribedValues);
      }

      // Files from before masses have neither list; an entry without a finite mass is left out
      const masses = (list: unknown): { target: string; mass: number }[] =>
        (Array.isArray(list) ? (list as unknown[]) : []).flatMap((m: unknown) => {
          if (typeof m !== 'object' || m === null || !('target' in m) || !('mass' in m)) return [];
          const { target, mass } = m;
          return (typeof target === 'string' || typeof target === 'number') &&
            typeof mass === 'number' &&
            Number.isFinite(mass) &&
            mass > 0
            ? [{ target: String(target), mass }]
            : [];
        });
      for (const m of masses(loadCase.nodalMasses)) {
        useProjectStore().solver.loadCases[0].createNodalMass(m.target, m.mass);
      }
      for (const m of masses(loadCase.elementMasses)) {
        useProjectStore().solver.loadCases[0].createBeamMass(m.target, m.mass);
      }
    }
  }

  if (Array.isArray(jObj.dimensions)) {
    const restoredDimensions = [];
    const nodeMap = useProjectStore().solver.domain.nodes;

    for (const dim of jObj.dimensions) {
      if (!dim) continue;

      let points: DimensionPoint[] = [];

      if (Array.isArray(dim.points) && dim.points.length >= 2) {
        points = dim.points.slice(0, 2).map((point) => {
          if (Array.isArray(point) && point.length >= 2) {
            return createDimensionPoint(point[0], point[1]);
          }

          return createDimensionPoint(point.x, point.y, point.sourceNodeLabel ?? null);
        });
      } else if (Array.isArray(dim.nodes) && dim.nodes.length >= 2) {
        const nodes = dim.nodes.map((label) => nodeMap.get(label)).filter((node): node is Node => Boolean(node));
        if (nodes.length !== dim.nodes.length) continue;
        points = nodes.slice(0, 2).map((node) => createDimensionPointFromNode(node));
      }

      if (points.length < 2) continue;

      restoredDimensions.push({
        id: typeof dim.id === 'string' ? dim.id : createDimensionId(),
        distance: typeof dim.distance === 'number' ? dim.distance : 0,
        distanceUnit: dim.distanceUnit === 'pixel' ? 'pixel' : 'world',
        points: [points[0], points[1]] as [DimensionPoint, DimensionPoint],
      });
    }

    useProjectStore().dimensions = restoredDimensions;
  }
};

/**
 * The app settings as local storage holds them, before the store reads them back: `undefined` on a
 * first visit (or storage that cannot be read, which only means the defaults are suggested again),
 * `null` for something stored that is not an object.
 */
export const readStoredAppSettings = (): Record<string, unknown> | null | undefined => {
  let raw: string | null;

  try {
    raw = localStorage.getItem('app');
  } catch {
    return undefined;
  }

  if (raw === null) return undefined;

  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * Whether a store has saved its settings in this browser before, under its id: no on a first visit.
 * Storage that cannot be read counts as a first visit, which only means the defaults are offered.
 */
export const hasStoredSettings = (storeId: string): boolean => {
  try {
    return localStorage.getItem(storeId) !== null;
  } catch {
    return false;
  }
};

/** App locale of a browser language tag, matched on the language alone so cs-CZ opens Czech. */
const appLocaleOf = (tag: string): string | undefined => {
  let locale: Intl.Locale;
  try {
    locale = new Intl.Locale(tag).maximize();
  } catch {
    return undefined;
  }

  // The app's Chinese is Simplified; zh-TW and zh-HK readers keep the English they had before.
  if (locale.language === 'zh') return locale.script === 'Hans' ? 'cn' : undefined;

  return availableLocales.some((l) => l.code === locale.language) ? locale.language : undefined;
};

/** The app locales a browser asks for, in its order of preference, each once. */
export const browserAppLocales = (languages: readonly string[]): string[] => [
  ...new Set(languages.map(appLocaleOf).filter((locale): locale is string => !!locale)),
];

export const suggestLanguage = (languages: readonly string[] = navigator.languages ?? [navigator.language]) =>
  browserAppLocales(languages)[0] ?? 'en';

/**
 * A dialog field's value while it is being typed, for previews: what cannot be read yet (an empty
 * field, a lone minus, half a sum) counts as zero. The field's rules are what stop it being saved.
 */
export const parseFloat2 = (s: string | number) => {
  if (typeof s === 'number') return Number.isFinite(s) ? s : 0;

  const value = parseNumberInput(s);
  return Number.isNaN(value) ? 0 : value;
};

export const setUnsolved = () => {
  useProjectStore().solver.loadCases[0].solved = false;
};

export const solve = () => {
  useProjectStore().solve();
};

export const swapNodes = (el: Beam2D) => {
  executeModelMutationWithUndo(() => {
    setUnsolved();
    el.nodes = el.nodes.reverse();
    el.hinges = [el.hinges[1], el.hinges[0]];
  });
};

/** Connects one end of an element to another node, as an undoable edit. */
export const changeElementNode = (el: Element, end: 0 | 1, node: string | number) => {
  const label = String(node);
  if (el.nodes[end] === label) return;

  executeModelMutationWithUndo(() => {
    setUnsolved();
    el.nodes[end] = label;
  });
};

/**
 * Gives an element another material or cross section, as an undoable edit. Labels stay text: the
 * domain keys both by the label as a string.
 */
export const changeElementProperty = (el: Element, property: 'mat' | 'cs', label: string) => {
  if (el[property] === label) return;

  executeModelMutationWithUndo(() => {
    setUnsolved();
    el[property] = label;
  });
};

/**
 * Puts back the value Vue last rendered into the input. Inline fields show unit converted (and often
 * formatted) values, so rejecting an invalid entry must not write the raw model value into them.
 * The rendered value is kept by the runtime as `_value` when the input is bound with `:value`;
 * the model value is only a fallback for inputs that are not.
 */
const restoreRenderedValue = (el: HTMLInputElement, modelValue: unknown) => {
  const rendered = (el as HTMLInputElement & { _value?: unknown })._value;

  el.value = String(rendered ?? modelValue ?? '');
};

/**
 * After a commit, the field shows the value as the table writes it rather than what was typed: 3*2
 * becomes 6. Vue writes the new value itself when it changed; when it did not, nothing would replace
 * the sum, so the rendered value is put back once Vue has had its turn.
 */
const showCommittedValue = (el: HTMLInputElement, modelValue: unknown) => {
  void nextTick(() => restoreRenderedValue(el, modelValue));
};

/**
 * Where a concentrated load or deformation may sit on its beam: from one node to the other, and
 * never past either.
 *
 * The solver splits the beam at that distance to work out what the load does, so a distance outside
 * it leaves a segment of negative length - which comes back as nonsense rather than as an error.
 * A number too large to hold still means "far past the end", so it lands on the end like any other;
 * only what cannot be read as a number at all leaves the load where it was.
 */
export const positionAlongBeam = (distance: number, length: number, current: number): number =>
  Math.min(Math.max(Number.isNaN(distance) ? current : distance, 0), Math.max(length, 0));

export const changeSetArrayItem = (
  item: unknown,
  set: string,
  value: number,
  el?: HTMLInputElement,
  formatter?: (v: number) => number
) => {
  // Empty or unreadable puts the value back: a field cleared to retype it and left was saved as zero,
  // which could move a node onto another one.
  const val = parseNumberInput(el.value);
  if (!Number.isFinite(val)) return restoreRenderedValue(el, item[set][value]);

  executeModelMutationWithUndo(() => {
    setUnsolved();
    item[set][value] = formatter ? formatter(val) : val;
  });
  showCommittedValue(el, item[set][value]);
};

export const changeRefNumValue = (value: string) => {
  const val = parseNumberInput(value);
  return Number.isNaN(val) ? 0 : val;
};

/**
 * A field hands its rules whatever its model holds: a string, or a number where the template uses
 * `v-model.number`. Returns NaN for anything that is not a number, so the rules can tell the two
 * failure cases apart.
 */
const ruleValueAsNumber = (v: unknown) => {
  if (typeof v === 'number') return v;
  if (typeof v !== 'string') return NaN;

  return parseNumberInput(v);
};

const isEmptyRuleValue = (v: unknown) => v === '' || v === null || v === undefined;

export const numberRules = [
  (v: unknown) => {
    if (isEmptyRuleValue(v)) return i18n.global.t('validators.enterValue');

    if (!Number.isFinite(ruleValueAsNumber(v))) return i18n.global.t('validators.invalidNumber');

    return true;
  },
];

/** Like `numberRules`, but additionally requires a finite value strictly greater than zero. */
export const positiveNumberRules = [
  ...numberRules,
  (v: unknown) => {
    const val = ruleValueAsNumber(v);
    if (!Number.isFinite(val) || val <= 0) return i18n.global.t('validators.positiveNumber');

    return true;
  },
];

/**
 * A rule for a value typed in display units that has to lie within [min, max], e.g. a load position
 * along an element. The bounds have passed through a unit conversion, so a value typed as exactly
 * the displayed maximum may sit a rounding error above it; the tolerance keeps that one valid.
 */
export const rangeRule =
  (min: number, max: number, unit: string) =>
  (v: unknown): string | true => {
    const val = ruleValueAsNumber(v);
    const tolerance = 1e-9 * Math.max(Math.abs(min), Math.abs(max), 1);
    if (Number.isFinite(val) && val >= min - tolerance && val <= max + tolerance) return true;

    // A converted length such as 9.842519685039372 ft reads better trimmed
    const show = (x: number) => `${Number(x.toPrecision(6))}`;
    return i18n.global.t('validators.between', { min: show(min), max: `${show(max)} ${unit}` });
  };

/**
 * Commits a number typed into an inline field. `positive` is for a stiffness (E, G, A, Iy, h, k), which
 * the Add dialogs already require above zero: typed into the table, a zero made the solver crash.
 */
export const changeItem = (
  item: object,
  value: string,
  el?: HTMLInputElement,
  formatter?: (v: number) => number,
  { positive = false }: { positive?: boolean } = {}
) => {
  const val = parseNumberInput(el.value);
  if (!Number.isFinite(val) || (positive && val <= 0)) return restoreRenderedValue(el, item[value]);

  executeModelMutationWithUndo(() => {
    setUnsolved();
    item[value] = formatter ? formatter(val) : val;
  });
  showCommittedValue(el, item[value]);
};

/** Rotates a node's local system, recorded for undo - what every editable angle field commits. */
export const setNodeLcsAngle = (node: Node | undefined, degrees: number) => {
  if (!node) return;

  executeModelMutationWithUndo(() => {
    setUnsolved();
    applyNodeLcsAngle(node, degrees);
  });
};

/**
 * The same, driven by an inline field showing the angle in the chosen axis convention: an
 * unreadable entry puts the shown angle back.
 */
export const changeNodeLcsAngle = (node: Node | undefined, el: HTMLInputElement) => {
  const degrees = parseNumberInput(el.value);
  if (!Number.isFinite(degrees)) return restoreRenderedValue(el, angle(nodeLcsAngle(node)));

  setNodeLcsAngle(node, angle(degrees));
  showCommittedValue(el, angle(nodeLcsAngle(node)));
};

export const changeLabel = (map: string, item: EntityWithLabel, el?: HTMLInputElement) => {
  const label = el.value.trim();
  const prevId = item.label;

  if (label === '' || label === String(prevId)) {
    el.value = String(prevId);
    return;
  }

  if (useProjectStore().solver.domain[map].has(label)) {
    alert(i18n.global.t('warnings.labelInUse', { label }));
    el.value = String(prevId);
    return;
  }

  const _showLoads = useViewerStore().showLoads;
  useViewerStore().showLoads = false;

  executeModelMutationWithUndo(() => {
    setUnsolved();
    relabel(map, item, label);
  });

  useViewerStore().showLoads = _showLoads;
};

/** Everything that names an entity by its label, re-pointed at the new one. */
const relabel = (map: string, item: EntityWithLabel, label: string) => {
  const projectStore = useProjectStore();
  const prevId = item.label;

  item.label = label;
  projectStore.solver.domain[map].set(label, item);

  if (map === 'nodes') {
    for (const element of projectStore.solver.domain.elements.values()) {
      const idtomodify = element.nodes.findIndex((nid) => nid == prevId);
      if (idtomodify > -1) {
        element.nodes[idtomodify] = label;
      }
    }

    // Every list that names a node, and every case - a prescribed displacement left behind by a
    // rename is a load pointing at a node that no longer exists, which the drawing cannot place.
    for (const loadCase of projectStore.solver.loadCases) {
      for (const load of loadCase.nodalLoadList) {
        if (load.target == prevId) load.target = label;
      }

      for (const bc of loadCase.prescribedBC) {
        if (bc.target == prevId) bc.target = label;
      }

      for (const mass of loadCase.nodalMassList) {
        if (mass.target == prevId) mass.target = label;
      }
    }

    for (const dim of projectStore.dimensions) {
      for (const point of dim.points) {
        if (point.sourceNodeLabel == prevId) point.sourceNodeLabel = label;
      }
    }
  }

  if (map === 'elements') {
    for (const loadCase of projectStore.solver.loadCases) {
      for (const load of loadCase.elementLoadList) {
        if (load.target == prevId) load.target = label;
      }

      for (const mass of loadCase.elementMassList) {
        if (mass.target == prevId) mass.target = label;
      }
    }
  }

  if (map === 'materials') {
    for (const element of projectStore.solver.domain.elements.values()) {
      if (element.mat == prevId) {
        element.mat = label;
      }
    }
  }

  if (map === 'crossSections') {
    for (const element of projectStore.solver.domain.elements.values()) {
      if (element.cs == prevId) {
        element.cs = label;
      }
    }
  }

  // Panels and context menus look the selection up by label; left on the old one they find nothing.
  const selectionType = { nodes: 'node', elements: 'element' }[map];
  if (selectionType && projectStore.selection.type === selectionType && projectStore.selection.label == prevId) {
    projectStore.selection.label = label;
  }

  if (map === 'nodes' || map === 'elements') {
    const selected = projectStore.selection2[map];
    const index = selected.findIndex((selectedLabel) => selectedLabel == prevId);
    if (index > -1) selected[index] = label;
  }

  projectStore.solver.domain[map].delete(prevId);
};

export const toggleSet = (item: unknown, set: string, value: number) => {
  executeModelMutationWithUndo(() => {
    setUnsolved();

    if (item[set].has(value)) item[set].delete(value);
    else item[set].add(value);

    item[set] = new Set(item[set].values());
  });
};

export const toggleArray = (item: unknown, set: string, value: number) => {
  executeModelMutationWithUndo(() => {
    setUnsolved();
    item[set][value] = !item[set][value];
  });
};

export const toggleBoolean = (item: unknown, value: string) => {
  executeModelMutationWithUndo(() => {
    setUnsolved();
    item[value] = !item[value];
  });
};

/** Moves a load to another node or element, as one undoable step. */
export const changeLoadTarget = (load: { target: string }, target: string | number) => {
  const label = String(target);
  if (load.target === label) return;

  executeModelMutationWithUndo(() => {
    setUnsolved();
    load.target = label;
  });
};

const removeElementFromModel = (id: string) => {
  setUnsolved();

  // delete element load, and its masses
  for (const lc of useProjectStore().solver.loadCases) {
    for (let i = 0; i < lc.elementLoadList.length; i++) {
      if (lc.elementLoadList[i].target === id) {
        lc.elementLoadList.splice(i, 1);
        i--;
      }
    }
    lc.elementMassList = lc.elementMassList.filter((mass) => mass.target !== id);
  }

  // Remove from selections
  const index = useProjectStore().selection2.elements.indexOf(id);
  if (index > -1) useProjectStore().selection2.elements.splice(index, 1);
  useProjectStore().clearSelection();

  useProjectStore().solver.domain.elements.delete(id);
};

export const deleteElement = (id: string, trackHistory = true) => {
  if (!trackHistory) {
    removeElementFromModel(id);
    return;
  }

  executeModelMutationWithUndo(() => removeElementFromModel(id));
};

const removeNodeFromModel = (id: string) => {
  setUnsolved();
  useProjectStore().clearSelection();

  // delete relevant dimensioning
  const removedDimensionIds: string[] = [];
  useProjectStore().dimensions = useProjectStore().dimensions.filter((dim) => {
    const shouldRemove = dim.points.some((point) => String(point.sourceNodeLabel ?? '') === id);
    if (shouldRemove) removedDimensionIds.push(ensureDimensionId(dim));
    return !shouldRemove;
  });

  if (removedDimensionIds.length > 0) {
    useProjectStore().selection2.dimensions = useProjectStore().selection2.dimensions.filter(
      (dimId) => !removedDimensionIds.includes(dimId)
    );
  }

  // delete elements first
  for (const [key, value] of useProjectStore().solver.domain.elements) {
    if (value.nodes[0] === id || value.nodes[1] === id) {
      removeElementFromModel(key);
    }
  }

  // delete all loads on this node
  for (const loadCase of useProjectStore().solver.loadCases) {
    loadCase.solved = false;
    for (let i = loadCase.nodalLoadList.length - 1; i >= 0; i--) {
      if (loadCase.nodalLoadList[i].target === id) {
        loadCase.nodalLoadList.splice(i, 1);
      }
    }

    for (let i = loadCase.prescribedBC.length - 1; i >= 0; i--) {
      if (loadCase.prescribedBC[i].target === id) {
        loadCase.prescribedBC.splice(i, 1);
      }
    }

    loadCase.nodalMassList = loadCase.nodalMassList.filter((mass) => mass.target !== id);
  }

  // Remove from selections
  const index = useProjectStore().selection2.nodes.indexOf(id);
  if (index > -1) useProjectStore().selection2.nodes.splice(index, 1);
  useProjectStore().clearSelection();

  useProjectStore().solver.domain.nodes.delete(id);
};

export const deleteNode = (id: string, trackHistory = true) => {
  if (!trackHistory) {
    removeNodeFromModel(id);
    return;
  }

  executeModelMutationWithUndo(() => removeNodeFromModel(id));
};

const removeMaterialFromModel = (id: string) => {
  setUnsolved();
  useProjectStore().solver.domain.materials.delete(id);
};

/** Labels of elements that reference the given material. */
export const elementsUsingMaterial = (id: string) =>
  [...useProjectStore().solver.domain.elements.values()]
    .filter((e) => String(e.mat) === String(id))
    .map((e) => e.label);

/** Labels of elements that reference the given cross-section. */
export const elementsUsingCrossSection = (id: string) =>
  [...useProjectStore().solver.domain.elements.values()].filter((e) => String(e.cs) === String(id)).map((e) => e.label);

/** Deletes a material. Refuses (returns `false`) while any element still references it. */
export const deleteMaterial = (id: string, trackHistory = true) => {
  const used = elementsUsingMaterial(id);
  if (used.length > 0) {
    alert(i18n.global.t('validators.materialInUse', { elements: used.join(', ') }, used.length));
    return false;
  }

  if (!trackHistory) {
    removeMaterialFromModel(id);
    return true;
  }

  executeModelMutationWithUndo(() => removeMaterialFromModel(id));
  return true;
};

const removeCrossSectionFromModel = (id: string) => {
  setUnsolved();
  useProjectStore().solver.domain.crossSections.delete(id);
};

/** Deletes a cross-section. Refuses (returns `false`) while any element still references it. */
export const deleteCrossSection = (id: string, trackHistory = true) => {
  const used = elementsUsingCrossSection(id);
  if (used.length > 0) {
    alert(i18n.global.t('validators.crossSectionInUse', { elements: used.join(', ') }, used.length));
    return false;
  }

  if (!trackHistory) {
    removeCrossSectionFromModel(id);
    return true;
  }

  executeModelMutationWithUndo(() => removeCrossSectionFromModel(id));
  return true;
};

/** Removes `load` from `list` by identity; the row index in a (sortable) table is not a model index. */
const removeLoadFromList = (list: unknown[], load: unknown) => {
  const index = list.indexOf(load);
  if (index < 0) return;

  setUnsolved();
  useProjectStore().clearSelection();
  list.splice(index, 1);
};

const removeNodalLoadFromModel = (load: NodalLoad) => {
  removeLoadFromList(useProjectStore().solver.loadCases[0].nodalLoadList, load);
};

export const deleteNodalLoad = (load: NodalLoad, _id?: number, trackHistory = true) => {
  if (!trackHistory) {
    removeNodalLoadFromModel(load);
    return;
  }

  executeModelMutationWithUndo(() => removeNodalLoadFromModel(load));
};

const removeElementLoadFromModel = (load: unknown) => {
  removeLoadFromList(useProjectStore().solver.loadCases[0].elementLoadList, load);
};

export const deleteElementLoad = (load: unknown, _id?: number, trackHistory = true) => {
  if (!trackHistory) {
    removeElementLoadFromModel(load);
    return;
  }

  executeModelMutationWithUndo(() => removeElementLoadFromModel(load));
};

const removePrescribedDisplacementFromModel = (load: unknown) => {
  removeLoadFromList(useProjectStore().solver.loadCases[0].prescribedBC, load);
};

export const deletePrescribedDisplacement = (load: unknown, _id?: number, trackHistory = true) => {
  if (!trackHistory) {
    removePrescribedDisplacementFromModel(load);
    return;
  }

  executeModelMutationWithUndo(() => removePrescribedDisplacementFromModel(load));
};

/** Deletes a mass of the modal analysis, on a node or along a member, as one undoable step. */
export const deleteMass = (mass: NodalMass | BeamMass) => {
  const lc = useProjectStore().solver.loadCases[0];
  executeModelMutationWithUndo(() =>
    removeLoadFromList(mass instanceof NodalMass ? lc.nodalMassList : lc.elementMassList, mass)
  );
};

export const nameBeamForce = (dof: number) => {
  if (dof === 0) return 'X';
  if (dof === 1) return axisLetters().v.toUpperCase();
  if (dof === 2) return 'M';
  if (dof === 3) return 'X';
  if (dof === 4) return axisLetters().v.toUpperCase();
  if (dof === 5) return 'M';
  return '';
};

export function decimalCount(number) {
  // Convert to String
  const numberAsString = number.toString();
  // String Contains Decimal
  if (numberAsString.includes('.')) {
    return numberAsString.split('.')[1].length;
  }
  // String Does Not Contain Decimal
  return 0;
}

export function float2String(v: number) {
  const numDec = decimalCount(v);
  let s = v.toString();
  if (numDec > 15) s = s.substr(0, s.length - 1);

  // now count zeros at end
  let zeros = 0;
  for (let c = 1; c < numDec; c++) {
    if (s[s.length - c] === '0') zeros++;
    else break;
  }

  if (zeros > 0) return parseFloat(s.substr(0, s.length - zeros));

  return v;
}

/**
 * A window too small for the drawing to share: narrower than 600 px, a phone held upright, or lower
 * than 500 px, one held sideways. Measured, so a phone asking for the desktop site counts too.
 */
export const compactScreen = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 599.98px), (max-height: 499.98px)').matches;

/** A phone or a tablet, or a window too narrow or too low to give the bottom bar room as well */
export function isMobile(): boolean {
  const userAgent = navigator.userAgent;
  const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);
  const screenWidth = window.innerWidth || document.documentElement.clientWidth || document.body.clientWidth;

  const mobileScreenWidthThreshold = 768;

  return isMobile || screenWidth < mobileScreenWidthThreshold || compactScreen();
}

export const copyNode = (n: Node, d: { x: number; z: number }) => {
  let newNodeId = n.domain.nodes.size + 1;

  while (n.domain.nodes.has(newNodeId.toString())) {
    newNodeId++;
  }

  // Add node
  n.domain.createNode(newNodeId.toString(), [n.coords[0] + d.x, n.coords[1], n.coords[2] + d.z], [...n.bcs.values()]);

  if (n.hasLcs()) n.domain.nodes.get(newNodeId.toString()).updateLcs({ locx: n.lcs[0], locy: n.lcs[1] });

  return newNodeId.toString();
};
