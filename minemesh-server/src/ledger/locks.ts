import { ChunkLock } from '@minemesh/shared';

export interface BlockEvent {
  roomCode: string;
  peerId: string;
  username: string;
  chunkKey: string; // e.g. "r.0.0:12,18"
  blockPos: { x: number; y: number; z: number };
  action: 'place' | 'break' | 'interact';
  timestamp: number;
}

/**
 * Manages lightweight chunk leases and block action logs on the Raspberry Pi
 */
export class LockManager {
  private roomLocks: Map<string, Map<string, ChunkLock>> = new Map(); // roomCode -> (chunkKey -> ChunkLock)
  private activityLogs: Map<string, BlockEvent[]> = new Map(); // roomCode -> recent block events

  /**
   * Attempts to lease a set of chunks for a player
   */
  public acquireLocks(
    roomCode: string,
    peerId: string,
    username: string,
    chunkKeys: string[],
    leaseDurationMs = 3600000 // 1 hour default lease
  ): { granted: string[]; denied: string[] } {
    if (!this.roomLocks.has(roomCode)) {
      this.roomLocks.set(roomCode, new Map());
    }

    const locks = this.roomLocks.get(roomCode)!;
    const now = Date.now();
    const granted: string[] = [];
    const denied: string[] = [];

    // Clean expired locks first
    for (const [key, lock] of locks.entries()) {
      if (lock.leaseExpiresAt <= now) {
        locks.delete(key);
      }
    }

    for (const key of chunkKeys) {
      const existing = locks.get(key);
      if (existing && existing.lockedByPeerId !== peerId && existing.leaseExpiresAt > now) {
        denied.push(key);
      } else {
        locks.set(key, {
          chunkKey: key,
          lockedByPeerId: peerId,
          lockedByUsername: username,
          leaseExpiresAt: now + leaseDurationMs
        });
        granted.push(key);
      }
    }

    return { granted, denied };
  }

  public releaseLocks(roomCode: string, peerId: string): void {
    const locks = this.roomLocks.get(roomCode);
    if (!locks) return;

    for (const [key, lock] of locks.entries()) {
      if (lock.lockedByPeerId === peerId) {
        locks.delete(key);
      }
    }
  }

  public getLocks(roomCode: string): Record<string, ChunkLock> {
    const locks = this.roomLocks.get(roomCode);
    if (!locks) return {};

    const now = Date.now();
    const result: Record<string, ChunkLock> = {};
    for (const [key, lock] of locks.entries()) {
      if (lock.leaseExpiresAt > now) {
        result[key] = lock;
      }
    }
    return result;
  }

  /**
   * Logs a lightweight block action event on the Raspberry Pi
   */
  public logBlockEvent(event: BlockEvent): void {
    if (!this.activityLogs.has(event.roomCode)) {
      this.activityLogs.set(event.roomCode, []);
    }
    const list = this.activityLogs.get(event.roomCode)!;
    list.push(event);

    // Keep only last 200 events per room to minimize RAM usage on Raspberry Pi
    if (list.length > 200) {
      this.activityLogs.set(event.roomCode, list.slice(list.length - 200));
    }
  }

  public getRecentEvents(roomCode: string): BlockEvent[] {
    return this.activityLogs.get(roomCode) || [];
  }
}
