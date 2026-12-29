/**
 * Builds public/models/*.glb, the 3D aircraft drawn in the cockpit and tilted views.
 *
 * Usage: bun scripts/build-models.mjs <folder with the source .glb files> [preview folder]
 * Sources: https://github.com/Ysurac/FlightAirMap-3dmodels (the glTF2 folders), which are
 * FlightGear community models (https://github.com/FGMEMBERS) under the GNU GPL.
 * The files written here are modified versions of those models and stay under the GPL;
 * see public/models/NOTICE.md.
 *
 * Each model is flattened to one untextured mesh, reduced to a few thousand triangles,
 * turned to our axes (x right wing, y up, nose along -z), centred and scaled to the real
 * aircraft's size in metres. With a preview folder it also writes top and side silhouettes
 * as PNGs, which is how the orientation of a newly added model gets checked.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { Document, NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';

/**
 * class -> source file, real size in metres along `by` ("length" nose to tail, or "span"),
 * and, for a model that does not face the usual way, `yaw` in degrees about the vertical
 * (default 180). In the preview the nose must be at the top of the top view.
 */
const MODELS = {
  heavy: { file: 'B747.glb', size: 70.7, by: 'length', credit: 'Boeing 747-400' },
  wide: { file: 'B788.glb', size: 56.7, by: 'length', credit: 'Boeing 787-8' },
  narrow: { file: 'A320.glb', size: 37.6, by: 'length', yaw: 90, credit: 'Airbus A320' },
  regional: { file: 'CRJ9.glb', size: 36.2, by: 'length', credit: 'Bombardier CRJ900' },
  bizjet: { file: 'C550.glb', size: 14.4, by: 'length', credit: 'Cessna Citation II' },
  turboprop: { file: 'AT75.glb', size: 27.2, by: 'length', credit: 'ATR 72-500' },
  light: { file: 'C182.glb', size: 8.8, by: 'length', credit: 'Cessna 182' },
  heli: { file: 'EC35.glb', size: 12.2, by: 'length', credit: 'Eurocopter EC135' },
  glider: { file: 'AS21.glb', size: 17, by: 'span', credit: 'Schleicher ASK 21' },
};
const TARGET_TRIANGLES = 5000;

const [sourceDir, previewDir] = process.argv.slice(2);
if (!sourceDir) {
  console.error('usage: bun scripts/build-models.mjs <source folder> [preview folder]');
  process.exit(1);
}
const outDir = join(import.meta.dirname, '..', 'public', 'models');
mkdirSync(outDir, { recursive: true });
if (previewDir) mkdirSync(previewDir, { recursive: true });

const io = new NodeIO();
await MeshoptSimplifier.ready;

/** Every triangle of every mesh in the file, in world space, as one welded mesh. */
async function flatten(path) {
  const document = await io.read(path);
  const positions = [];
  const indices = [];
  const seen = new Map();
  const vertex = (x, y, z) => {
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let index = seen.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      positions.push(x, y, z);
      seen.set(key, index);
    }
    return index;
  };
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== 4) continue; // triangles only
      const position = primitive.getAttribute('POSITION');
      if (!position) continue;
      const local = [];
      const p = [0, 0, 0];
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, p);
        local.push(
          vertex(
            m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
            m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
            m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]
          )
        );
      }
      const index = primitive.getIndices();
      const count = index ? index.getCount() : position.getCount();
      for (let i = 0; i + 2 < count; i += 3) {
        const a = local[index ? index.getScalar(i) : i];
        const b = local[index ? index.getScalar(i + 1) : i + 1];
        const c = local[index ? index.getScalar(i + 2) : i + 2];
        if (a !== b && b !== c && a !== c) indices.push(a, b, c);
      }
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

function bounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const a = i % 3;
    if (positions[i] < min[a]) min[a] = positions[i];
    if (positions[i] > max[a]) max[a] = positions[i];
  }
  return { min, max, size: max.map((v, a) => v - min[a]) };
}

