import * as http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  WSMessage,
  RoomState,
  PeerProfile,
  HardwareMetrics,
  SyncPushPayload,
  SyncPullResponse
} from '@minemesh/shared';
import { RoomManager } from './rooms';
import { HostElectionEngine } from './election';

const PORT = parseInt(process.env.PORT || '3000', 10);
const RELAY_PORT = parseInt(process.env.RELAY_PORT || '25566', 10);
const PUBLIC_HOST = process.env.PUBLIC_HOST || 'localhost';

const roomManager = new RoomManager();

interface ConnectedClient {
  ws: WebSocket;
  peerId: string;
  roomCode?: string;
  username?: string;
  hardware?: HardwareMetrics;
  profile?: PeerProfile;
}

const clients = new Map<WebSocket, ConnectedClient>();

// Create HTTP server for REST & WebSocket upgrade
const server = http.createServer((req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', `http://${req.headers.host}`);

  // Health check
  if (url.pathname === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'online',
      service: 'MineMesh Coordinator',
      memory: process.memoryUsage(),
      uptime: process.uptime()
    }));
    return;
  }

  // Create room endpoint
  if (url.pathname === '/api/room/create' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        const room = roomManager.createRoom(parsed.worldName || 'MineMesh World');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(room));
      } catch (err: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Get room state
  if (url.pathname.startsWith('/api/room/') && req.method === 'GET') {
    const code = url.pathname.replace('/api/room/', '').toUpperCase();
    const room = roomManager.getRoom(code);
    if (!room) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Room "${code}" not found` }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(room));
    return;
  }

  // Sync Push (Upload changed chunks from solo session)
  if (url.pathname === '/api/sync/push' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const payload: SyncPushPayload = JSON.parse(body);
        const result = roomManager.applySyncPush(payload);
        
        // Broadcast sync notification to other peers in room
        broadcastToRoom(payload.roomCode, {
          type: 'NOTIFICATION',
          payload: {
            level: 'info',
            title: 'Monde synchronisé',
            message: `Nouvelles modifications sauvegardées (${result.chunksStored} chunks, v${result.worldVersion})`
          }
        });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, ...result }));
      } catch (err: any) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
    });
    return;
  }

  // Sync Pull (Download chunks when starting world)
  if (url.pathname.startsWith('/api/sync/pull/') && req.method === 'GET') {
    const code = url.pathname.replace('/api/sync/pull/', '').toUpperCase();
    const data = roomManager.getSyncPull(code);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
    return;
  }

  // 404 default
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

// WebSocket Server
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  const client: ConnectedClient = {
    ws,
    peerId: `peer-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`
  };
  clients.set(ws, client);

  ws.on('message', (raw) => {
    try {
      const msg: WSMessage = JSON.parse(raw.toString());
      handleWSMessage(client, msg);
    } catch (err) {
      console.error('Invalid WS message received:', err);
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(client);
    clients.delete(ws);
  });
});

function buildPeerProfile(client: ConnectedClient, roomCode: string): PeerProfile {
  return {
    peerId: client.peerId,
    username: client.username || 'Minecrafter',
    roomCode,
    hardware: client.hardware || {
      totalRamMb: 8192,
      freeRamMb: 4096,
      cpuCores: 4,
      cpuModel: 'Standard CPU',
      benchScore: 2500,
      powerScore: 35
    },
    isOnline: true,
    status: 'idle',
    lastSeen: Date.now(),
    clientVersion: '1.0.0'
  };
}

function leaveCurrentRoom(client: ConnectedClient): void {
  if (!client.roomCode || !client.profile) return;
  const oldRoomCode = client.roomCode;
  const oldProfile = client.profile;
  console.log(`[WS] Peer left: ${oldProfile.username} (${client.peerId})`);
  roomManager.setPeerOffline(oldRoomCode, client.peerId);

  broadcastToRoom(oldRoomCode, {
    type: 'PEER_LEFT',
    payload: { peerId: client.peerId }
  }, client.ws);

  broadcastToRoom(oldRoomCode, {
    type: 'NOTIFICATION',
    payload: {
      level: 'warn',
      title: 'Joueur déconnecté',
      message: `${oldProfile.username} a quitté la session.`
    }
  }, client.ws);

  client.roomCode = undefined;
  client.profile = undefined;
  triggerElectionIfEligible(oldRoomCode);
}

function handleWSMessage(client: ConnectedClient, msg: WSMessage): void {
  switch (msg.type) {
    case 'HELLO': {
      // Client initial handshake with peerId, username, and hardware profile
      if (msg.payload.peerId) {
        client.peerId = msg.payload.peerId;
      }
      client.username = msg.payload.username || client.username;
      client.hardware = msg.payload.hardware || client.hardware;
      break;
    }

    case 'CREATE_ROOM': {
      leaveCurrentRoom(client);
      if (msg.payload.peerId) client.peerId = msg.payload.peerId;
      if (msg.payload.username) client.username = msg.payload.username;
      if (msg.payload.hardware) client.hardware = msg.payload.hardware;

      const room = roomManager.createRoom(msg.payload.worldName);
      client.roomCode = room.roomCode;
      const profile = buildPeerProfile(client, room.roomCode);
      client.profile = profile;

      const updatedRoom = roomManager.addOrUpdatePeer(room.roomCode, profile);
      updatedRoom.activeHostPeerId = profile.peerId;

      sendWS(client.ws, { type: 'ROOM_STATE', payload: updatedRoom });
      triggerElectionIfEligible(room.roomCode);
      break;
    }

    case 'JOIN_ROOM': {
      const code = (msg.payload.roomCode || '').trim().toUpperCase();
      const room = roomManager.getRoom(code);
      if (!room) {
        sendWS(client.ws, {
          type: 'NOTIFICATION',
          payload: {
            level: 'error',
            title: 'Code Invalide',
            message: `Le code de salon "${code}" n'existe pas.`
          }
        });
        return;
      }

      leaveCurrentRoom(client);
      if (msg.payload.peerId) client.peerId = msg.payload.peerId;
      if (msg.payload.username) client.username = msg.payload.username;
      if (msg.payload.hardware) client.hardware = msg.payload.hardware;

      client.roomCode = code;
      const profile = buildPeerProfile(client, code);
      client.profile = profile;

      const updatedRoom = roomManager.addOrUpdatePeer(code, profile);

      sendWS(client.ws, { type: 'ROOM_STATE', payload: updatedRoom });

      // Notify others in room
      broadcastToRoom(code, {
        type: 'PEER_JOINED',
        payload: profile
      }, client.ws);

      broadcastToRoom(code, {
        type: 'NOTIFICATION',
        payload: {
          level: 'success',
          title: 'Nouveau Joueur',
          message: `${profile.username} est maintenant connecté !`
        }
      });

      // Check if host election is appropriate
      triggerElectionIfEligible(code);
      break;
    }

    case 'LEAVE_ROOM': {
      leaveCurrentRoom(client);
      break;
    }

    case 'PEER_STATUS_UPDATE': {
      if (client.roomCode && client.profile) {
        client.profile.status = msg.payload.status;
        roomManager.addOrUpdatePeer(client.roomCode, client.profile);
        broadcastToRoom(client.roomCode, msg);
      }
      break;
    }

    case 'ELECTION_TRIGGER': {
      if (client.roomCode) {
        triggerElectionIfEligible(client.roomCode);
      }
      break;
    }

    case 'CHUNK_LOCK_REQUEST': {
      if (client.roomCode && client.profile) {
        const { granted, denied } = roomManager.lockManager.acquireLocks(
          client.roomCode,
          client.peerId,
          client.profile.username,
          msg.payload.chunkKeys
        );
        sendWS(client.ws, {
          type: 'CHUNK_LOCK_RESPONSE',
          payload: { granted, denied }
        });
      }
      break;
    }
  }
}

