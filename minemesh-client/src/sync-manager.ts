import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  SyncPushPayload,
  SyncPullResponse,
  ChunkDelta
} from '@minemesh/shared';
import { ClientAnvilEngine, WorldPathInfo } from './anvil-engine';

export type SyncState = 'idle' | 'pulling' | 'ready_to_play' | 'playing' | 'pushing' | 'error';

export class ClientSyncManager {
  private anvilEngine = new ClientAnvilEngine();
  private state: SyncState = 'idle';
  private currentWorldVersion = 1;
  private watchTimer: NodeJS.Timeout | null = null;
  private lastModifiedTimestamp = 0;

  constructor(
    private serverBaseUrl: string,
    private roomCode: string,
    private peerId: string,
    private username: string,
    private onStateChange: (state: SyncState, message?: string) => void
  ) {}

  public getState(): SyncState {
    return this.state;
  }

  private setState(state: SyncState, message?: string): void {
    this.state = state;
    this.onStateChange(state, message);
  }

  /**
   * Pre-flight pull: downloads and merges all remote deltas before the player enters the world
   */
  public async preFlightPull(worldPaths: WorldPathInfo): Promise<boolean> {
    try {
      this.setState('pulling', 'Téléchargement des dernières modifications depuis le serveur...');

      const response = await fetch(`${this.serverBaseUrl}/api/sync/pull/${this.roomCode}`);
      if (!response.ok) {
        throw new Error(`Erreur serveur (${response.status}) lors du téléchargement.`);
      }

      const pullData: SyncPullResponse = await response.json();
      this.currentWorldVersion = pullData.currentWorldVersion;

      if (pullData.deltas.length > 0) {
        this.setState('pulling', `Application de ${pullData.deltas.length} chunks synchronisés...`);
        this.anvilEngine.applyIncomingDeltas(worldPaths, pullData.deltas);
      }

      if (pullData.playerDataList && pullData.playerDataList.length > 0) {
        this.anvilEngine.applyPlayerData(worldPaths, pullData.playerDataList);
      }

      this.setState('ready_to_play', 'Monde à jour et prêt pour le lancement.');
      return true;
    } catch (err: any) {
      console.error('[SyncManager] PreFlightPull error:', err);
      this.setState('error', `Échec de synchronisation: ${err.message}`);
      return false;
    }
  }

  /**
   * Starts monitoring the world directory for active play and post-flight push on exit
   */
  public startSessionWatcher(worldPaths: WorldPathInfo, onSaveDetected?: () => void): void {
    this.setState('playing', 'Session de jeu active...');

    let lastCheckTime = Date.now();
    let hasPlayed = false;

    // Periodic watcher (every 5 seconds) checking file mtime
    this.watchTimer = setInterval(async () => {
      if (!fs.existsSync(worldPaths.regionDir)) return;

      try {
        const files = fs.readdirSync(worldPaths.regionDir).filter(f => f.endsWith('.mca'));
        let maxMtime = 0;

        for (const file of files) {
          const stat = fs.statSync(path.join(worldPaths.regionDir, file));
          if (stat.mtimeMs > maxMtime) {
            maxMtime = stat.mtimeMs;
          }
        }

        // If files were written recently, user is playing
        if (maxMtime > lastCheckTime) {
          hasPlayed = true;
          this.lastModifiedTimestamp = maxMtime;
        }

        // If user stopped modifying files for > 15s after active play, trigger auto-commit
        if (hasPlayed && Date.now() - this.lastModifiedTimestamp > 15000) {
          hasPlayed = false;
          console.log('[SyncManager] World modification stopped. Triggering post-flight push...');
          await this.postFlightPush(worldPaths);
          if (onSaveDetected) onSaveDetected();
        }

        lastCheckTime = Date.now();
      } catch (err) {
        // Safe skip on lock
      }
    }, 5000);
  }

  /**
   * Post-flight push: extracts modified chunks and uploads them to the Raspberry Pi coordinator
   */
  public async postFlightPush(worldPaths: WorldPathInfo): Promise<boolean> {
    try {
      this.setState('pushing', 'Extraction des chunks modifiés...');
      const deltas = this.anvilEngine.extractModifiedDeltas(worldPaths);

      if (deltas.length === 0) {
        console.log('[SyncManager] Aucun chunk modifié à envoyer.');
        this.setState('idle', 'Monde synchronisé (aucun changement détecté).');
        return true;
      }

      this.setState('pushing', `Envoi de ${deltas.length} chunks modifiés vers le serveur...`);

      const payload: SyncPushPayload = {
        roomCode: this.roomCode,
        peerId: this.peerId,
        worldVersion: this.currentWorldVersion,
        deltas
      };

      const response = await fetch(`${this.serverBaseUrl}/api/sync/push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        throw new Error(`Erreur serveur (${response.status}) lors de l'envoi.`);
      }

      const result = await response.json();
      this.currentWorldVersion = result.worldVersion;
      this.setState('idle', `Synchronisation terminée ! (v${result.worldVersion})`);
      return true;
    } catch (err: any) {
      console.error('[SyncManager] PostFlightPush error:', err);
      this.setState('error', `Échec d'envoi: ${err.message}`);
      return false;
    }
  }

  public stopWatcher(): void {
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
  }
}
