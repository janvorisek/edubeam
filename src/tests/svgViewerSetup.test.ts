import { describe, it, expect, beforeEach } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { mount } from '@vue/test-utils';
import { createVuetify } from 'vuetify';
import { DofID } from '@edubeam/fem';
import { MouseMode } from '@/mouse';
import { useAppStore } from '@/store/app';
import { useClipboardStore } from '@/store/clipboard';
import { i18n } from '@/plugins/i18n';
import SVGViewer from '@/components/SVGViewer.vue';
import { useProjectStore } from '@/store/project';
import { useViewerStore } from '@/store/viewer';
import { vi } from 'vitest';
import { defineComponent, h } from 'vue';

/**
 * The drawing hands parts of its state to the overlays that draw on top of it, and a watch or a
 * provide written above the thing it reads throws while the component is being set up - which
 * shows up only as a warning in the console, with the drawing half built. So does a prop handed
 * over with the wrong type. Mounting it here says so as a failure instead.
 */
const mountViewer = () => {
  const errors: unknown[] = [];

  const wrapper = mount(SVGViewer, {
    props: { id: 'viewer' },
    global: {
      plugins: [createVuetify(), i18n],
      config: {
        errorHandler: (e: unknown) => errors.push(e),
        // Vue reports a bad prop or a missing injection as a warning, not an error. Components the
        // harness does not register are the test's own doing and say nothing about the drawing, and
        // left as plain elements they refuse props named like a DOM property (`prefix`).
        warnHandler: (message: string) => {
          if (message.startsWith('Failed to resolve component')) return;
          if (/^Failed setting prop "\w+" on <v-/.test(message)) return;
          errors.push(message);
        },
      },
    },
  });

  return { wrapper, errors };
};

