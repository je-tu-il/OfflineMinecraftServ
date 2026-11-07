import { PeerProfile, ElectionResult, calculatePowerScore } from '@minemesh/shared';

/**
 * MineMesh Dynamic Host Election Engine
 * Ranks all online machines and dynamically designates the most powerful PC as game host.
 */
export class HostElectionEngine {
  /**
   * Conducts an election among all active peers in a room.
   */
  public static electHost(
    roomCode: string,
    peers: PeerProfile[],
    serverRelayHost: string,
    relayPort: number
  ): ElectionResult | null {
    const onlinePeers = peers.filter(p => p.isOnline);
    if (onlinePeers.length === 0) return null;

    // Calculate score for each peer
    const scoredPeers = onlinePeers.map(peer => {
      const powerScore = peer.hardware ? calculatePowerScore(peer.hardware) : 10;
      return {
        peerId: peer.peerId,
        username: peer.username,
        powerScore,
        directAddress: peer.directAddress
      };
    });

    // Sort descending by powerScore (most powerful first)
    scoredPeers.sort((a, b) => b.powerScore - a.powerScore);

    const rankings = scoredPeers.map((p, idx) => ({
      peerId: p.peerId,
      username: p.username,
      powerScore: p.powerScore,
      rank: idx + 1
    }));

    const winner = scoredPeers[0];

    // Determine connection target
    const target = winner.directAddress
      ? {
          type: 'lan_direct' as const,
          host: winner.directAddress.split(':')[0],
          port: parseInt(winner.directAddress.split(':')[1] || '25565', 10)
        }
      : {
          type: 'relay_fallback' as const,
          host: serverRelayHost,
          port: relayPort
        };

    return {
      roomCode,
      timestamp: Date.now(),
      electedHostPeerId: winner.peerId,
      electedUsername: winner.username,
      rankings,
      connectionTarget: target
    };
  }
}
