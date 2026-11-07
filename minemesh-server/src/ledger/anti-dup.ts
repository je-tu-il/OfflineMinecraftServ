import * as crypto from 'node:crypto';
import { ItemTransaction, QuarantinedItem } from '@minemesh/shared';

export interface ContainerState {
  containerId: string; // e.g. "chest:-120,64,300"
  lastModifiedBy: string;
  lastModifiedTimestamp: number;
  itemFingerprints: Set<string>; // Set of hash(item_id + count + nbt)
}

/**
 * MineMesh Anti-Duplication Item Ledger & Conflict Detection
 * Prevents item dupe glitches between offline/asynchronous Minecraft sessions.
 */
export class AntiDuplicationLedger {
  private transactions: Map<string, ItemTransaction[]> = new Map(); // roomCode -> transactions
  private containers: Map<string, Map<string, ContainerState>> = new Map(); // roomCode -> (containerId -> state)
  private quarantinedItems: Map<string, QuarantinedItem[]> = new Map(); // roomCode -> quarantined items

  /**
   * Generates a deterministic fingerprint for an item stack
   */
  public static generateItemSignature(itemId: string, count: number, nbtDigest?: string): string {
    const raw = `${itemId}#${count}#${nbtDigest || 'vanilla'}`;
    return crypto.createHash('sha256').update(raw).digest('hex').substring(0, 16);
  }

  /**
   * Records a batch of item transactions and verifies anti-duplication constraints.
   * Returns newly flagged quarantined items if conflicts/dupes are detected.
   */
  public verifyAndRecordTransactions(
    roomCode: string,
    peerId: string,
    transactions: ItemTransaction[]
  ): QuarantinedItem[] {
    if (!this.transactions.has(roomCode)) {
      this.transactions.set(roomCode, []);
    }
    if (!this.quarantinedItems.has(roomCode)) {
      this.quarantinedItems.set(roomCode, []);
    }

    const roomTxs = this.transactions.get(roomCode)!;
    const roomQuarantined = this.quarantinedItems.get(roomCode)!;
    const newQuarantine: QuarantinedItem[] = [];

    for (const tx of transactions) {
      // Check for duplicate withdrawal of the same item signature across different peers
      if (tx.action === 'withdraw') {
        const conflictingWithdraw = roomTxs.find(
          pastTx =>
            pastTx.action === 'withdraw' &&
            pastTx.containerId === tx.containerId &&
            pastTx.itemSignature === tx.itemSignature &&
            pastTx.peerId !== peerId &&
            Math.abs(pastTx.timestamp - tx.timestamp) < 86400000 // within 24h offline window
        );

        if (conflictingWithdraw) {
          const qItem: QuarantinedItem = {
            id: `quarantine-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            itemSignature: tx.itemSignature,
            conflictingPeers: [conflictingWithdraw.peerId, peerId],
            reason: `Item duplicate withdrawal detected on container ${tx.containerId} during desynced play`,
            detectedAt: Date.now()
          };

          roomQuarantined.push(qItem);
          newQuarantine.push(qItem);
          console.warn(`[AntiDup] Collision detected! Item ${tx.itemSignature} quarantined.`);
          continue;
        }
      }

      roomTxs.push(tx);
    }

    // Keep transaction history bounded (last 1000 transactions per room)
    if (roomTxs.length > 1000) {
      this.transactions.set(roomCode, roomTxs.slice(roomTxs.length - 1000));
    }

    return newQuarantine;
  }

  public getQuarantinedItems(roomCode: string): QuarantinedItem[] {
    return this.quarantinedItems.get(roomCode) || [];
  }

  public clearQuarantinedItem(roomCode: string, itemId: string): boolean {
    const list = this.quarantinedItems.get(roomCode);
    if (!list) return false;
    const index = list.findIndex(q => q.id === itemId);
    if (index >= 0) {
      list.splice(index, 1);
      return true;
    }
    return false;
  }
}