describe('the drawing', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    // The editor's own drawing; the plot renderer, which someone new starts with, is tested below
    useViewerStore().renderer = 'classic';
  });

  it('sets up without an error on an empty model', () => {
    const { wrapper, errors } = mountViewer();

    expect(errors).toEqual([]);
    expect(wrapper.find('svg').exists()).toBe(true);
  });

  it('sets up without an error on a model with something in it', () => {
    const projectStore = useProjectStore();
    const domain = projectStore.solver.domain;

    domain.createNode(1, [0, 0, 0], [DofID.Dx, DofID.Dz]);
    domain.createNode(2, [4, 0, 0], [DofID.Dz]);
    domain.createMaterial(1, { e: 210000e6, g: 8.75e10, alpha: 12e-6, d: 4000 });
    domain.createCrossSection(1, { a: 1, iy: 8.356e-5, iz: 1, dyz: 999991, h: 1, k: 1e32, j: 99999 });
    domain.createBeam2D(1, [1, 2], 1, 1);

    const { wrapper, errors } = mountViewer();

    expect(errors).toEqual([]);
    expect(wrapper.findAll('g.element').length).toBeGreaterThan(0);
  });

  /**
   * A model can hold an element whose node is gone: saved by a version that let one through, or in
   * an old link. The solver reports it; the drawing has to leave it out rather than fail on it.
   */
  const withMissingNode = () => {
    const domain = useProjectStore().solver.domain;

    domain.createNode(1, [0, 0, 0], [DofID.Dx, DofID.Dz]);
    domain.createNode(2, [4, 0, 0], [DofID.Dz]);
    domain.createMaterial(1, { e: 210000e6, g: 8.75e10, alpha: 12e-6, d: 4000 });
    domain.createCrossSection(1, { a: 1, iy: 8.356e-5, iz: 1, dyz: 999991, h: 1, k: 1e32, j: 99999 });
    domain.createBeam2D(1, [1, 2], 1, 1);
    domain.createBeam2D(2, [2, 10], 1, 1);

    const loadCase = useProjectStore().solver.loadCases[0];
    loadCase.createBeamElementUniformEdgeLoad('2', [0, 1000], true);
    loadCase.createBeamConcentratedLoad('2', [0.5, 0, 1000], true);
    loadCase.createBeamTemperatureLoad('2', [10, 0]);
    // and one on an element that is not there at all
    loadCase.createBeamElementUniformEdgeLoad('7', [0, 1000], true);
  };

  it('draws a model with an element whose node is gone, leaving that element out', () => {
    withMissingNode();

    const { wrapper, errors } = mountViewer();

    expect(errors).toEqual([]);
    expect(wrapper.findAll('g.element').length).toBeGreaterThan(0);
  });

  it('previews a paste of such an element without failing on it', async () => {
    withMissingNode();
    useClipboardStore().select({
      nodes: ['1', '2'],
      elements: ['1', '2'],
      nodalLoads: [],
      elementLoads: [],
      prescribedBC: [],
      dimensions: [],
    });

    const { errors } = mountViewer();
    useAppStore().mouseMode = MouseMode.PASTE_CLIPBOARD;
    await new Promise((r) => setTimeout(r, 0));

    expect(errors).toEqual([]);
  });

  describe('by the plot renderer', () => {
    /** The plot drawing reports a model it cannot read or draw as a warning, and draws nothing */
    const plotWarnings = () => {
      const warn = vi.spyOn(console, 'warn');
      return () => warn.mock.calls.filter((call) => String(call[0]).startsWith('[plot renderer]'));
    };

    beforeEach(() => {
      useViewerStore().renderer = 'plot';
    });

    it('draws the model by plot, with its own hit layer, and none of the editor drawing', async () => {
      const warnings = plotWarnings();
      withMissingNode();
      useProjectStore().solve();

      const { wrapper, errors } = mountViewer();
      await new Promise((r) => setTimeout(r, 0));

      expect(errors).toEqual([]);
      expect(warnings()).toEqual([]);
      expect(wrapper.find('.plot-picture').exists()).toBe(true);
      expect(wrapper.findAll('g.element')).toHaveLength(0);
      // The members and nodes are hit where plot draws them, the missing node's element left out
      const hits = wrapper.find('.plot-hits');
      expect(hits.findAll('.member[data-element-id]').map((h) => h.attributes('data-element-id'))).toEqual(['1']);
      expect(hits.findAll('[data-node-id]').map((h) => h.attributes('data-node-id'))).toEqual(['1', '2']);
    });

    it("hits a member's diagrams as the member itself", async () => {
      const projectStore = useProjectStore();
      const domain = projectStore.solver.domain;
      domain.createNode(1, [0, 0, 0], [DofID.Dx, DofID.Dz]);
      domain.createNode(2, [4, 0, 0], [DofID.Dz]);
      domain.createMaterial(1, { e: 210000e6, g: 8.75e10, alpha: 12e-6, d: 4000 });
      domain.createCrossSection(1, { a: 1, iy: 8.356e-5, iz: 1, dyz: 999991, h: 1, k: 1e32, j: 99999 });
      domain.createBeam2D(1, [1, 2], 1, 1);
      projectStore.solver.loadCases[0].createBeamElementUniformEdgeLoad('1', [0, 10e3], true);
      projectStore.solve();

      const { wrapper, errors } = mountViewer();
      await new Promise((r) => setTimeout(r, 0));

      expect(errors).toEqual([]);
      // The moment diagram, on by default: over it, the pointer is over element 1
      const results = wrapper.findAll('.plot-hits .result');
      expect(results.length).toBeGreaterThan(0);
      expect(results.every((h) => h.attributes('data-element-id') === '1')).toBe(true);
    });

    it('previews a paste by plot', async () => {
      const warnings = plotWarnings();
      withMissingNode();
      useClipboardStore().select({
        nodes: ['1', '2'],
        elements: ['1', '2'],
        nodalLoads: [],
        elementLoads: [],
        prescribedBC: [],
        dimensions: [],
      });

      const { wrapper, errors } = mountViewer();
      useAppStore().mouseMode = MouseMode.PASTE_CLIPBOARD;
      await new Promise((r) => setTimeout(r, 0));

      expect(errors).toEqual([]);
      expect(warnings()).toEqual([]);
      expect(wrapper.find('.plot-paste').exists()).toBe(true);
    });
  });
});

/**
 * The tabs mount when first opened. A page opened on Report or Settings asked for its fit before
 * the drawing existed, and the drawing shows only once fitted: it stayed blank on the Viewer tab.
 */
describe('the drawing, mounted after the page asked for its fit', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    useViewerStore().renderer = 'classic';
  });

  it('fits itself as it mounts', async () => {
    const domain = useProjectStore().solver.domain;
    domain.createNode(1, [0, 0, 0], [DofID.Dx, DofID.Dz]);
    domain.createNode(2, [4, 0, 0], [DofID.Dz]);
    domain.createMaterial(1, { e: 210000e6, g: 8.75e10, alpha: 12e-6, d: 4000 });
    domain.createCrossSection(1, { a: 1, iy: 8.356e-5, iz: 1, dyz: 999991, h: 1, k: 1e32, j: 99999 });
    domain.createBeam2D(1, [1, 2], 1, 1);

    const fitContent = vi.fn(async () => true);
    const PanZoom = defineComponent({
      name: 'SVGPanZoom',
      setup(_, { expose, slots }) {
        expose({
          scale: 1,
          fitted: false,
          fitContent,
          centerContent: () => {},
          updateMatrix: () => {},
          zoom: () => {},
        });
        return () => h('div', slots.default?.());
      },
    });

    mount(SVGViewer, {
      props: { id: 'viewer' },
      global: { plugins: [createVuetify(), i18n], stubs: { SvgPanZoom: PanZoom } },
    });
    await new Promise((r) => setTimeout(r, 0));

    expect(fitContent).toHaveBeenCalled();
  });
});
