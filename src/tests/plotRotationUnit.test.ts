import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { buildStructureScene } from '@edubeam/plot';
import { useEditorLook } from '@/utils/useEditorLook';
import { editorSceneOptions } from '@/utils/plotDrawing';

describe('a prescribed rotation drawn by plot', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('is written in radians, the unit it is typed in, not a thousand times that', () => {
    const look = useEditorLook().value;
    expect(look.units.rotation).toEqual({ symbol: 'rad', scale: 1 });

    const items = buildStructureScene(
      {
        nodes: [{ id: '1', x: 0, z: 0, fixity: { dx: true, dz: true, ry: true }, angle: 0 }],
        members: [],
        loads: [{ kind: 'prescribed', node: '1', ry: 1 }],
      },
      editorSceneOptions(look, new Set(['supports', 'loads']), 50, {})
    );
    const texts = items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    // as a load is labelled: 1, where it used to say 1,000
    expect(texts).toEqual(['1']);
  });
});
