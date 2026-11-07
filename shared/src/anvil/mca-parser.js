"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.McaParser = void 0;
const fs = __importStar(require("node:fs"));
const crypto = __importStar(require("node:crypto"));
const shared_1 = require("@minemesh/shared");
const SECTOR_SIZE = 4096;
const HEADER_SIZE = 8192; // 2 sectors: 0-4095 for locations, 4096-8191 for timestamps
const CHUNKS_PER_REGION = 1024; // 32x32 chunks
/**
 * Universal Minecraft Java Anvil (.mca) File Parser
 * Compatible with all Minecraft versions (1.2.1 through 1.21+).
 */
class McaParser {
    /**
     * Reads the 8KB header of an .mca file and returns all 1024 chunk metadata entries.
     */
    static readHeader(buffer) {
        if (buffer.length < HEADER_SIZE) {
            throw new Error(`Invalid MCA file: buffer too small (${buffer.length} bytes, expected at least 8192)`);
        }
        const locations = [];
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
    static extractChunk(buffer, chunkIndex) {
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
        const coords = (0, shared_1.indexToChunkCoords)(chunkIndex);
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
    static extractAllChunks(buffer) {
        const locations = this.readHeader(buffer);
        const chunks = [];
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
    static toDelta(regionKey, chunk) {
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
    static readFromFile(filePath) {
        return fs.readFileSync(filePath);
    }
}
exports.McaParser = McaParser;
