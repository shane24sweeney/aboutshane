import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Heavy Pill 3D view, for real (setup.ts swaps it for a stand-in elsewhere), drawing with a
// stand-in for three.js, since jsdom has no WebGL. The stand-in keeps what the view asks of it, so
// these tests read the scene: box colours, heights and sizes, the victim's colour, and the clean-up.
// Playwright checks the real drawing (metrics.spec.ts).

interface SceneMaterial {
  color: { value: string; set(c: string): void };
  dispose: () => void;
}
interface SceneMesh {
  material: SceneMaterial;
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
  scale: { x: number; setScalar(s: number): void };
}

const three = vi.hoisted(() => {
  const state = { meshes: [] as SceneMesh[], disposed: 0, renders: 0, turning: 0, listeners: new Set<() => void>(), renderer: null as null | { domElement: HTMLCanvasElement; disposed: boolean } };
  const vector = () => ({
    x: 0,
    y: 0,
    z: 0,
    set(x: number, y: number, z: number) {
      Object.assign(this, { x, y, z });
      return this;
    },
  });
  class Disposable {
    dispose() {
      state.disposed += 1;
    }
  }
  class Material extends Disposable {
    color: { value: string; set(c: string): void };
    constructor({ color }: { color: string }) {
      super();
      this.color = {
        value: color,
        set(c: string) {
          this.value = c;
        },
      };
    }
  }
  class Mesh {
    position = vector();
    rotation = { x: 0 };
    scale = {
      x: 1,
      setScalar(s: number) {
        this.x = s;
      },
    };
    constructor(
      public geometry: unknown,
      public material: Material,
    ) {
      state.meshes.push(this as unknown as SceneMesh);
    }
  }
  return {
    state,
    module: {
      WebGLRenderer: class {
        domElement = document.createElement('canvas');
        disposed = false;
        constructor() {
          state.renderer = this;
        }
        setPixelRatio() {}
        setSize() {}
        render() {
          state.renders += 1;
        }
        dispose() {
          this.disposed = true;
        }
      },
      Scene: class {
        add() {}
      },
      PerspectiveCamera: class {
        position = vector();
        aspect = 1;
        updateProjectionMatrix() {}
      },
      AmbientLight: class {},
      DirectionalLight: class {
        position = vector();
      },
      PlaneGeometry: Disposable,
      BoxGeometry: Disposable,
      CylinderGeometry: Disposable,
      MeshBasicMaterial: Material,
      MeshStandardMaterial: Material,
      Mesh,
      Vector3: class {
        x = 0;
        y = 0;
        set() {
          return this;
        }
        project() {
          return this;
        }
      },
    },
  };
});

vi.mock('three', () => three.module);
vi.mock('three/examples/jsm/controls/OrbitControls.js', () => ({
  OrbitControls: class {
    target = { set() {} };
    /** True while the view is still turning after a drag: `turning` more frames here. */
    update() {
      if (!three.state.turning) return false;
      three.state.turning -= 1;
      return true;
    }
    addEventListener(_type: string, listener: () => void) {
      three.state.listeners.add(listener);
    }
    removeEventListener(_type: string, listener: () => void) {
      three.state.listeners.delete(listener);
    }
    dispose() {
      three.state.disposed += 1;
    }
  },
}));
vi.unmock('../../frontend/src/components/PolluterSearch3D');
const { default: PolluterSearch3D } = await import('../../frontend/src/components/PolluterSearch3D');
const { weighings } = await import('../../frontend/src/content/polluterSearch');

const STEPS = weighings(32, 23);
const SUSPECT = '#58a6ff';
const WEIGHED = '#39c5bb';
const CLEARED = '#30363d';
const RED = '#ff6b6b';
const GREEN = '#3fb950';

let frames: FrameRequestCallback[];
/** Frames asked for and not drawn yet. */
let pending: FrameRequestCallback[];

beforeEach(() => {
  three.state.meshes = [];
  three.state.disposed = 0;
  three.state.renders = 0;
  three.state.turning = 0;
  three.state.listeners.clear();
  frames = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as RenderingContext);
  pending = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    pending.push(callback);
    return frames.push(callback);
  });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

/** Draws up to `n` more frames, stopping when the view asks for no more. */
function draw(n: number) {
  for (let i = 0; i < n && pending.length; i += 1) pending.shift()!(0);
}

// The scene's meshes, in the order the view adds them: the floor, the 32 tests, then the victim.
const boxes = () => three.state.meshes.slice(1, 33);
const victim = () => three.state.meshes[33]!;
const colours = () => boxes().map((box) => box.material.color.value);

