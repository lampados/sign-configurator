// Page of the anchoring test kit: the coupon for the threaded-insert seats (anchorTestGeometry.ts)
// and the three mount heads that screw into them (geometry/mounts.ts).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { meshToStl, type StlMesh } from '../export/stl';
import { MOUNT_DEFAULTS, MOUNT_KINDS, buildMountHead, type MountKind, type MountParams } from '../geometry/mounts';
import {
  ANCHOR_TEST_DEFAULTS,
  buildAnchorTest,
  type AnchorTestParams,
  type SeatMode,
} from './anchorTestGeometry';

const NUMBER_KEYS = [
  'INSERT_D',
  'INSERT_L',
  'SEAT_D_FIRST',
  'SEAT_D_STEP',
  'SEAT_COUNT',
  'SEAT_EXTRA_DEPTH',
  'SEAT_SKIN',
  'BOSS_WALL',
  'GROOVE_W_FIRST',
  'GROOVE_W_STEP',
  'GROOVE_COUNT',
  'GROOVE_DEPTH',
  'GROOVE_LIP',
  'GROOVE_HOLE_D',
  'CHANNEL_W',
  'CHANNEL_DEPTH',
  'WALL',
  'FLOOR',
] as const satisfies readonly (keyof AnchorTestParams)[];
const MOUNT_KEYS = [
  'FIX_HOLE_D',
  'FIX_HEAD_D',
  'STANDOFF',
  'WALL_HEAD_D',
  'WALL_SHANK_D',
  'SKADIS_SLOT_W',
  'SKADIS_SLOT_H',
  'SKADIS_BOARD_T',
  'MAGNET_D',
  'MAGNET_T',
  'MAGNET_LIP',
] as const satisfies readonly (keyof MountParams)[];
const HEAD_LABELS: Record<MountKind, string> = { wall: 'Wall', skadis: 'SKÅDIS', magnet: 'Magnet' };
/** Distance between the parts in the preview (the STLs stay separate). */
const PREVIEW_GAP = 8;
/** These may be 0; the others must be positive. */
const ZERO_OK: ReadonlySet<string> = new Set(['SEAT_D_STEP', 'SEAT_EXTRA_DEPTH', 'SEAT_SKIN', 'GROOVE_W_STEP', 'GROOVE_COUNT', 'GROOVE_LIP']);

const form = document.querySelector<HTMLFormElement>('#controls')!;
const report = document.querySelector<HTMLPreElement>('#report')!;
const viewerEl = document.querySelector<HTMLDivElement>('#viewer')!;
const downloadBtn = document.querySelector<HTMLButtonElement>('#download')!;
const headBtns = Object.fromEntries(
  MOUNT_KINDS.map((kind) => [kind, document.querySelector<HTMLButtonElement>(`#download-${kind}`)!]),
) as Record<MountKind, HTMLButtonElement>;
const input = (name: string): HTMLInputElement => form.elements.namedItem(name) as HTMLInputElement;
const modeSelect = form.elements.namedItem('SEAT_MODE') as HTMLSelectElement;

for (const key of NUMBER_KEYS) input(key).value = String(ANCHOR_TEST_DEFAULTS[key]);
modeSelect.value = ANCHOR_TEST_DEFAULTS.SEAT_MODE;
for (const key of MOUNT_KEYS) input(key).value = String(MOUNT_DEFAULTS[key]);

function createPreview(container: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  // Out of the flow: the canvas must not change the size observed by the ResizeObserver.
  Object.assign(renderer.domElement.style, { position: 'absolute', inset: '0', display: 'block' });
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1d1f24);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-1, -2, 3);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(40, 1, 1, 5000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.zoomToCursor = true;

  const material = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.6, flatShading: true });
  const content = new THREE.Group();
  scene.add(content);

  const resize = (): void => {
    const { clientWidth: w, clientHeight: h } = container;
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(h, 1);
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(container);
  resize();
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });

  const toGeometry = (data: StlMesh): THREE.BufferGeometry => {
    const positions = new Float32Array((data.vertProperties.length / data.numProp) * 3);
    for (let i = 0, j = 0; j < positions.length; i += data.numProp, j += 3) {
      positions[j] = data.vertProperties[i]!;
      positions[j + 1] = data.vertProperties[i + 1]!;
      positions[j + 2] = data.vertProperties[i + 2]!;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(data.triVerts, 1));
    return geometry;
  };

  return {
    /** The coupon back up, where the seats are, then the heads as they print, side by side. */
    show(coupon: StlMesh, heads: readonly StlMesh[]): void {
      for (const child of [...content.children]) {
        content.remove(child);
        (child as THREE.Mesh).geometry.dispose();
      }
      let x = 0;
      for (const [i, data] of [coupon, ...heads].entries()) {
        const geometry = toGeometry(data);
        if (i === 0) geometry.rotateX(Math.PI);
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x - box.min.x, -(box.min.y + box.max.y) / 2, -box.min.z);
        content.add(mesh);
        x += box.max.x - box.min.x + PREVIEW_GAP;
      }
      const box = new THREE.Box3().setFromObject(content);
      const center = box.getCenter(new THREE.Vector3());
      const span = Math.max(...box.getSize(new THREE.Vector3()).toArray());
      controls.target.copy(center);
      camera.position.set(center.x, center.y - span * 0.9, center.z + span * 0.8);
      camera.near = span / 100;
      camera.far = span * 20;
      camera.updateProjectionMatrix();
    },
  };
}