/** Drops vertices no triangle uses and renumbers the rest. */
function compact(positions, indices) {
  const remap = new Int32Array(positions.length / 3).fill(-1);
  const out = [];
  const outIndices = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (remap[v] < 0) {
      remap[v] = out.length / 3;
      out.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    }
    outIndices[i] = remap[v];
  }
  return { positions: new Float32Array(out), indices: outIndices };
}

// ---- PNG previews ----------------------------------------------------------------

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = CRC[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4);
  return out;
}
function png(width, height, gray) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) gray.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth; colour type 0 (grey) and the rest stay zero
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Top view (nose up) on the left, side view (nose left) on the right. */
function preview(positions, indices, path) {
  const S = 360;
  const gray = Buffer.alloc(S * 2 * S, 255);
  const { size } = bounds(positions);
  const scale = (S - 20) / Math.max(...size);
  const plot = (px, py, panel) => {
    const x = Math.round(S / 2 + px * scale) + panel * S;
    const y = Math.round(S / 2 + py * scale);
    if (x >= panel * S && x < (panel + 1) * S && y >= 0 && y < S) gray[y * S * 2 + x] = 0;
  };
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
    for (let s = 0; s < 40; s++) {
      let u = Math.random();
      let v = Math.random();
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const w = 1 - u - v;
      const x = positions[a] * u + positions[b] * v + positions[c] * w;
      const y = positions[a + 1] * u + positions[b + 1] * v + positions[c + 1] * w;
      const z = positions[a + 2] * u + positions[b + 2] * v + positions[c + 2] * w;
      plot(x, z, 0); // looking down: -z (the nose) is up
      plot(z, -y, 1); // from the left side: nose to the left, up is up
    }
  }
  writeFileSync(path, png(S * 2, S, gray));
}

// ---- Build -----------------------------------------------------------------------

for (const [cls, spec] of Object.entries(MODELS)) {
  let { positions, indices } = await flatten(join(sourceDir, spec.file));
  const sourceTriangles = indices.length / 3;

  if (sourceTriangles > TARGET_TRIANGLES) {
    const [simplified] = MeshoptSimplifier.simplify(indices, positions, 3, TARGET_TRIANGLES * 3, 0.02);
    indices = simplified;
  }
  ({ positions, indices } = compact(positions, indices));

  // Turn about the vertical, then centre and scale to real metres.
  // glTF models face +z; ours face -z, so half a turn unless a model says otherwise.
  const yaw = ((spec.yaw ?? 180) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, z] = [positions[i], positions[i + 2]];
    positions[i] = x * cos + z * sin;
    positions[i + 2] = -x * sin + z * cos;
  }
  const { min, size } = bounds(positions);
  const k = spec.size / (spec.by === 'span' ? size[0] : size[2]);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (positions[i] - min[0] - size[0] / 2) * k;
    positions[i + 1] = (positions[i + 1] - min[1] - size[1] / 2) * k;
    positions[i + 2] = (positions[i + 2] - min[2] - size[2] / 2) * k;
  }

  const document = new Document();
  const buffer = document.createBuffer();
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer))
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(positions.length / 3 > 65535 ? indices : new Uint16Array(indices))
        .setBuffer(buffer)
    );
  const mesh = document.createMesh(cls).addPrimitive(primitive);
  document.createScene().addChild(document.createNode(cls).setMesh(mesh));
  document.getRoot().getAsset().copyright = `${spec.credit}: FlightGear community model, GNU GPL. Modified for Planegaze.`;
  const glb = await io.writeBinary(document);
  writeFileSync(join(outDir, `${cls}.glb`), glb);

  const d = bounds(positions).size.map((v) => v.toFixed(1)).join(' x ');
  console.log(
    `${cls.padEnd(10)} ${spec.file.padEnd(9)} ${sourceTriangles} -> ${indices.length / 3} triangles, ` +
      `${(glb.length / 1024).toFixed(0)} kB, ${d} m (span x height x length)`
  );
  if (previewDir) preview(positions, indices, join(previewDir, `${cls}.png`));
}
