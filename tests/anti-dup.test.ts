import { describe, it } from 'node:test';
import * as assert from 'node:assert';
import { AntiDuplicationLedger } from '../minemesh-server/dist/ledger/anti-dup.js';
import type { ItemTransaction } from '../shared/dist/index.js';

describe('Anti-Duplication Item Ledger & Conflict Detection', () => {
  it('should detect and quarantine duplicate withdrawals from the same container across desynced players', () => {
    const ledger = new AntiDuplicationLedger();
    const roomCode = 'K7M9P';
    const diamondSignature = AntiDuplicationLedger.generateItemSignature('minecraft:diamond', 64);
    const containerId = 'chest:100,64,-200:minecraft:overworld';

    // Player A withdraws 64 diamonds while playing offline
    const txA: ItemTransaction = {
      txId: 'tx-1',
      peerId: 'peer-player-A',
      timestamp: 100000,
      itemSignature: diamondSignature,
      action: 'withdraw',
      containerId
    };

    const quarantineAfterA = ledger.verifyAndRecordTransactions(roomCode, 'peer-player-A', [txA]);
    assert.strictEqual(quarantineAfterA.length, 0); // Legitimate first withdrawal

    // Player B also withdraws 64 diamonds from the same container in an asynchronous offline session
    const txB: ItemTransaction = {
      txId: 'tx-2',
      peerId: 'peer-player-B',
      timestamp: 105000,
      itemSignature: diamondSignature,
      action: 'withdraw',
      containerId
    };

    const quarantineAfterB = ledger.verifyAndRecordTransactions(roomCode, 'peer-player-B', [txB]);
    assert.strictEqual(quarantineAfterB.length, 1);
    assert.strictEqual(quarantineAfterB[0].itemSignature, diamondSignature);
    assert.ok(quarantineAfterB[0].conflictingPeers.includes('peer-player-A'));
    assert.ok(quarantineAfterB[0].conflictingPeers.includes('peer-player-B'));

    // Check ledger state
    const allQuarantined = ledger.getQuarantinedItems(roomCode);
    assert.strictEqual(allQuarantined.length, 1);
  });
});
