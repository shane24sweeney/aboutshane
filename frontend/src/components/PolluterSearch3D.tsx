import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Weighing } from '../content/polluterSearch';
import './PolluterSearch3D.css';

interface PolluterSearch3DProps {
  total: number;
  polluter: number;
  steps: Weighing[];
  /** Index into `steps` of the weighing to show; steps.length shows the result. */
  step: number;
}

const COLOURS = {
  suspect: '#58a6ff',
  weighed: '#39c5bb',
  cleared: '#30363d',
  polluter: '#ff6b6b',
  victimPassed: '#3fb950',
  victimFailed: '#ff6b6b',
  victimIdle: '#d29922',
};
const COLUMNS = 8;
/** What a step change does while there is no 3D scene (no WebGL, or before it is built). */
const idle = () => {};

function webglAvailable() {
  try {
    return !!document.createElement('canvas').getContext('webgl');
  } catch {
    return false;
  }
}

/** Where each test box and the victim should be, and what colour, at `step`. */
function layout(total: number, polluter: number, steps: Weighing[], step: number) {
  const weighing = steps[step];
  const done = step >= steps.length;
  return {
    boxes: Array.from({ length: total }, (_, i) => {
      const test = i + 1;
      if (done) return test === polluter ? { colour: COLOURS.polluter, lift: 1.4, scale: 1.15 } : { colour: COLOURS.cleared, lift: 0, scale: 0.6 };
      if (!weighing!.suspects.includes(test)) return { colour: COLOURS.cleared, lift: 0, scale: 0.6 };
      if (weighing!.group.includes(test)) return { colour: COLOURS.weighed, lift: 0.9, scale: 1 };
      return { colour: COLOURS.suspect, lift: 0, scale: 1 };
    }),
    victim: done ? COLOURS.victimFailed : weighing!.failed ? COLOURS.victimFailed : COLOURS.victimPassed,
  };
}

/**
 * The polluter search drawn in 3D: the candidate tests as boxes on a floor, the victim test beside
 * them. Each weighing lifts a group onto the scale, runs it before the victim, and the victim turns
 * red (polluter in the group) or green (not in it); cleared tests sink and grey out. The page says
 * the same thing in words beside it, for screen readers and browsers without WebGL.
 */
function PolluterSearch3D({ total, polluter, steps, step }: PolluterSearch3DProps) {
  const stage = useRef<HTMLDivElement>(null);
  const [supported] = useState(webglAvailable);
  const apply = useRef<(step: number) => void>(idle);

  useEffect(() => {
    const host = stage.current;
    if (!host || !supported) return;
    const stageEl: HTMLDivElement = host;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.15;
    controls.minDistance = 6;
    controls.maxDistance = 40;

    scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(8, 20, 12);
    scene.add(sun);

    const disposables: { dispose: () => void }[] = [];
    const S = 1.2;
    const rows = Math.ceil(total / COLUMNS);
    const x0 = (-(COLUMNS - 1) * S) / 2 - S;
    const z0 = (-(rows - 1) * S) / 2;

    const floorGeometry = new THREE.PlaneGeometry(COLUMNS * S + S * 4, rows * S + S * 1.4);
    const floorMaterial = new THREE.MeshBasicMaterial({ color: '#2a323b' });
    disposables.push(floorGeometry, floorMaterial);
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.position.x = S;
    scene.add(floor);

    const boxGeometry = new THREE.BoxGeometry(0.8, 0.8, 0.8);
    disposables.push(boxGeometry);
    const boxes = Array.from({ length: total }, (_, i) => {
      const material = new THREE.MeshStandardMaterial({ color: COLOURS.suspect, roughness: 0.5 });
      disposables.push(material);
      const mesh = new THREE.Mesh(boxGeometry, material);
      mesh.position.set(x0 + (i % COLUMNS) * S, 0.4, z0 + Math.floor(i / COLUMNS) * S);
      scene.add(mesh);
      return { mesh, material, lift: 0, scale: 1 };
    });

    // The victim: the test that fails after a polluter has run, standing apart on the right.
    const victimGeometry = new THREE.CylinderGeometry(0.55, 0.55, 1.4, 32);
    const victimMaterial = new THREE.MeshStandardMaterial({ color: COLOURS.victimIdle, roughness: 0.4 });
    disposables.push(victimGeometry, victimMaterial);
    const victim = new THREE.Mesh(victimGeometry, victimMaterial);
    victim.position.set(x0 + COLUMNS * S + S * 1.3, 0.7, 0);
    scene.add(victim);

    const label = document.createElement('div');
    label.className = 'grid3d-label pollute3d-victim-label';
    label.textContent = 'Victim test';
    label.setAttribute('aria-hidden', 'true');
    host.appendChild(label);

    camera.position.set(-2, 9, 11);
    controls.target.set(S * 0.6, 0.4, 0);

    // Draws only while something moves (boxes easing to a step, or the view turning after a drag),
    // then rests until the next step, drag or resize: a still scene costs nothing, which matters on
    // phones and on computers drawing WebGL without a graphics chip.
    let frame = 0;
    const wake = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };
    controls.addEventListener('change', wake);

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = host;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      wake();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    apply.current = (at: number) => {
      const target = layout(total, polluter, steps, at);
      target.boxes.forEach((t, i) => {
        const box = boxes[i]!;
        box.material.color.set(t.colour);
        box.lift = t.lift;
        box.scale = t.scale;
      });
      victimMaterial.color.set(target.victim);
      wake();
    };

    const v = new THREE.Vector3();
    function tick() {
      frame = 0;
      // Ease each box toward its place; with reduced motion, jump straight there.
      const ease = reduceMotion ? 1 : 0.15;
      let moving = false;
      for (const box of boxes) {
        const y = 0.4 * box.scale + box.lift;
        const dy = y - box.mesh.position.y;
        const ds = box.scale - box.mesh.scale.x;
        if (Math.abs(dy) > 0.001 || Math.abs(ds) > 0.001) moving = true;
        box.mesh.position.y += dy * ease;
        box.mesh.scale.setScalar(box.mesh.scale.x + ds * ease);
      }
      // True while the view is still turning after a drag (damping).
      if (controls.update()) moving = true;
      renderer.render(scene, camera);
      v.set(victim.position.x, 1.8, victim.position.z).project(camera);
      label.style.transform = `translate(${((v.x + 1) / 2) * stageEl.clientWidth}px, ${((1 - v.y) / 2) * stageEl.clientHeight}px) translate(-50%, -100%)`;
      if (moving) wake();
    }
    tick();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.removeEventListener('change', wake);
      controls.dispose();
      label.remove();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      renderer.domElement.remove();
      apply.current = idle;
    };
  }, [supported, total, polluter, steps]);

  useEffect(() => apply.current(step), [step, steps]);

  return (
    <div className="grid3d pollute3d" ref={stage} data-testid="polluter-search-3d">
      <div className="grid3d-legend" aria-hidden="true">
        {(
          [
            ['Suspect', COLOURS.suspect],
            ['Run before the victim', COLOURS.weighed],
            ['Cleared', COLOURS.cleared],
            ['Polluter', COLOURS.polluter],
          ] as const
        ).map(([name, colour]) => (
          <span key={name}>
            <i style={{ background: colour }} />
            {name}
          </span>
        ))}
      </div>
      <div className="grid3d-hint" aria-hidden="true">
        {supported ? 'Drag to rotate' : ''}
      </div>
      {!supported && <p className="grid3d-fallback">This browser can't draw 3D. The steps beside it say the same thing.</p>}
    </div>
  );
}

export default PolluterSearch3D;
