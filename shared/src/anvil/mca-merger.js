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
exports.McaMerger = void 0;
const fs = __importStar(require("node:fs"));
const path = __importStar(require("node:path"));
const mca_parser_1 = require("./mca-parser");
const SECTOR_SIZE = 4096;
const HEADER_SIZE = 8192;
const CHUNKS_PER_REGION = 1024;
/**
 * Universal Anvil Region (.mca) Differential Merger
 * Merges chunk deltas into master or local region files safely without sector corruption.
 */
class McaMerger {
    /**
     * Merges incoming chunk deltas into an existing or new .mca file buffer.
     * Resolves conflicts by timestamp (newer wins) or explicit override.
     */
    static mergeDeltas(existingBuffer, deltas, forceOverwrite = false) {
        const chunkMap = new Map();
        // 1. Load existing chunks if buffer exists
        if (existingBuffer && existingBuffer.length >= HEADER_SIZE) {
            try {
                const existingChunks = mca_parser_1.McaParser.extractAllChunks(existingBuffer);
                for (const chunk of existingChunks) {
                    chunkMap.set(chunk.chunkIndex, chunk);
                }
            }
            catch (err) {
                console.warn('Warning: existing MCA buffer corrupted, will rebuild cleanly with available deltas.');
            }
        }
        let chunksMerged = 0;
        let chunksSkipped = 0;
        // 2. Apply deltas
        for (const delta of deltas) {
            const existing = chunkMap.get(delta.chunkIndex);
            // Only apply if forceOverwrite is true, or chunk doesn't exist, or delta has newer timestamp
            if (forceOverwrite || !existing || delta.timestamp >= existing.timestamp) {
                chunkMap.set(delta.chunkIndex, {
                    chunkIndex: delta.chunkIndex,
                    chunkX: delta.chunkX,
                    chunkZ: delta.chunkZ,
                    timestamp: delta.timestamp,
                    compressionType: delta.compressionType,
                    data: Buffer.from(delta.dataBase64, 'base64'),
                    hash: delta.dataHash
                });
                chunksMerged++;
            }
            else {
                chunksSkipped++;
            }
        }
        // 3. Serialize all chunks into standard Anvil .mca format
        const rebuiltBuffer = this.buildMcaBuffer(chunkMap);
        const regionKey = deltas.length > 0 ? deltas[0].regionKey : 'unknown.mca';
        return {
            buffer: rebuiltBuffer,
            result: {
                regionKey,
                chunksMerged,
                chunksSkipped,
                totalChunksInFile: chunkMap.size,
                finalFileSize: rebuiltBuffer.length
            }
        };
    }
    /**
     * Merges deltas directly into a file on disk (atomic write with .tmp).
     */
    static mergeIntoFile(filePath, deltas, forceOverwrite = false) {
        let existingBuffer = null;
        if (fs.existsSync(filePath)) {
            existingBuffer = fs.readFileSync(filePath);
        }
        const { buffer: newBuffer, result } = this.mergeDeltas(existingBuffer, deltas, forceOverwrite);
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        // Atomic write to avoid partial writes if process is terminated
        const tempPath = `${filePath}.tmp.${Date.now()}`;
        fs.writeFileSync(tempPath, newBuffer);
        fs.renameSync(tempPath, filePath);
        return result;
    }
    /**
     * Builds an Anvil .mca file buffer from a map of chunks.
     * Guarantees 4096-byte sector alignment according to Minecraft specs.
     */
    static buildMcaBuffer(chunks) {
        // Header is always 8192 bytes (2 sectors: 0 and 1)
        const header = Buffer.alloc(HEADER_SIZE, 0);
        const dataSectors = [];
        let currentSector = 2; // Data chunks start at sector 2 (byte 8192)
        for (let i = 0; i < CHUNKS_PER_REGION; i++) {
            const chunk = chunks.get(i);
            if (!chunk)
                continue;
            // Chunk payload: 4 bytes length + 1 byte compression + compressed data
            const payloadLength = 1 + chunk.data.length; // +1 for compression byte
            const totalChunkBytes = 4 + payloadLength;
            // Calculate sector count (rounded up to nearest multiple of 4096)
            const sectorCount = Math.ceil(totalChunkBytes / SECTOR_SIZE);
            const paddedSize = sectorCount * SECTOR_SIZE;
            const chunkBuffer = Buffer.alloc(paddedSize, 0);
            chunkBuffer.writeUInt32BE(payloadLength, 0);
            chunkBuffer.writeUInt8(chunk.compressionType, 4);
            chunk.data.copy(chunkBuffer, 5);
            // Write location in header: 3 bytes sector offset + 1 byte sector count
            const locOffset = i * 4;
            header[locOffset] = (currentSector >> 16) & 0xFF;
            header[locOffset + 1] = (currentSector >> 8) & 0xFF;
            header[locOffset + 2] = currentSector & 0xFF;
            header[locOffset + 3] = sectorCount & 0xFF;
            // Write timestamp in header: 4 bytes big endian unsigned int
            const timeOffset = HEADER_SIZE / 2 + i * 4;
            header.writeUInt32BE(chunk.timestamp, timeOffset);
            dataSectors.push(chunkBuffer);
            currentSector += sectorCount;
        }
        return Buffer.concat([header, ...dataSectors]);
    }
}
exports.McaMerger = McaMerger;
