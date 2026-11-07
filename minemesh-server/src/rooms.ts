import {
  RoomState,
  PeerProfile,
  generateRoomCode,
  isValidRoomCode,
  ChunkDelta,
  SyncPushPayload,
  SyncPullResponse,
  WSMessage,
  McaMerger
} from '@minemesh/shared';
import { AntiDuplicationLedger } from './ledger/anti-dup';
import { LockManager } from './ledger/locks';
import { HostElectionEngine } from './election';

export class RoomManager {
  private rooms: Map<string, RoomState> = new Map();
  // Persistent chunk deltas per room: roomCode -> (regionKey -> Map<chunkIndex, ChunkDelta>)
  private worldDeltas: Map<string, Map<string, Map<number, ChunkDelta>>> = new Map();
  // Playerdata storage: roomCode -> (uuid -> { dataBase64, lastModified })
  private playerdataStore: Map<string, Map<string, { uuid: string; dataBase64: string; lastModified: number }>> = new Map();

  public readonly antiDupLedger = new AntiDuplicationLedger();
  public readonly lockManager = new LockManager();

  /**
   * Creates a new mesh room with a unique 5-character code
   */
  public createRoom(worldName = 'MineMesh World'): RoomState {
    let code: string;
    let attempts = 0;
    do {
      code = generateRoomCode();
      attempts++;
    } while (this.rooms.has(code) && attempts < 100);

    const room: RoomState = {
      roomCode: code,
      createdAt: Date.now(),
      worldName,
      worldVersion: 1,
      peers: {},
      activeHostPeerId: null,
      serverPort: 25565,
      locks: {}
    };

    this.rooms.set(code, room);
    this.worldDeltas.set(code, new Map());
    this.playerdataStore.set(code, new Map());
    console.log(`[RoomManager] Created Room: ${code} ("${worldName}")`);
    return room;
  }

  public getRoom(roomCode: string): RoomState | null {
    const cleanCode = roomCode.trim().toUpperCase();
    return this.rooms.get(cleanCode) || null;
  }

  public ensureRoom(roomCode: string): RoomState {
    const cleanCode = roomCode.trim().toUpperCase();
    let room = this.rooms.get(cleanCode);
    if (!room) {
      room = {
        roomCode: cleanCode,
        createdAt: Date.now(),
        worldName: `World-${cleanCode}`,
        worldVersion: 1,
        peers: {},
        activeHostPeerId: null,
        serverPort: 25565,
        locks: {}
      };
      this.rooms.set(cleanCode, room);
      this.worldDeltas.set(cleanCode, new Map());
      this.playerdataStore.set(cleanCode, new Map());
    }
    return room;
  }

  public addOrUpdatePeer(roomCode: string, profile: PeerProfile): RoomState {
    const room = this.ensureRoom(roomCode);
    room.peers[profile.peerId] = {
      ...profile,
      isOnline: true,
      lastSeen: Date.now()
    };
    return room;
  }

  public setPeerOffline(roomCode: string, peerId: string): RoomState | null {
    const room = this.getRoom(roomCode);
    if (!room) return null;

    if (room.peers[peerId]) {
      room.peers[peerId].isOnline = false;
      room.peers[peerId].lastSeen = Date.now();
      room.peers[peerId].status = 'idle';
    }

    // Release chunk locks held by this peer
    this.lockManager.releaseLocks(roomCode, peerId);
    room.locks = this.lockManager.getLocks(roomCode);

    // If active host disconnected, trigger re-election
    if (room.activeHostPeerId === peerId) {
      room.activeHostPeerId = null;
    }

    return room;
  }

  /**
   * Applies incoming differential synchronization from a player session
   */
  public applySyncPush(payload: SyncPushPayload): { worldVersion: number; chunksStored: number } {
    const room = this.ensureRoom(payload.roomCode);
    let regionMap = this.worldDeltas.get(payload.roomCode);
    if (!regionMap) {
      regionMap = new Map();
      this.worldDeltas.set(payload.roomCode, regionMap);
    }

    let chunksStored = 0;

    for (const delta of payload.deltas) {
      let chunkMap = regionMap.get(delta.regionKey);
      if (!chunkMap) {
        chunkMap = new Map();
        regionMap.set(delta.regionKey, chunkMap);
      }

      const existing = chunkMap.get(delta.chunkIndex);
      if (!existing || delta.timestamp >= existing.timestamp) {
        chunkMap.set(delta.chunkIndex, delta);
        chunksStored++;
      }
    }

    // Store playerdata
    if (payload.playerData) {
      let pdMap = this.playerdataStore.get(payload.roomCode);
      if (!pdMap) {
        pdMap = new Map();
        this.playerdataStore.set(payload.roomCode, pdMap);
      }
      pdMap.set(payload.playerData.uuid, payload.playerData);
    }

    // Verify item transactions
    if (payload.itemTransactions && payload.itemTransactions.length > 0) {
      this.antiDupLedger.verifyAndRecordTransactions(
        payload.roomCode,
        payload.peerId,
        payload.itemTransactions
      );
    }

    room.worldVersion++;
    return { worldVersion: room.worldVersion, chunksStored };
  }

  /**
   * Prepares the sync pull response for a player opening their world
   */
  public getSyncPull(roomCode: string, sinceVersion = 0): SyncPullResponse {
    const room = this.ensureRoom(roomCode);
    const regionMap = this.worldDeltas.get(roomCode) || new Map();
    const allDeltas: ChunkDelta[] = [];

    for (const [_, chunkMap] of regionMap.entries()) {
      for (const [_, delta] of chunkMap.entries()) {
        allDeltas.push(delta);
      }
    }

    const pdMap = this.playerdataStore.get(roomCode) || new Map();
    const playerDataList = Array.from(pdMap.values());
    const quarantinedItems = this.antiDupLedger.getQuarantinedItems(roomCode);

    return {
      roomCode,
      currentWorldVersion: room.worldVersion,
      deltas: allDeltas,
      playerDataList,
      quarantinedItems
    };
  }
}