function triggerElectionIfEligible(roomCode: string): void {
  const room = roomManager.getRoom(roomCode);
  if (!room) return;

  const onlinePeers = (Object.values(room.peers) as PeerProfile[]).filter(p => p.isOnline);
  if (onlinePeers.length >= 1) {
    const election = HostElectionEngine.electHost(
      roomCode,
      onlinePeers,
      PUBLIC_HOST,
      RELAY_PORT
    );

    if (election) {
      room.activeHostPeerId = election.electedHostPeerId;
      console.log(`[HostElection] Room ${roomCode}: Elected Host -> ${election.electedUsername} (Score: ${election.rankings[0].powerScore})`);

      broadcastToRoom(roomCode, {
        type: 'ELECTION_RESULT',
        payload: election
      });

      broadcastToRoom(roomCode, {
        type: 'NOTIFICATION',
        payload: {
          level: 'info',
          title: 'Hôte sélectionné automatiquement',
          message: `Le PC de ${election.electedUsername} a été élu serveur hôte (Score matériel le plus élevé).`
        }
      });
    }
  }
}

function sendWS(ws: WebSocket, msg: WSMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastToRoom(roomCode: string, msg: WSMessage, excludeWs?: WebSocket): void {
  const payload = JSON.stringify(msg);
  for (const [ws, c] of clients.entries()) {
    if (c.roomCode === roomCode && ws !== excludeWs && ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`=====================================================`);
  console.log(`  MineMesh Central Coordinator Running on port ${PORT}`);
  console.log(`  Optimized for Raspberry Pi / Low-spec ARM devices`);
  console.log(`  REST API & WebSocket: ws://0.0.0.0:${PORT}`);
  console.log(`=====================================================`);
});
