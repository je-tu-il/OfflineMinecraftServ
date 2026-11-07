import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { ChunkDelta, McaParser, McaMerger, MergeResult, ExtractedChunk } from '@minemesh/shared';

export interface WorldPathInfo {
  minecraftDir: string;
  savesDir: string;
  targetWorldDir: string;
  regionDir: string;
  playerdataDir: string;
}

export class ClientAnvilEngine {
  private chunkHashCache: Map<string, string> = new Map(); // "r.0.0.mca:index" -> sha256

  /**
   * Automatically resolves the Minecraft installation directory across Windows, macOS, Linux
   */
  public static getMinecraftDirectory(): string {
    const home = os.homedir();
    if (process.platform === 'win32') {
      const appdata = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
      return path.join(appdata, '.minecraft');
    } else if (process.platform === 'darwin') {
      return path.join(home, 'Library', 'Application Support', 'minecraft');
    } else {
      return path.join(home, '.minecraft');
    }
  }

  public static resolveWorldPaths(roomCode: string, customWorldName?: string): WorldPathInfo {
    const mcDir = this.getMinecraftDirectory();
    const savesDir = path.join(mcDir, 'saves');
    const folderName = customWorldName || `MineMesh_${roomCode}`;
    const targetWorldDir = path.join(savesDir, folderName);
    const regionDir = path.join(targetWorldDir, 'region');
    const playerdataDir = path.join(targetWorldDir, 'playerdata');

    return {
      minecraftDir: mcDir,
      savesDir,
      targetWorldDir,
      regionDir,
      playerdataDir
    };
  }

  /**
   * Scans local region folder and extracts only chunks that have changed compared to cache
   */
  public extractModifiedDeltas(worldPaths: WorldPathInfo): ChunkDelta[] {
    if (!fs.existsSync(worldPaths.regionDir)) {
      return [];
    }

    const deltas: ChunkDelta[] = [];
    const files = fs.readdirSync(worldPaths.regionDir).filter(f => f.endsWith('.mca'));

    for (const file of files) {
      const filePath = path.join(worldPaths.regionDir, file);
      try {
        const buffer = fs.readFileSync(filePath);
        const chunks = McaParser.extractAllChunks(buffer);

        for (const chunk of chunks) {
          const cacheKey = `${file}:${chunk.chunkIndex}`;
          const previousHash = this.chunkHashCache.get(cacheKey);

          if (previousHash !== chunk.hash) {
            this.chunkHashCache.set(cacheKey, chunk.hash);
            deltas.push(McaParser.toDelta(file, chunk));
          }
        }
      } catch (err) {
        console.warn(`[ClientAnvil] Skipping unreadable MCA file: ${file}`, err);
      }
    }

    return deltas;
  }

  /**
   * Injects received deltas into the local world save
   */
  public applyIncomingDeltas(worldPaths: WorldPathInfo, deltas: ChunkDelta[]): MergeResult[] {
    if (!fs.existsSync(worldPaths.regionDir)) {
      fs.mkdirSync(worldPaths.regionDir, { recursive: true });
    }

    // Group deltas by region file
    const byRegion = new Map<string, ChunkDelta[]>();
    for (const delta of deltas) {
      if (!byRegion.has(delta.regionKey)) {
        byRegion.set(delta.regionKey, []);
      }
      byRegion.get(delta.regionKey)!.push(delta);
    }

    const results: MergeResult[] = [];
    for (const [regionKey, regionDeltas] of byRegion.entries()) {
      const filePath = path.join(worldPaths.regionDir, regionKey);
      const res = McaMerger.mergeIntoFile(filePath, regionDeltas, false);
      results.push(res);

      // Update cache with newly applied chunks
      for (const d of regionDeltas) {
        this.chunkHashCache.set(`${regionKey}:${d.chunkIndex}`, d.dataHash);
      }
    }

    return results;
  }

  /**
   * Injects playerdata files
   */
  public applyPlayerData(
    worldPaths: WorldPathInfo,
    playerDataList: Array<{ uuid: string; dataBase64: string }>
  ): void {
    if (!fs.existsSync(worldPaths.playerdataDir)) {
      fs.mkdirSync(worldPaths.playerdataDir, { recursive: true });
    }

    for (const pd of playerDataList) {
      const filePath = path.join(worldPaths.playerdataDir, `${pd.uuid}.dat`);
      fs.writeFileSync(filePath, Buffer.from(pd.dataBase64, 'base64'));
    }
  }
}