const preview = createPreview(viewerEl);
let stl: { buffer: ArrayBuffer; name: string } | undefined;
const headStls: Partial<Record<MountKind, { buffer: ArrayBuffer; name: string }>> = {};

function readParams(): Partial<AnchorTestParams> {
  const params: Partial<AnchorTestParams> = {};
  for (const key of NUMBER_KEYS) {
    const value = input(key).valueAsNumber;
    if (Number.isFinite(value) && (value > 0 || (value === 0 && ZERO_OK.has(key)))) params[key] = value;
  }
  params.SEAT_MODE = modeSelect.value as SeatMode;
  return params;
}

function readMountParams(): Partial<MountParams> {
  const params: Partial<MountParams> = {};
  for (const key of MOUNT_KEYS) {
    const value = input(key).valueAsNumber;
    if (Number.isFinite(value) && (value > 0 || (value === 0 && key === 'MAGNET_LIP'))) params[key] = value;
  }
  return params;
}

async function generate(): Promise<void> {
  report.classList.remove('error');
  report.textContent = 'Generating…';
  downloadBtn.disabled = true;
  stl = undefined;
  for (const kind of MOUNT_KINDS) {
    headBtns[kind].disabled = true;
    delete headStls[kind];
  }

  const t0 = performance.now();
  const lines: string[] = [];
  const headMeshes: StlMesh[] = [];
  let ok = true;
  const result = await buildAnchorTest(readParams());
  let couponMesh: StlMesh;
  let seatDepth: number;
  try {
    couponMesh = result.manifold.getMesh();
    const { plan, bounds } = result;
    seatDepth = plan.seatDepth;
    const size = [0, 1, 2].map((i) => bounds.max[i]! - bounds.min[i]!);
    ok &&= result.status === 'NoError' && result.genus === plan.grooveHoles.length;
    lines.push(
      '— Coupon',
      `manifold.status(): ${result.status}`,
      `Size: ${size.map((s) => s.toFixed(1)).join(' × ')} mm · ${couponMesh.triVerts.length / 3} triangles`,
      `Seats: ${plan.seats.map((s) => `${s.notches} = Ø${s.d.toFixed(2)}`).join(' · ')}`,
      `Seat depth ${plan.seatDepth.toFixed(1)} mm · floor ${plan.floor.toFixed(1)} mm` +
        (plan.bossH > 0 ? ` · standoff Ø${plan.bossD.toFixed(1)} × ${plan.bossH.toFixed(1)} mm` : ''),
      ...(plan.grooves.length > 0
        ? [
            `Grooves: ${plan.grooves.map((g) => `${g.notches} = ${g.w.toFixed(1)} mm`).join(' · ')}` +
              ` · ${plan.params.GROOVE_DEPTH.toFixed(1)} mm deep · through holes ${result.genus}/${plan.grooveHoles.length}`,
          ]
        : []),
      ...plan.warnings.map((w) => `Warning: ${w}`),
    );
    if (result.status === 'NoError') {
      const p = plan.params;
      stl = {
        buffer: meshToStl(couponMesh),
        name: `anchor-test_insert-${p.INSERT_D}x${p.INSERT_L}_${p.SEAT_MODE}.stl`,
      };
      downloadBtn.disabled = false;
    }
  } finally {
    result.manifold.delete();
  }

  const mountParams = readMountParams();
  for (const kind of MOUNT_KINDS) {
    const head = await buildMountHead(kind, mountParams);
    try {
      const mesh = head.manifold.getMesh();
      headMeshes.push(mesh);
      const { bounds } = head;
      const size = [0, 1, 2].map((i) => bounds.max[i]! - bounds.min[i]!);
      ok &&= head.status === 'NoError' && head.genus === 1;
      lines.push(
        `— ${HEAD_LABELS[kind]} head`,
        `manifold.status(): ${head.status} · ${size.map((s) => s.toFixed(1)).join(' × ')} mm`,
        `Sign to wall: ${head.standoff.toFixed(1)} mm · fixing screw up to ${head.maxScrew(seatDepth).toFixed(1)} mm under the head`,
        ...head.warnings.map((w) => `Warning: ${w}`),
      );
      if (head.status === 'NoError') {
        headStls[kind] = { buffer: meshToStl(mesh), name: `mount-head_${kind}.stl` };
        headBtns[kind].disabled = false;
      }
    } finally {
      head.manifold.delete();
    }
  }

  lines.push(`(${(performance.now() - t0).toFixed(0)} ms)`);
  report.textContent = lines.join('\n');
  report.classList.toggle('error', !ok);
  preview.show(couponMesh, headMeshes);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  generate().catch((err: unknown) => {
    report.classList.add('error');
    report.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
  });
});

function save(file: { buffer: ArrayBuffer; name: string } | undefined): void {
  if (!file) return;
  const url = URL.createObjectURL(new Blob([file.buffer], { type: 'model/stl' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

downloadBtn.addEventListener('click', () => save(stl));
for (const kind of MOUNT_KINDS) headBtns[kind].addEventListener('click', () => save(headStls[kind]));

form.requestSubmit();
