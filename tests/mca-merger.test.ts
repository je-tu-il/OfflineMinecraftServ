import { describe, it } from 'node:test';
import * as assert from 'node:assert';
import * as zlib from 'node:zlib';
import { McaParser, McaMerger } from '../shared/dist/index.js';
import type { ChunkDelta } from '../shared/dist/index.js';

describe('Universal Anvil (.mca) Differential Parser & Merger', () => {
  it('should parse and merge chunk deltas without sector corruption', () => {
    // 1. Create fake compressed NBT chunk payloads
    const chunkAData = zlib.deflateSync(Buffer.from('MinecraftChunk_A_Pos_0_0'));
    const chunkBData = zlib.deflateSync(Buffer.from('MinecraftChunk_B_Pos_5_5'));

    const deltaA: ChunkDelta = {
      regionKey: 'r.0.0.mca',
      chunkIndex: 0, // (0, 0)
      chunkX: 0,
      chunkZ: 0,
      timestamp: 1000,
      compressionType: 2, // Zlib
      dataBase64: chunkAData.toString('base64'),
      dataHash: 'hash-a'
    };

    const deltaB: ChunkDelta = {
      regionKey: 'r.0.0.mca',
      chunkIndex: 165, // (5, 5) -> 5 + 5 * 32 = 165
      chunkX: 5,
      chunkZ: 5,
      timestamp: 2000,
      compressionType: 2,
      dataBase64: chunkBData.toString('base64'),
      dataHash: 'hash-b'
    };

    // 2. Merge deltas into a blank MCA
    const { buffer: mcaBuffer, result } = McaMerger.mergeDeltas(null, [deltaA, deltaB]);

    assert.strictEqual(result.chunksMerged, 2);
    assert.strictEqual(result.totalChunksInFile, 2);
    // Buffer must be aligned to 4096-byte sectors
    assert.strictEqual(mcaBuffer.length % 4096, 0);

    // 3. Extract and verify both chunks exist in the merged file
    const extractedA = McaParser.extractChunk(mcaBuffer, 0);
    assert.ok(extractedA !== null);
    assert.strictEqual(extractedA.chunkIndex, 0);
    const uncompressedA = zlib.inflateSync(extractedA.data);
    assert.strictEqual(uncompressedA.toString(), 'MinecraftChunk_A_Pos_0_0');

    const extractedB = McaParser.extractChunk(mcaBuffer, 165);
    assert.ok(extractedB !== null);
    assert.strictEqual(extractedB.chunkIndex, 165);
    const uncompressedB = zlib.inflateSync(extractedB.data);
    assert.strictEqual(uncompressedB.toString(), 'MinecraftChunk_B_Pos_5_5');
  });

  it('should correctly resolve conflicts by timestamp (newer wins)', () => {
    const oldData = zlib.deflateSync(Buffer.from('OldBlockState'));
    const newData = zlib.deflateSync(Buffer.from('NewBlockState'));

    const oldDelta: ChunkDelta = {
      regionKey: 'r.0.0.mca',
      chunkIndex: 10,
      chunkX: 10,
      chunkZ: 0,
      timestamp: 1000,
      compressionType: 2,
      dataBase64: oldData.toString('base64'),
      dataHash: 'old-hash'
    };

    // First merge old
    const { buffer: initialBuffer } = McaMerger.mergeDeltas(null, [oldDelta]);

    // Newer delta on same chunk
    const newDelta: ChunkDelta = {
      regionKey: 'r.0.0.mca',
      chunkIndex: 10,
      chunkX: 10,
      chunkZ: 0,
      timestamp: 2500,
      compressionType: 2,
      dataBase64: newData.toString('base64'),
      dataHash: 'new-hash'
    };

    const { buffer: updatedBuffer, result } = McaMerger.mergeDeltas(initialBuffer, [newDelta]);
    assert.strictEqual(result.chunksMerged, 1);

    const chunk = McaParser.extractChunk(updatedBuffer, 10);
    assert.ok(chunk !== null);
    const content = zlib.inflateSync(chunk.data).toString();
    assert.strictEqual(content, 'NewBlockState');
  });
});
