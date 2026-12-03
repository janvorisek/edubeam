import { describe, expect, it } from 'vitest';
import { DofID, LinearStaticSolver } from '@edubeam/fem';
import { resolveUnits, type PlotLayer } from '@edubeam/plot';
import { buildEditorScene, editorSceneOptions, readEditorModel, type EditorLook } from '@/utils/plotDrawing';
import { applyNodeLcsAngle } from '@/utils/nodalLcs';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const numberFormat = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const look: EditorLook = {
  units: resolveUnits(),
  numberFormat,
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: DEFAULT_DIAGRAM_STYLE,
  supportSize: 1,
  resultLabelMode: 'axis',
};

/** The direction each straight reaction arrow's shaft is drawn along, clockwise on screen, degrees in [0, 360) */
const shafts = (memberAngle: number, nodeAngle = 0): number[] => {
  const solver = new LinearStaticSolver();
  const { domain } = solver;
  domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
  domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e32 });
  const a = domain.createNode('a', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
  if (nodeAngle) applyNodeLcsAngle(a, nodeAngle);
  const t = (memberAngle * Math.PI) / 180;
  domain.createNode('b', [4 * Math.cos(t), 0, 4 * Math.sin(t)], []);
  domain.createBeam2D('1', ['a', 'b'], 'm', 'cs');
  solver.loadCases[0].createNodalLoad('b', { [DofID.Dx]: 8000, [DofID.Dz]: 10000, [DofID.Ry]: 0 });
  solver.solve();

  const items = buildEditorScene(
    readEditorModel(solver),
    editorSceneOptions(look, new Set<PlotLayer>(['members', 'supports', 'reactions']), 50)
  );
  return items.flatMap((item) => {
    if (item.kind !== 'path' || item.group !== 'reactions') return [];
    const [from, to] = item.segments;
    if (item.segments.length !== 2 || from.op !== 'M' || to.op !== 'L') return [];
    const angle = (Math.atan2(to.p.dy - from.p.dy, to.p.dx - from.p.dx) * 180) / Math.PI;
    return [Math.round((angle + 360) % 360) % 360];
  });
};

describe("a clamp's reactions", () => {
  it.each([0, 20, 45, 57, 70, 90, 135, 200, 300])(
    'point against the load, along x and z, with its member at %i degrees',
    (angle) => {
      expect(shafts(angle).sort((p, q) => p - q)).toEqual([180, 270]);
    }
  );

  it('are along the axes of a turned node', () => {
    expect(shafts(57, 30).sort((p, q) => p - q)).toEqual([210, 300]);
  });
});
