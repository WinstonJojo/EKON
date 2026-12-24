#!/usr/bin/env node
/**
 * Packs the models our Blender scripts write (EXT_meshopt_compression), to about a third of the download. The game's loader
 * unpacks them into the same kind of arrays as before, so nothing that uses them has to know. Run it after building a model;
 * what is packed already is left alone. `optimize-glb-assets.mjs --verify-only` reads packed models too.
 *
 *   EKON_GLB_TOOLS_DIR=<folder with node_modules/meshoptimizer> node scripts/pack-built-models.mjs [name.glb ...]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const MODELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'assets', 'models');
const TOOLS = process.env.EKON_GLB_TOOLS_DIR || '/tmp/ekon-glb-tools';
const BUILT = [
  'back_room', 'enemy_banker', 'banker_arm', 'banker_hand_left', 'banker_hand_right',
  'props_console', 'props_dealer', 'props_desk', 'props_shredder', 'props_statues',
].map((name) => `${name}.glb`);

const EXT = 'EXT_meshopt_compression';
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const FLOAT = 5126;
/** Bits kept of each number: a hair on the whole table, a sixteenth of a texel, a thirtieth of a degree */
const bitsFor = (name) => (name === 'NORMAL' || name.startsWith('_') ? 12 : 16);

const packages = path.join(TOOLS, 'node_modules', 'meshoptimizer', 'index.js');
const { MeshoptEncoder, MeshoptDecoder } = await import(fs.existsSync(packages) ? pathToFileURL(packages).href : 'meshoptimizer');
await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);

function readGlb(file) {
  const data = fs.readFileSync(file);
  const jsonLength = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + jsonLength).toString('utf8'));
  const at = 20 + jsonLength;
  return { json, bin: data.subarray(at + 8, at + 8 + data.readUInt32LE(at)) };
}

function writeGlb(file, json, bin) {
  const text = Buffer.from(JSON.stringify(json));
  const jsonChunk = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
  const binChunk = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const head = Buffer.alloc(20);
  head.write('glTF', 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(28 + jsonChunk.length + binChunk.length, 8);
  head.writeUInt32LE(jsonChunk.length, 12);
  head.write('JSON', 16);
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binChunk.length, 0);
  binHead.write('BIN\0', 4);
  fs.writeFileSync(file, Buffer.concat([head, jsonChunk, binHead, binChunk]));
}

/** One accessor's elements, without gaps between them */
function elements(json, bin, index) {
  const a = json.accessors[index];
  const view = json.bufferViews[a.bufferView];
  const size = WIDTH[a.type] * BYTES[a.componentType];
  const step = view.byteStride ?? size;
  const from = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Uint8Array(a.count * size);
  for (let i = 0; i < a.count; i++) out.set(bin.subarray(from + i * step, from + i * step + size), i * size);
  return { bytes: out, size, count: a.count };
}

