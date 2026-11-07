import { describe, it } from 'node:test';
import * as assert from 'node:assert';
import { calculatePowerScore } from '../shared/dist/index.js';
import type { PeerProfile } from '../shared/dist/index.js';
import { HostElectionEngine } from '../minemesh-server/dist/election.js';

describe('Dynamic Hardware Host Election', () => {
  it('should calculate accurate power scores based on RAM and CPU metrics', () => {
    // Weak PC (e.g. 4GB RAM, dual-core laptop)
    const weakHw = {
      totalRamMb: 4096,
      freeRamMb: 2048,
      cpuCores: 2,
      cpuModel: 'Intel Celeron',
      benchScore: 800,
      powerScore: 0
    };
    const weakScore = calculatePowerScore(weakHw);

    // Powerful Gaming Desktop (32GB RAM, 8-core CPU)
    const strongHw = {
      totalRamMb: 32768,
      freeRamMb: 24576,
      cpuCores: 16,
      cpuModel: 'AMD Ryzen 7 7800X3D',
      benchScore: 8500,
      powerScore: 0
    };
    const strongScore = calculatePowerScore(strongHw);

    assert.ok(strongScore > weakScore);
    assert.ok(strongScore > 80);
    assert.ok(weakScore < 20);
  });

  it('should elect the most powerful PC as host among 5 players', () => {
    const peers: PeerProfile[] = [
      {
        peerId: 'peer-1',
        username: 'Jules_WeakLaptop',
        roomCode: 'K7M9P',
        isOnline: true,
        status: 'idle',
        lastSeen: Date.now(),
        clientVersion: '1.0.0',
        hardware: {
          totalRamMb: 4096,
          freeRamMb: 1500,
          cpuCores: 2,
          cpuModel: 'Intel i3',
          benchScore: 900,
          powerScore: 12
        }
      },
      {
        peerId: 'peer-2',
        username: 'Alex_MediumPC',
        roomCode: 'K7M9P',
        isOnline: true,
        status: 'idle',
        lastSeen: Date.now(),
        clientVersion: '1.0.0',
        hardware: {
          totalRamMb: 16384,
          freeRamMb: 8000,
          cpuCores: 6,
          cpuModel: 'Intel i5',
          benchScore: 3500,
          powerScore: 48
        }
      },
      {
        peerId: 'peer-3',
        username: 'Lucas_BeastPC',
        roomCode: 'K7M9P',
        isOnline: true,
        status: 'idle',
        lastSeen: Date.now(),
        clientVersion: '1.0.0',
        hardware: {
          totalRamMb: 32768,
          freeRamMb: 20000,
          cpuCores: 12,
          cpuModel: 'AMD Ryzen 9',
          benchScore: 9200,
          powerScore: 94
        }
      },
      {
        peerId: 'peer-4',
        username: 'Chloe_MacBook',
        roomCode: 'K7M9P',
        isOnline: true,
        status: 'idle',
        lastSeen: Date.now(),
        clientVersion: '1.0.0',
        hardware: {
          totalRamMb: 16384,
          freeRamMb: 6000,
          cpuCores: 8,
          cpuModel: 'Apple M2',
          benchScore: 4800,
          powerScore: 56
        }
      },
      {
        peerId: 'peer-5',
        username: 'Sam_OldPC',
        roomCode: 'K7M9P',
        isOnline: false, // Offline player should not be elected!
        status: 'idle',
        lastSeen: Date.now(),
        clientVersion: '1.0.0',
        hardware: {
          totalRamMb: 65536,
          freeRamMb: 50000,
          cpuCores: 24,
          cpuModel: 'Offline Monster',
          benchScore: 15000,
          powerScore: 100
        }
      }
    ];

    const election = HostElectionEngine.electHost('K7M9P', peers, 'raspberrypi.local', 25566);

    assert.ok(election !== null);
    // Lucas_BeastPC has highest powerScore among ONLINE players
    assert.strictEqual(election.electedUsername, 'Lucas_BeastPC');
    assert.strictEqual(election.electedHostPeerId, 'peer-3');
    assert.strictEqual(election.rankings[0].rank, 1);
    assert.strictEqual(election.rankings.length, 4); // Only the 4 online peers
  });
});
