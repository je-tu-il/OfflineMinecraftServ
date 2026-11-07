import { HardwareMetrics } from './types';

// 31-character unambiguous charset (no 0/O, no 1/I/L)
const ROOM_CODE_CHARSET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a 5-character high-entropy room code (e.g. "K7M9P")
 * Over 33.5 million unique combinations.
 */
export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    const randomIndex = Math.floor(Math.random() * ROOM_CODE_CHARSET.length);
    code += ROOM_CODE_CHARSET[randomIndex];
  }
  return code;
}

export function isValidRoomCode(code: string): boolean {
  if (!code || typeof code !== 'string') return false;
  const clean = code.trim().toUpperCase();
  if (clean.length !== 5) return false;
  for (const ch of clean) {
    if (!ROOM_CODE_CHARSET.includes(ch)) return false;
  }
  return true;
}

/**
 * Calculates a normalized hardware power score (0 to 100+).
 * Formula balances RAM (memory for 300+ mods) and CPU single/multi-thread power.
 */
export function calculatePowerScore(metrics: HardwareMetrics): number {
  // RAM score (16GB = 40 pts, 32GB = 50 pts, capped at 60)
  const ramGb = metrics.freeRamMb / 1024;
  const ramScore = Math.min(60, ramGb * 2.5);

  // CPU Score: based on measured benchmark operations + cores
  const rawCpuScore = (metrics.benchScore / 5000) * 30;
  const coreBonus = Math.min(10, metrics.cpuCores * 1.25);
  const cpuScore = Math.min(40, rawCpuScore + coreBonus);

  const total = Math.round((ramScore + cpuScore) * 10) / 10;
  return Math.max(5, total);
}

export function chunkCoordsToIndex(chunkX: number, chunkZ: number): number {
  const normX = ((chunkX % 32) + 32) % 32;
  const normZ = ((chunkZ % 32) + 32) % 32;
  return normX + normZ * 32;
}

export function indexToChunkCoords(index: number): { chunkX: number; chunkZ: number } {
  return {
    chunkX: index % 32,
    chunkZ: Math.floor(index / 32)
  };
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}