function pack(file) {
  const { json, bin } = readGlb(file);
  if (json.extensionsUsed?.includes(EXT)) return 'packed already';
  const primitives = json.meshes.flatMap((mesh) => mesh.primitives);
  const mine = new Set();
  const chunks = [];
  const views = [];
  let packedAt = 0;
  let unpackedAt = 0;
  let error = 0;

  const put = (bytes) => {
    const at = packedAt;
    const pad = (4 - (bytes.length % 4)) % 4;
    chunks.push(Buffer.from(bytes), Buffer.alloc(pad));
    packedAt += bytes.length + pad;
    return at;
  };
  const putPacked = (bytes, count, stride, mode, filter, target) => {
    const packed = MeshoptEncoder.encodeGltfBuffer(bytes, count, stride, mode);
    views.push({
      buffer: 1,
      byteOffset: unpackedAt,
      byteLength: count * stride,
      ...(mode === 'ATTRIBUTES' ? { byteStride: stride } : {}),
      target,
      extensions: { [EXT]: { buffer: 0, byteOffset: put(packed), byteLength: packed.length, byteStride: stride, count, mode, ...(filter ? { filter } : {}) } },
    });
    unpackedAt += Math.ceil((count * stride) / 4) * 4;
    const back = new Uint8Array(count * stride);
    MeshoptDecoder.decodeGltfBuffer(back, count, stride, packed, mode, filter ?? 'NONE');
    return back;
  };

  // Blender writes equal lists only once; here each part gets its own, because its corners are put in a new order
  const own = (index) => {
    if (!mine.has(index)) {
      mine.add(index);
      return index;
    }
    mine.add(json.accessors.length);
    return json.accessors.push({ ...json.accessors[index] }) - 1;
  };
  for (const primitive of primitives) {
    primitive.indices = own(primitive.indices);
    for (const name of Object.keys(primitive.attributes)) primitive.attributes[name] = own(primitive.attributes[name]);
  }

  for (const primitive of primitives) {
    // Triangles and corners in an order the chip likes; it also packs best
    const corners = json.accessors[primitive.indices];
    const raw = elements(json, bin, primitive.indices);
    const Kind = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array }[corners.componentType];
    const indices = Uint32Array.from(new Kind(raw.bytes.buffer));
    const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
    const small = unique <= 65535;
    const packedIndices = small ? Uint16Array.from(indices) : indices;
    putPacked(new Uint8Array(packedIndices.buffer), indices.length, small ? 2 : 4, 'TRIANGLES', undefined, 34963);
    Object.assign(corners, { bufferView: views.length - 1, byteOffset: 0, componentType: small ? 5123 : 5125 });

    for (const [name, index] of Object.entries(primitive.attributes)) {
      const a = json.accessors[index];
      const { bytes, size, count } = elements(json, bin, index);
      const stride = Math.ceil(size / 4) * 4;
      const ordered = new Uint8Array(unique * stride);
      for (let i = 0; i < count; i++) if (remap[i] !== 0xffffffff) ordered.set(bytes.subarray(i * size, (i + 1) * size), remap[i] * stride);
      if (a.componentType === FLOAT) {
        const numbers = new Float32Array(ordered.buffer);
        const back = new Float32Array(putPacked(MeshoptEncoder.encodeFilterExp(numbers, unique, stride, bitsFor(name)), unique, stride, 'ATTRIBUTES', 'EXPONENTIAL', 34962).buffer);
        for (let i = 0; i < back.length; i++) error = Math.max(error, Math.abs(back[i] - numbers[i]));
        if (a.min) {
          const width = WIDTH[a.type];
          for (const [key, pick] of [['min', Math.min], ['max', Math.max]]) {
            a[key] = a[key].map((_, c) => back.reduce((v, x, i) => (i % width === c ? pick(v, x) : v), key === 'min' ? Infinity : -Infinity));
          }
        }
      } else {
        putPacked(ordered, unique, stride, 'ATTRIBUTES', undefined, 34962);
      }
      Object.assign(a, { bufferView: views.length - 1, byteOffset: 0, count: unique });
    }
  }
  // Whatever is left: the rest pose of a skeleton
  json.accessors.forEach((a, index) => {
    if (mine.has(index)) return;
    const { bytes } = elements(json, bin, index);
    views.push({ buffer: 0, byteOffset: put(bytes), byteLength: bytes.length });
    Object.assign(a, { bufferView: views.length - 1, byteOffset: 0 });
  });
  if (json.images?.length) throw new Error(`${file}: has pictures inside, which this script does not expect`);

  json.bufferViews = views;
  json.buffers = [{ byteLength: packedAt }, { byteLength: unpackedAt, extensions: { [EXT]: { fallback: true } } }];
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), EXT])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), EXT])];
  const before = fs.statSync(file).size;
  writeGlb(file, json, Buffer.concat(chunks));
  return `${Math.round(before / 1024)} KB -> ${Math.round(fs.statSync(file).size / 1024)} KB, off by ${error.toExponential(1)} at most`;
}

const asked = process.argv.slice(2);
for (const name of asked.length ? asked : BUILT) console.log(name.padEnd(24), pack(path.join(MODELS, name)));
