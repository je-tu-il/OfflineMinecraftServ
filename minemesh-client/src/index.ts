import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { exec } from 'node:child_process';
import { WebSocketServer, WebSocket } from 'ws';
import {
  HardwareMetrics,
  WSMessage,
  RoomState,
  PeerProfile,
  ElectionResult,
  generateRoomCode
} from '@minemesh/shared';
import { HardwareBenchmark } from './hardware';
import { MinecraftLocalProxy } from './proxy';
import { ClientSyncManager } from './sync-manager';
import { ClientAnvilEngine } from './anvil-engine';

const WEB_PORT = parseInt(process.env.WEB_PORT || '35565', 10);
const SERVER_URL = process.env.SERVER_URL || 'http://localhost:3000';
const SERVER_WS_URL = process.env.SERVER_WS_URL || 'ws://localhost:3000';

let myHardware: HardwareMetrics;
let myPeerId = `peer-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
let myUsername = 'Joueur';
let currentRoomCode: string | null = null;
let currentRoomState: RoomState | null = null;
let currentElectionResult: ElectionResult | null = null;
let isLocalStandaloneRoom = false;

let serverWs: WebSocket | null = null;
let coordinatorConnected = false;
let reconnectTimer: NodeJS.Timeout | null = null;
let syncManager: ClientSyncManager | null = null;
const proxy = new MinecraftLocalProxy({ listenPort: parseInt(process.env.PROXY_PORT || '25565', 10) });

const uiClients = new Set<WebSocket>();

async function main() {
  console.log(`=====================================================`);
  console.log(`  MineMesh Companion Starting...`);
  console.log(`=====================================================`);

  // 1. Run Hardware Benchmark
  console.log(`[Init] Running quick hardware benchmark...`);
  myHardware = await HardwareBenchmark.runBenchmark();
  console.log(`[Init] RAM: ${myHardware.freeRamMb}MB / ${myHardware.totalRamMb}MB, CPU: ${myHardware.cpuCores} cores, Score: ${myHardware.powerScore}/100`);

  // 2. Start Local Minecraft Proxy
  try {
    await proxy.start();
  } catch (err: any) {
    console.warn(`[Proxy] Could not start on port 25565: ${err.message}`);
  }

  // 3. Connect to Raspberry Pi Coordinator
  connectToCoordinator();

  // 4. Start Local Dashboard Web Server
  startWebServer();
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToCoordinator();
  }, 3000);
}

function connectToCoordinator() {
  console.log(`[Coordinator] Connecting to ${SERVER_WS_URL}...`);
  const ws = new WebSocket(SERVER_WS_URL);
  serverWs = ws;

  ws.on('open', () => {
    if (serverWs !== ws) return;
    coordinatorConnected = true;
    console.log(`[Coordinator] Connected successfully!`);
    broadcastToUI({
      type: 'COORDINATOR_STATUS',
      payload: { connected: true, url: SERVER_WS_URL }
    });
    sendServerWS({
      type: 'HELLO',
      payload: {
        peerId: myPeerId,
        clientVersion: '1.0.0',
        username: myUsername,
        hardware: myHardware
      }
    });
  });

  ws.on('message', (raw) => {
    try {
      const msg: WSMessage = JSON.parse(raw.toString());
      handleServerMessage(msg);
    } catch (err) {
      console.error('Error handling coordinator msg:', err);
    }
  });

  ws.on('close', () => {
    if (serverWs !== ws) return;
    const wasConnected = coordinatorConnected;
    coordinatorConnected = false;
    if (wasConnected) {
      console.warn(`[Coordinator] Connection closed. Reconnecting in 3s...`);
    }
    broadcastToUI({
      type: 'COORDINATOR_STATUS',
      payload: { connected: false, url: SERVER_WS_URL }
    });
    scheduleReconnect();
  });

  ws.on('error', () => {
    // Handled in close
  });
}

function handleServerMessage(msg: WSMessage): void {
  switch (msg.type) {
    case 'ROOM_STATE': {
      isLocalStandaloneRoom = false;
      currentRoomState = msg.payload;
      currentRoomCode = msg.payload.roomCode;
      initSyncManager(msg.payload.roomCode);
      break;
    }

    case 'PEER_JOINED': {
      if (currentRoomState) {
        currentRoomState.peers[msg.payload.peerId] = msg.payload;
      }
      break;
    }

    case 'PEER_LEFT': {
      if (currentRoomState && currentRoomState.peers[msg.payload.peerId]) {
        currentRoomState.peers[msg.payload.peerId].isOnline = false;
      }
      break;
    }

    case 'ELECTION_RESULT': {
      const election: ElectionResult = msg.payload;
      currentElectionResult = election;
      if (currentRoomState) {
        currentRoomState.activeHostPeerId = election.electedHostPeerId;
      }
      const isMe = election.electedHostPeerId === myPeerId;
      console.log(`[Election] Active host elected: ${election.electedUsername} (IsMe: ${isMe})`);

      if (isMe) {
        proxy.updateConfig({
          isSelfHosting: true,
          targetHost: '127.0.0.1',
          hostName: election.electedUsername
        });
      } else {
        proxy.updateConfig({
          isSelfHosting: false,
          targetHost: election.connectionTarget.host,
          targetPort: election.connectionTarget.port,
          hostName: election.electedUsername
        });
      }
      break;
    }
  }

  // Forward relevant events to Web UI
  broadcastToUI(msg);
}

function createStandaloneRoom(worldName: string): void {
  const code = generateRoomCode();
  const profile: PeerProfile = {
    peerId: myPeerId,
    username: myUsername,
    roomCode: code,
    hardware: myHardware,
    isOnline: true,
    status: 'hosting',
    lastSeen: Date.now(),
    clientVersion: '1.0.0'
  };

  const room: RoomState = {
    roomCode: code,
    createdAt: Date.now(),
    worldName,
    worldVersion: 1,
    peers: { [myPeerId]: profile },
    activeHostPeerId: myPeerId,
    serverPort: 25565,
    locks: {}
  };

  const election: ElectionResult = {
    roomCode: code,
    timestamp: Date.now(),
    electedHostPeerId: myPeerId,
    electedUsername: myUsername,
    rankings: [{
      peerId: myPeerId,
      username: myUsername,
      powerScore: myHardware.powerScore,
      rank: 1
    }],
    connectionTarget: {
      type: 'lan_direct',
      host: '127.0.0.1',
      port: 25565
    }
  };

  isLocalStandaloneRoom = true;
  currentRoomCode = code;
  currentRoomState = room;
  currentElectionResult = election;
  initSyncManager(code);

  proxy.updateConfig({
    isSelfHosting: true,
    targetHost: '127.0.0.1',
    hostName: myUsername
  });

  broadcastToUI({ type: 'ROOM_STATE', payload: room });
  broadcastToUI({ type: 'ELECTION_RESULT', payload: election });
  broadcastToUI({
    type: 'NOTIFICATION',
    payload: {
      level: 'warn',
      title: 'Mode local autonome',
      message: `Salon ${code} créé en mode local (coordinateur ${SERVER_WS_URL} hors ligne).`
    }
  });
}

function leaveCurrentRoom(): void {
  if (syncManager) {
    syncManager.stopWatcher();
    syncManager = null;
  }
  if (coordinatorConnected && currentRoomCode && !isLocalStandaloneRoom) {
    sendServerWS({
      type: 'LEAVE_ROOM',
      payload: { roomCode: currentRoomCode }
    });
  }
  isLocalStandaloneRoom = false;
  currentRoomCode = null;
  currentRoomState = null;
  currentElectionResult = null;
  proxy.updateConfig({
    isSelfHosting: false,
    targetHost: null,
    hostName: 'En attente...'
  });
  broadcastToUI({ type: 'LEFT_ROOM', payload: {} });
}

function initSyncManager(roomCode: string): void {
  if (syncManager) {
    syncManager.stopWatcher();
  }
  syncManager = new ClientSyncManager(
    SERVER_URL,
    roomCode,
    myPeerId,
    myUsername,
    (state, message) => {
      broadcastToUI({
        type: 'SYNC_PROGRESS',
        payload: { state, message: message || '' }
      });
    }
  );
}

function startWebServer(): void {
  let webDir = path.join(__dirname, 'web');
  if (!fs.existsSync(webDir)) {
    webDir = path.join(__dirname, '../src/web');
  }
  const resolvedWebRoot = path.resolve(webDir);

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);

    if (reqUrl.pathname === '/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        status: 'online',
        service: 'MineMesh Client',
        webPort: WEB_PORT,
        coordinatorConnected,
        peerId: myPeerId
      }));
      return;
    }

    if (reqUrl.pathname === '/api/status' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        peerId: myPeerId,
        username: myUsername,
        hardware: myHardware,
        coordinatorConnected,
        serverUrl: SERVER_URL,
        isLocalStandaloneRoom,
        currentRoomCode,
        currentRoomState
      }));
      return;
    }

    const relPath = reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.replace(/^\/+/, '');
    const filePath = path.resolve(resolvedWebRoot, relPath);

    if (!filePath.startsWith(resolvedWebRoot)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'application/javascript; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.svg': 'image/svg+xml'
    };

    const contentType = mimeTypes[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Server Error: ${err.message}`);
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'no-cache' });
      res.end(content);
    });
  });

  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    uiClients.add(ws);

    // Send initial client status
    ws.send(JSON.stringify({
      type: 'LOCAL_INIT',
      payload: {
        peerId: myPeerId,
        hardware: myHardware,
        savedUsername: myUsername,
        coordinatorConnected,
        serverUrl: SERVER_URL
      }
    }));

    if (currentRoomState) {
      ws.send(JSON.stringify({
        type: 'ROOM_STATE',
        payload: currentRoomState
      }));
    }

    if (currentElectionResult) {
      ws.send(JSON.stringify({
        type: 'ELECTION_RESULT',
        payload: currentElectionResult
      }));
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'CREATE_ROOM') {
          myUsername = (msg.payload?.username || myUsername).trim() || 'Joueur';
          const worldName = (msg.payload?.worldName || 'Mon Monde MineMesh').trim() || 'Mon Monde MineMesh';
          if (coordinatorConnected && serverWs && serverWs.readyState === WebSocket.OPEN) {
            sendServerWS({
              type: 'CREATE_ROOM',
              payload: {
                worldName,
                username: myUsername,
                peerId: myPeerId,
                hardware: myHardware
              }
            });
          } else {
            createStandaloneRoom(worldName);
          }
        } else if (msg.type === 'JOIN_ROOM') {
          myUsername = (msg.payload?.username || myUsername).trim() || 'Joueur';
          const code = (msg.payload?.roomCode || '').trim().toUpperCase();
          if (!code || code.length !== 5) {
            ws.send(JSON.stringify({
              type: 'NOTIFICATION',
              payload: {
                level: 'error',
                title: 'Code Invalide',
                message: 'Veuillez entrer un code de salon à 5 caractères.'
              }
            }));
            return;
          }
          if (coordinatorConnected && serverWs && serverWs.readyState === WebSocket.OPEN) {
            sendServerWS({
              type: 'JOIN_ROOM',
              payload: {
                roomCode: code,
                username: myUsername,
                peerId: myPeerId,
                hardware: myHardware
              }
            });
          } else {
            ws.send(JSON.stringify({
              type: 'NOTIFICATION',
              payload: {
                level: 'error',
                title: 'Coordinateur hors ligne',
                message: `Impossible de rejoindre le salon ${code} : le coordinateur (${SERVER_WS_URL}) est hors ligne. Utilisez l'option 2/3 de Lancer_Projet.bat ou créez un salon local.`
              }
            }));
          }
        } else if (msg.type === 'LEAVE_ROOM') {
          leaveCurrentRoom();
        } else if (msg.type === 'TRIGGER_PLAY_SYNC') {
          if (!syncManager || !currentRoomCode) return;
          const worldPaths = ClientAnvilEngine.resolveWorldPaths(currentRoomCode);

          if (isLocalStandaloneRoom || !coordinatorConnected) {
            fs.mkdirSync(worldPaths.regionDir, { recursive: true });
            fs.mkdirSync(worldPaths.playerdataDir, { recursive: true });
            broadcastToUI({
              type: 'SYNC_PROGRESS',
              payload: {
                state: 'ready_to_play',
                message: `Monde local prêt (${worldPaths.targetWorldDir}) — mode autonome sans coordinateur.`
              }
            });
            syncManager.startSessionWatcher(worldPaths);
            return;
          }

          // 1. Pull changes
          const ok = await syncManager.preFlightPull(worldPaths);
          if (ok) {
            // 2. Start watcher for auto post-flight push on game close
            syncManager.startSessionWatcher(worldPaths);
          }
        }
      } catch (err) {
        console.error('Error handling UI msg:', err);
      }
    });

    ws.on('close', () => {
      uiClients.delete(ws);
    });
  });

  server.listen(WEB_PORT, '127.0.0.1', () => {
    const localUrl = `http://127.0.0.1:${WEB_PORT}`;
    console.log(`=====================================================`);
    console.log(`  MineMesh Web Dashboard: ${localUrl}`);
    console.log(`=====================================================`);

    // Automatically open in default browser on Windows unless disabled
    if (process.platform === 'win32' && !process.env.MINEMESH_NO_BROWSER) {
      exec(`start ${localUrl}`);
    }
  });
}

function sendServerWS(msg: any): boolean {
  if (serverWs && serverWs.readyState === WebSocket.OPEN) {
    serverWs.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

function broadcastToUI(msg: any): void {
  const data = JSON.stringify(msg);
  for (const client of uiClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(data);
    }
  }
}

main().catch(err => console.error('Fatal client error:', err));
