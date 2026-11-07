import * as fs from 'node:fs';
import * as crypto from 'node:crypto';
import { ChunkDelta } from '../types';
import { indexToChunkCoords } from '../utils';

const SECTOR_SIZE = 4096;
const HEADER_SIZE = 8192; // 2 sectors: 0-4095 for locations, 4096-8191 for timestamps
const CHUNKS_PER_REGION = 1024; // 32x32 chunks

export interface McaChunkLocation {
  chunkIndex: number;
  offsetSectors: number;
  sectorCount: number;
  timestamp: number;
  exists: boolean;
}

export interface ExtractedChunk {
  chunkIndex: number;
  chunkX: number;
  chunkZ: number;
  timestamp: number;
  compressionType: number;
  data: Buffer;
  hash: string;
}

/**
 * Universal Minecraft Java Anvil (.mca) File Parser
 * Compatible with all Minecraft versions (1.2.1 through 1.21+).
 */
export class McaParser {
  /**
   * Reads the 8KB header of an .mca file and returns all 1024 chunk metadata entries.
   */
  public static readHeader(buffer: Buffer): McaChunkLocation[] {
    if (buffer.length < HEADER_SIZE) {
      throw new Error(`Invalid MCA file: buffer too small (${buffer.length} bytes, expected at least 8192)`);
    }

    const locations: McaChunkLocation[] = [];

    for (let i = 0; i < CHUNKS_PER_REGION; i++) {
      const locOffset = i * 4;
      const rawOffset = (buffer[locOffset] << 16) | (buffer[locOffset + 1] << 8) | buffer[locOffset + 2];
      const sectorCount = buffer[locOffset + 3];

      const timeOffset = HEADER_SIZE / 2 + i * 4;
      const timestamp = buffer.readUInt32BE(timeOffset);

      locations.push({
        chunkIndex: i,
        offsetSectors: rawOffset,
        sectorCount,
        timestamp,
        exists: rawOffset !== 0 && sectorCount !== 0
      });
    }

    return locations;
  }

  /**
   * Extracts a specific chunk from the .mca buffer by its index (0..1023).
   */
  public static extractChunk(buffer: Buffer, chunkIndex: number): ExtractedChunk | null {
    if (chunkIndex < 0 || chunkIndex >= CHUNKS_PER_REGION) {
      throw new Error(`Invalid chunk index: ${chunkIndex}`);
    }

    const locOffset = chunkIndex * 4;
    const offsetSectors = (buffer[locOffset] << 16) | (buffer[locOffset + 1] << 8) | buffer[locOffset + 2];
    const sectorCount = buffer[locOffset + 3];

    if (offsetSectors === 0 || sectorCount === 0) {
      return null; // Chunk does not exist
    }

    const byteOffset = offsetSectors * SECTOR_SIZE;
    if (byteOffset + 5 > buffer.length) {
      return null;
    }

    const length = buffer.readUInt32BE(byteOffset);
    const compressionType = buffer.readUInt8(byteOffset + 4);

    if (length <= 1 || byteOffset + 4 + length > buffer.length) {
      return null;
    }

    const compressedData = buffer.subarray(byteOffset + 5, byteOffset + 4 + length);
    const hash = crypto.createHash('sha256').update(compressedData).digest('hex');

    const timeOffset = HEADER_SIZE / 2 + chunkIndex * 4;
    const timestamp = buffer.readUInt32BE(timeOffset);
    const coords = indexToChunkCoords(chunkIndex);

    return {
      chunkIndex,
      chunkX: coords.chunkX,
      chunkZ: coords.chunkZ,
      timestamp,
      compressionType,
      data: compressedData,
      hash
    };
  }

  /**
   * Extracts all populated chunks from an .mca buffer.
   */
  public static extractAllChunks(buffer: Buffer): ExtractedChunk[] {
    const locations = this.readHeader(buffer);
    const chunks: ExtractedChunk[] = [];

    for (const loc of locations) {
      if (loc.exists) {
        const chunk = this.extractChunk(buffer, loc.chunkIndex);
        if (chunk) {
          chunks.push(chunk);
        }
      }
    }

    return chunks;
  }

  /**
   * Converts an ExtractedChunk into a network-serializable ChunkDelta.
   */
  public static toDelta(regionKey: string, chunk: ExtractedChunk): ChunkDelta {
    return {
      regionKey,
      chunkIndex: chunk.chunkIndex,
      chunkX: chunk.chunkX,
      chunkZ: chunk.chunkZ,
      timestamp: chunk.timestamp,
      compressionType: chunk.compressionType,
      dataBase64: chunk.data.toString('base64'),
      dataHash: chunk.hash
    };
  }

  /**
   * Reads an .mca file from disk safely.
   */
  public static readFromFile(filePath: string): Buffer {
    return fs.readFileSync(filePath);
  }
}
