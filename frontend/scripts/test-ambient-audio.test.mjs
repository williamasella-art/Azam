// Calm sounds stay cheap to play: plain WAV only (no AAC, which needs a MediaCodec decoder per playing sound),
// small enough (IMA ADPCM for the long loops) and seamless (each ADPCM loop fills its last block, no padded silence).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ambient = readFileSync(path.join(root, 'src/ambient.tsx'), 'utf8');
const sources = Object.fromEntries([...ambient.slice(ambient.indexOf('const SOURCES')).matchAll(/^\s+(\w+): require\('\.\.\/(assets\/audio\/[^']+)'\),$/gm)].slice(0, 6).map(m => [m[1], m[2]]));

function wav(file) {
  const b = readFileSync(path.join(root, file));
  assert.equal(b.toString('latin1', 0, 4), 'RIFF', `${file} is RIFF`);
  assert.equal(b.toString('latin1', 8, 12), 'WAVE', `${file} is WAVE`);
  const chunks = {};
  for (let o = 12; o + 8 <= b.length;) {
    const id = b.toString('latin1', o, o + 4); const size = b.readUInt32LE(o + 4);
    chunks[id] = { at: o + 8, size };
    o += 8 + size + (size & 1);
  }
  const f = chunks['fmt '].at;
  return {
    format: b.readUInt16LE(f), channels: b.readUInt16LE(f + 2), rate: b.readUInt32LE(f + 4), blockAlign: b.readUInt16LE(f + 12),
    samplesPerBlock: chunks['fmt '].size > 16 ? b.readUInt16LE(f + 18) : 0,
    frames: chunks.fact ? b.readUInt32LE(chunks.fact.at) : null, dataBytes: chunks.data.size, fileBytes: b.length,
  };
}

test('every calm sound is a plain WAV the player reads without a decoder', () => {
  assert.deepEqual(Object.keys(sources).sort(), ['bird', 'cat', 'fire', 'rain', 'thunder', 'wave']);
  for (const [kind, file] of Object.entries(sources)) {
    assert.match(file, /\.wav$/, `${kind} is a WAV`);
    const w = wav(file);
    assert.ok(w.format === 1 || w.format === 0x11, `${kind}: PCM or IMA ADPCM (got format ${w.format})`);
    assert.equal(w.channels, 1, `${kind} is mono`);
    assert.equal(w.rate, 22050, `${kind} is 22.05 kHz`);
  }
});

test('the long loops are IMA ADPCM and fill their last block', () => {
  for (const kind of ['thunder', 'wave', 'fire', 'bird', 'cat']) {
    const w = wav(sources[kind]);
    assert.equal(w.format, 0x11, `${kind} is IMA ADPCM`);
    assert.equal(w.blockAlign, 256, `${kind} uses 256-byte blocks`);
    assert.equal(w.samplesPerBlock, 505, `${kind}: 505 samples per block`);
    assert.equal(w.dataBytes % 256, 0, `${kind}: whole blocks`);
    assert.equal(w.frames, (w.dataBytes / 256) * 505, `${kind}: the last block is full, so no silence at the loop seam`);
  }
});

test('calm sounds stay small', () => {
  const total = Object.values(sources).reduce((sum, file) => sum + wav(file).fileBytes, 0);
  assert.ok(total < 1.9 * 1024 * 1024, `all six together are ${(total / 1048576).toFixed(2)} MB`);
});

test('the generator writes the same format', () => {
  const gen = readFileSync(path.join(root, 'scripts/make-sounds.py'), 'utf8');
  assert.doesNotMatch(gen, /m4a|'aac'/);
  assert.match(gen, /'-c:a', 'adpcm_ima_wav',\s*'-block_size', str\(ADPCM_BLOCK\)/);
  assert.match(gen, /ADPCM_BLOCK = 256/);
  for (const name of ['amb_thunder', 'amb_wave', 'amb_fire', 'amb_bird']) assert.match(gen, new RegExp(`write_loop\\('${name}\\.wav'`));
});
