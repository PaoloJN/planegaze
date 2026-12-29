import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AircraftClass } from '@/types';

/**
 * Aircraft shapes, one per icon class, in metres: x is the right wing, y is up, the nose
 * points along -z.
 *
 * The shapes built here from primitives are our own. They are what is drawn first, and
 * what stays for the classes that have no model file. For the common classes a real
 * model then replaces them: public/models/<class>.glb, FlightGear community models under
 * the GNU GPL, prepared by scripts/build-models.mjs (see public/models/NOTICE.md).
 */

/** Classes that have a model file in public/models. */
export const MODEL_FILES: AircraftClass[] = [
  'heavy',
  'wide',
  'narrow',
  'regional',
  'bizjet',
  'turboprop',
  'light',
  'heli',
  'glider',
];

/**
 * Reads one of our own .glb files: a single mesh with positions and indices, nothing
 * else, which is all build-models.mjs writes. That is far less than a general glTF
 * loader has to handle, so it is parsed here directly.
 */
export async function loadModel(cls: AircraftClass, signal?: AbortSignal): Promise<THREE.BufferGeometry> {
  const res = await fetch(`/models/${cls}.glb`, { signal });
  if (!res.ok) throw new Error(`model ${cls}: HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  const view = new DataView(data);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error(`model ${cls}: not a glb file`);

  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, jsonLength)));
  const binStart = 20 + jsonLength + 8;
  const read = (accessorIndex: number) => {
    const accessor = json.accessors[accessorIndex];
    const bufferView = json.bufferViews[accessor.bufferView];
    const offset = binStart + (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const count = accessor.count * (accessor.type === 'VEC3' ? 3 : 1);
    // Copied out, because the file's own alignment is not guaranteed to suit the type.
    const bytes = (size: number) => data.slice(offset, offset + count * size);
    switch (accessor.componentType) {
      case 5126:
        return new Float32Array(bytes(4));
      case 5125:
        return new Uint32Array(bytes(4));
      case 5123:
        return new Uint16Array(bytes(2));
      default:
        throw new Error(`model ${cls}: unexpected component type ${accessor.componentType}`);
    }
  };

  const primitive = json.meshes[0].primitives[0];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(read(primitive.attributes.POSITION), 3));
  geometry.setIndex(new THREE.BufferAttribute(read(primitive.indices), 1));
  geometry.computeVertexNormals();
  return geometry;
}

/** A body of revolution along the nose-to-tail axis; `profile` is [distance from nose, radius]. */
function body(profile: [number, number][], squash = 1): THREE.BufferGeometry {
  const points = profile.map(([z, r]) => new THREE.Vector2(Math.max(r, 0.001), z));
  const geometry = new THREE.LatheGeometry(points, 14);
  // Lathe spins around y; lay it down so its length runs along z, nose at the origin.
  geometry.rotateX(Math.PI / 2);
  geometry.scale(1, squash, 1);
  return geometry;
}

/** A fuselage: rounded nose, constant section, tapering tail. Centred on the origin. */
function fuselage(length: number, radius: number): THREE.BufferGeometry {
  const geometry = body([
    [0, 0],
    [length * 0.02, radius * 0.45],
    [length * 0.07, radius * 0.85],
    [length * 0.14, radius],
    [length * 0.62, radius],
    [length * 0.85, radius * 0.55],
    [length, radius * 0.16],
  ]);
  geometry.translate(0, 0, -length / 2);
  return geometry;
}

/**
 * A flat lifting surface, both sides. `rootZ` is where the leading edge meets the
 * centreline (negative is towards the nose); sweep moves the tip back.
 */
function wing(
  span: number,
  rootChord: number,
  tipChord: number,
  sweep: number,
  rootZ: number,
  y: number,
  thickness: number,
  dihedral = 0
): THREE.BufferGeometry {
  const half = span / 2;
  const shape = new THREE.Shape();
  // Drawn looking down: x across, the shape's y pointing forward.
  shape.moveTo(0, 0);
  shape.lineTo(half, -sweep);
  shape.lineTo(half, -sweep - tipChord);
  shape.lineTo(0, -rootChord);
  shape.lineTo(-half, -sweep - tipChord);
  shape.lineTo(-half, -sweep);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2); // forward becomes -z, thickness becomes height
  geometry.translate(0, y - thickness / 2, rootZ);
  if (dihedral) {
    // Lift the tips: shear height by distance from the centreline.
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      position.setY(i, position.getY(i) + Math.abs(position.getX(i)) * dihedral);
    }
  }
  return geometry;
}

/** The vertical tail, standing on the centreline. */
function fin(height: number, rootChord: number, tipChord: number, sweep: number, rootZ: number, y: number, thickness: number) {
  const shape = new THREE.Shape();
  // Drawn from the side: the shape's x points aft, y up.
  shape.moveTo(0, 0);
  shape.lineTo(sweep, height);
  shape.lineTo(sweep + tipChord, height);
  shape.lineTo(rootChord, 0);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geometry.rotateY(-Math.PI / 2); // aft becomes +z
  geometry.translate(thickness / 2, y, rootZ);
  return geometry;
}

/** An engine pod or any other tube lying along the fuselage axis. */
function pod(length: number, radius: number, x: number, y: number, z: number) {
  const geometry = new THREE.CylinderGeometry(radius, radius * 0.8, length, 10);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(x, y, z);
  return geometry;
}

function disc(radius: number, x: number, y: number, z: number, facing: 'up' | 'forward' | 'side') {
  const geometry = new THREE.CylinderGeometry(radius, radius, radius * 0.03, 20);
  if (facing === 'forward') geometry.rotateX(Math.PI / 2);
  if (facing === 'side') geometry.rotateZ(Math.PI / 2);
  geometry.translate(x, y, z);
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Extrusions carry UVs and are non-indexed, lathes are indexed; make them agree.
  const plain = parts.map((part) => {
    const geometry = part.index ? part.toNonIndexed() : part;
    geometry.deleteAttribute('uv');
    return geometry;
  });
  const merged = mergeGeometries(plain, false);
  merged.computeVertexNormals();
  return merged;
}

/** A swept-wing jet with engines under the wings. */
function airliner(length: number, span: number, radius: number, engines: 2 | 4 = 2) {
  const chord = length * 0.2;
  const sweep = span * 0.28;
  const wingZ = -length * 0.1;
  const parts = [
    fuselage(length, radius),
    wing(span, chord, chord * 0.28, sweep, wingZ, -radius * 0.45, radius * 0.22, 0.09),
    wing(span * 0.36, chord * 0.55, chord * 0.22, span * 0.1, length * 0.37, radius * 0.2, radius * 0.14, 0.1),
    fin(radius * 3.1, chord * 0.75, chord * 0.3, chord * 0.55, length * 0.33, radius * 0.5, radius * 0.16),
  ];
  const stations = engines === 4 ? [0.3, 0.62] : [0.34];
  for (const station of stations) {
    for (const side of [-1, 1]) {
      const x = (span / 2) * station * side;
      // Hung just ahead of the leading edge at that point along the wing.
      const z = wingZ + sweep * station;
      parts.push(pod(radius * 2.1, radius * 0.6, x, -radius * 0.95 + Math.abs(x) * 0.09, z));
    }
  }
  return merge(parts);
}

/** Business jet: engines on the rear fuselage and a T-tail. */
function bizjet(length: number, span: number, radius: number) {
  const chord = length * 0.17;
  return merge([
    fuselage(length, radius),
    wing(span, chord, chord * 0.35, span * 0.2, -length * 0.02, -radius * 0.6, radius * 0.18, 0.07),
    fin(radius * 2.8, chord * 0.9, chord * 0.5, chord * 0.7, length * 0.28, radius * 0.4, radius * 0.16),
    wing(span * 0.4, chord * 0.5, chord * 0.25, span * 0.08, length * 0.36, radius * 3.1, radius * 0.12),
    pod(length * 0.16, radius * 0.5, radius * 1.5, radius * 0.35, length * 0.22),
    pod(length * 0.16, radius * 0.5, -radius * 1.5, radius * 0.35, length * 0.22),
  ]);
}

/** Straight high wing with propellers: regional turboprops, and scaled down, light aircraft. */
function propeller(length: number, span: number, radius: number, engines: 1 | 2) {
  const chord = length * 0.12;
  const wingZ = -length * 0.12;
  const parts = [
    fuselage(length, radius),
    wing(span, chord, chord * 0.6, span * 0.02, wingZ, radius * 0.85, radius * 0.2),
    wing(span * 0.36, chord * 0.7, chord * 0.45, span * 0.02, length * 0.4, radius * 0.3, radius * 0.14),
    fin(radius * 2.6, chord * 1.1, chord * 0.5, chord * 0.6, length * 0.34, radius * 0.5, radius * 0.16),
  ];
  if (engines === 2) {
    for (const side of [-1, 1]) {
      const x = span * 0.17 * side;
      parts.push(pod(length * 0.18, radius * 0.42, x, radius * 0.6, wingZ - chord * 0.3));
      parts.push(disc(radius * 1.35, x, radius * 0.6, wingZ - chord * 0.3 - length * 0.09, 'forward'));
    }
  } else {
    parts.push(disc(radius * 1.3, 0, 0, -length / 2, 'forward'));
  }
  return merge(parts);
}

function fighter() {
  const length = 16;
  return merge([
    fuselage(length, 0.85),
    // A cropped delta, set well back.
    wing(10.5, 6.2, 0.9, 5.2, -1.2, -0.1, 0.16),
    wing(5.6, 2.6, 0.9, 1.7, 5.2, 0, 0.12),
    fin(2.9, 3, 1, 2.2, 4, 0.5, 0.14),
  ]);
}

function glider() {
  const length = 7.5;
  return merge([
    fuselage(length, 0.38),
    wing(17, 0.95, 0.4, 0.2, -1.2, 0.3, 0.1, 0.05),
    fin(1.4, 0.9, 0.5, 0.5, 2.9, 0.1, 0.06),
    wing(2.6, 0.55, 0.35, 0.1, 3.3, 1.45, 0.05),
  ]);
}

function helicopter() {
  const cabin = body(
    [
      [0, 0],
      [0.5, 0.9],
      [1.6, 1.25],
      [3.4, 1.2],
      [5, 0.45],
      [10.4, 0.16],
      [10.8, 0.05],
    ],
    1.05
  );
  cabin.translate(0, 0, -3.2);
  return merge([
    cabin,
    disc(6.2, 0, 1.75, -0.6, 'up'),
    new THREE.CylinderGeometry(0.14, 0.14, 0.7, 8).translate(0, 1.45, -0.6),
    disc(1.15, 0.28, 0.5, 7.3, 'side'),
    fin(1.5, 1, 0.5, 0.5, 6.6, 0.1, 0.1),
  ]);
}

function balloon() {
  const envelope = new THREE.SphereGeometry(8, 18, 14);
  envelope.scale(1, 1.15, 1);
  envelope.translate(0, 13, 0);
  const throat = new THREE.CylinderGeometry(2.2, 0.9, 5, 12, 1, true);
  throat.translate(0, 3.6, 0);
  const basket = new THREE.BoxGeometry(1.5, 1.2, 1.5);
  basket.translate(0, 0.6, 0);
  return merge([envelope, throat, basket]);
}

const BUILDERS: Record<AircraftClass, () => THREE.BufferGeometry> = {
  heavy: () => airliner(72, 68, 3.3, 4),
  wide: () => airliner(63, 60, 3),
  narrow: () => airliner(38, 35, 2),
  regional: () => airliner(31, 27, 1.5, 2),
  bizjet: () => bizjet(19, 18, 1.1),
  turboprop: () => propeller(26, 27, 1.35, 2),
  light: () => propeller(8.2, 11, 0.62, 1),
  unknown: () => airliner(38, 35, 2, 2),
  fighter,
  glider,
  heli: helicopter,
  balloon,
  // Ground vehicles report as aircraft; a small prop stands in for them.
  ground: () => propeller(8.2, 11, 0.62, 1),
};

/** Wingspan (rotor or envelope width for the others), metres: what "scale 1" means on screen. */
export const MODEL_SPAN: Record<AircraftClass, number> = {
  heavy: 68,
  wide: 60,
  narrow: 35,
  regional: 27,
  bizjet: 18,
  turboprop: 27,
  light: 11,
  unknown: 35,
  fighter: 10.5,
  glider: 17,
  heli: 12.4,
  balloon: 16,
  ground: 11,
};

export const MODEL_CLASSES = Object.keys(BUILDERS) as AircraftClass[];

export function buildModel(cls: AircraftClass): THREE.BufferGeometry {
  return BUILDERS[cls]();
}