describe('the Heavy Pill 3D view', () => {
  it('lifts the group being run, and colours the victim by how it did', () => {
    const { rerender } = render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={0} />);
    const stage = screen.getByTestId('polluter-search-3d');
    expect(stage.querySelector('canvas')).toBe(three.state.renderer!.domElement);
    expect(stage).toHaveTextContent('Drag to rotate');
    expect(stage.querySelector('.pollute3d-victim-label')).toHaveTextContent('Victim test');
    expect(three.state.meshes).toHaveLength(34);

    // Run 1: tests 1–16 lifted onto the scale, 17–32 waiting; the victim passed.
    expect(colours()).toEqual([...Array(16).fill(WEIGHED), ...Array(16).fill(SUSPECT)]);
    expect(victim().material.color.value).toBe(GREEN);
    draw(60);
    expect(boxes()[0]!.position.y).toBeCloseTo(1.3, 2);
    expect(boxes()[31]!.position.y).toBeCloseTo(0.4, 2);

    // Run 3: tests 1–16 are cleared and shrink; 17–24 are run; the victim failed.
    rerender(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={2} />);
    expect(colours().slice(0, 16)).toEqual(Array(16).fill(CLEARED));
    expect(colours().slice(16, 24)).toEqual(Array(8).fill(WEIGHED));
    expect(colours().slice(24)).toEqual(Array(8).fill(SUSPECT));
    expect(victim().material.color.value).toBe(RED);
    draw(60);
    expect(boxes()[0]!.scale.x).toBeCloseTo(0.6, 2);
    expect(boxes()[0]!.position.y).toBeCloseTo(0.24, 2);
  });

  it('when found, raises the polluter alone in red', () => {
    render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={STEPS.length} />);
    expect(colours().filter((c) => c === RED)).toHaveLength(1);
    expect(colours()[22]).toBe(RED);
    expect(victim().material.color.value).toBe(RED);
    draw(80);
    expect(boxes()[22]!.position.y).toBeCloseTo(0.4 * 1.15 + 1.4, 2);
    expect(boxes()[22]!.scale.x).toBeCloseTo(1.15, 2);
  });

  it('jumps straight to each step for visitors who ask for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={STEPS.length} />);
    draw(1);
    expect(boxes()[22]!.position.y).toBeCloseTo(1.86, 5);
    expect(boxes()[0]!.scale.x).toBe(0.6);
  });

  it('rests when nothing moves, and wakes for a new step and a drag', () => {
    const { rerender } = render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={0} />);
    draw(500);
    expect(pending).toEqual([]);
    const settled = three.state.renders;

    rerender(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={1} />);
    expect(pending).toHaveLength(1);
    draw(500);
    expect(pending).toEqual([]);
    expect(three.state.renders).toBeGreaterThan(settled + 10);

    // A drag: the controls report changes, then keep turning for a few frames (damping). Two
    // changes before the next frame still ask for only one.
    const beforeDrag = three.state.renders;
    three.state.turning = 3;
    for (const listener of three.state.listeners) listener();
    for (const listener of three.state.listeners) listener();
    expect(pending).toHaveLength(1);
    draw(500);
    expect(three.state.renders - beforeDrag).toBe(4);
    expect(pending).toEqual([]);
  });

  it('cleans up after itself when the page leaves', () => {
    const { unmount } = render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={0} />);
    const stage = screen.getByTestId('polluter-search-3d');
    expect(three.state.listeners.size).toBe(1);
    unmount();
    expect(cancelAnimationFrame).toHaveBeenCalled();
    expect(three.state.listeners.size).toBe(0);
    expect(three.state.renderer!.disposed).toBe(true);
    // 2 geometries and materials for the floor and victim, 1 box geometry, 32 box materials, the controls.
    expect(three.state.disposed).toBe(2 + 2 + 1 + 32 + 1);
    expect(stage.querySelector('canvas, .pollute3d-victim-label')).toBeNull();
  });

  it('falls back to words in a browser that throws when asked for WebGL', { tags: ['negative'] }, () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('WebGL blocked');
    });
    render(<PolluterSearch3D total={32} polluter={23} steps={STEPS} step={0} />);
    expect(screen.getByTestId('polluter-search-3d')).toHaveTextContent("This browser can't draw 3D. The steps beside it say the same thing.");
    expect(three.state.meshes).toEqual([]);
  });
});
