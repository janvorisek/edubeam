import { describe, expect, it } from 'vitest';
import { DofID, LinearStaticSolver } from '@edubeam/fem';
import { resolveUnits, type PlotLayer } from '@edubeam/plot';
import { clampDirection } from '@/utils/clampSymbol';
import { applyNodeLcsAngle } from '@/utils/nodalLcs';
import { buildEditorScene, editorSceneOptions, readEditorModel, type EditorLook } from '@/utils/plotDrawing';
import { DEFAULT_DIAGRAM_STYLE } from '@/utils/diagramStyle';

const at = (degrees: number) => ({ x: Math.cos((degrees * Math.PI) / 180), z: Math.sin((degrees * Math.PI) / 180) });
const degrees = ({ x, z }: { x: number; z: number }) => Math.round((Math.atan2(z, x) * 180) / Math.PI + 360) % 360;

describe("a clamp's symbol", () => {
  it('is turned by a member alone', () => {
    expect(degrees(clampDirection(0, [at(57)]))).toBe(57);
  });

  it('keeps to the axes where members meet', () => {
    expect(degrees(clampDirection(0, [at(-60), at(-90)]))).toBe(270);
    expect(degrees(clampDirection(0, [at(20), at(-5)]))).toBe(0);
  });

  it('stands on the ground where nothing says otherwise', () => {
    expect(degrees(clampDirection(0, []))).toBe(270);
    expect(degrees(clampDirection(0, [at(0), at(180)]))).toBe(270);
  });

  it("is turned by the node's own axes before its member", () => {
    expect(degrees(clampDirection(Math.PI / 6, [at(57)]))).toBe(30);
    expect(degrees(clampDirection(Math.PI / 6, [at(100)]))).toBe(120);
  });

  const wall = (members: readonly number[], nodeAngle = 0) => {
    const solver = new LinearStaticSolver();
    const { domain } = solver;
    domain.createMaterial('m', { e: 210e9, g: 81e9, alpha: 1.2e-5, d: 7850 });
    domain.createCrossSection('cs', { a: 1e-2, iy: 1e-5, h: 0.2, k: 1e32 });
    const a = domain.createNode('a', [0, 0, 0], [DofID.Dx, DofID.Dz, DofID.Ry]);
    if (nodeAngle) applyNodeLcsAngle(a, nodeAngle);
    members.forEach((angle, i) => {
      domain.createNode(`b${i}`, [4 * at(angle).x, 0, 4 * at(angle).z], []);
      domain.createBeam2D(`${i}`, ['a', `b${i}`], 'm', 'cs');
    });
    solver.solve();
    const items = buildEditorScene(
      readEditorModel(solver),
      editorSceneOptions(look, new Set<PlotLayer>(['members', 'supports']), 50)
    ).filter((item) => item.group === 'supports');
    // The wall is the widest of its strokes, and its one line
    const strokes = items.flatMap((item) => (item.kind === 'path' ? [item] : []));
    const widest = strokes.reduce((p, q) => (q.width > p.width ? q : p));
    const [p, q] = widest.segments.flatMap((s) => ('p' in s ? [s.p] : []));
    return { strokes: strokes.length, along: (degrees({ x: q.dx - p.dx, z: q.dy - p.dy }) + 360) % 180 };
  };

  it('is drawn so, once', () => {
    const alone = wall([57]);
    expect(alone.along).toBe(147);
    expect(wall([57], 30)).toEqual({ strokes: alone.strokes, along: 120 });
    expect(wall([-60, -90])).toEqual({ strokes: alone.strokes, along: 0 });
  });
});

const look: EditorLook = {
  units: resolveUnits(),
  numberFormat: new Intl.NumberFormat('en'),
  displacementText: String,
  fontSize: 14,
  resultsScalePx: 48,
  diagramStyle: DEFAULT_DIAGRAM_STYLE,
  supportSize: 1,
  resultLabelMode: 'axis',
};
