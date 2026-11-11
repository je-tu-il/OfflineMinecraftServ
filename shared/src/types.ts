/**
 * MineMesh Shared Protocol & Architecture Types
 */

export type PeerStatus = 
  | 'idle' 
  | 'benchmarking' 
  | 'syncing' 
  | 'hosting' 
  | 'playing_solo' 
  | 'playing_client';

export interface HardwareMetrics {
  totalRamMb: number;
  freeRamMb: number;
  cpuCores: number;
  cpuModel: string;
  benchScore: number; // Iterations in bench test (higher is faster)
  powerScore: number; // Computed score: RAM * 0.4 + CPU * 0.6
}

export interface PeerProfile {
  peerId: string;
  username: string;
  roomCode: string;
  hardware: HardwareMetrics;
  isOnline: boolean;
  status: PeerStatus;
  lastSeen: number;
  clientVersion: string;
  directAddress?: string; // LAN or P2P address if reachable
}

export interface RoomState {
  roomCode: string; // 5 characters (e.g. "K7M9P")
  createdAt: number;
  worldName: string;
  worldVersion: number;
  peers: Record<string, PeerProfile>;
  activeHostPeerId: string | null;
  serverPort: number;
  locks: Record<string, ChunkLock>; // Key: "r.X.Z:chunkX,chunkZ" -> ChunkLock
}

export interface ChunkLock {
  chunkKey: string;
  lockedByPeerId: string;
  lockedByUsername: string;
  leaseExpiresAt: number;
}

export interface ElectionResult {
  roomCode: string;
  timestamp: number;
  electedHostPeerId: string;
  electedUsername: string;
  rankings: Array<{
    peerId: string;
    username: string;
    powerScore: number;
    rank: number;
  }>;
  connectionTarget: {
    type: 'lan_direct' | 'relay_fallback';
    host: string;
    port: number;
  };
}

export interface ChunkCoordinate {
  regionX: number;
  regionZ: number;
  chunkX: number; // 0..31
  chunkZ: number; // 0..31
}

export interface ChunkDelta {
  regionKey: string; // e.g. "r.0.0.mca"
  chunkIndex: number; // 0..1023 (chunkX + chunkZ * 32)
  chunkX: number;
  chunkZ: number;
  timestamp: number;
  compressionType: number; // 2 = Zlib, 1 = GZip
  dataBase64: string;
  dataHash: string; // SHA-256 of compressed payload
}

export interface SyncPushPayload {
  roomCode: string;
  peerId: string;
  worldVersion: number;
  deltas: ChunkDelta[];
  playerData?: {
    uuid: string;
    dataBase64: string;
    lastModified: number;
  };
  itemTransactions?: ItemTransaction[];
}

export interface SyncPullResponse {
  roomCode: string;
  currentWorldVersion: number;
  deltas: ChunkDelta[];
  playerDataList: Array<{
    uuid: string;
    dataBase64: string;
    lastModified: number;
  }>;
  quarantinedItems: QuarantinedItem[];
}

export interface ItemTransaction {
  txId: string;
  peerId: string;
  timestamp: number;
  itemSignature: string; // e.g. "minecraft:diamond#count=64#nbt_hash=a1b2c3"
  action: 'withdraw' | 'deposit';
  containerId: string; // e.g. "chest:-120,64,300:dim0"
}

export interface QuarantinedItem {
  id: string;
  itemSignature: string;
  conflictingPeers: string[];
  reason: string;
  detectedAt: number;
}

// WebSocket Signaling Messages
export type WSMessage =
  | { type: 'HELLO'; payload: { peerId?: string; clientVersion: string; username: string; hardware: HardwareMetrics } }
  | { type: 'CREATE_ROOM'; payload: { worldName: string; username?: string; peerId?: string; hardware?: HardwareMetrics } }
  | { type: 'JOIN_ROOM'; payload: { roomCode: string; username?: string; peerId?: string; hardware?: HardwareMetrics } }
  | { type: 'LEAVE_ROOM'; payload?: { roomCode?: string } }
  | { type: 'ROOM_STATE'; payload: RoomState }
  | { type: 'PEER_JOINED'; payload: PeerProfile }
  | { type: 'PEER_LEFT'; payload: { peerId: string } }
  | { type: 'PEER_STATUS_UPDATE'; payload: { peerId: string; status: PeerStatus } }
  | { type: 'ELECTION_TRIGGER'; payload: { roomCode: string } }
  | { type: 'ELECTION_RESULT'; payload: ElectionResult }
  | { type: 'HOST_OFFLINE'; payload: { previousHostPeerId: string } }
  | { type: 'CHUNK_LOCK_REQUEST'; payload: { roomCode: string; chunkKeys: string[] } }
  | { type: 'CHUNK_LOCK_RESPONSE'; payload: { granted: string[]; denied: string[] } }
  | { type: 'NOTIFICATION'; payload: { level: 'info' | 'success' | 'warn' | 'error'; title: string; message: string } };
