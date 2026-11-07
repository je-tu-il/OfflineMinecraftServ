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
  ElectionResult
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

let serverWs: WebSocket | null = null;
let syncManager: ClientSyncManager | null = null;
const proxy = new MinecraftLocalProxy({ listenPort: 25565 });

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

function connectToCoordinator() {
  console.log(`[Coordinator] Connecting to ${SERVER_WS_URL}...`);
  serverWs = new WebSocket(SERVER_WS_URL);

  serverWs.on('open', () => {
    console.log(`[Coordinator] Connected successfully!`);
    sendServerWS({
      type: 'HELLO',
      payload: {
        clientVersion: '1.0.0',
        username: myUsername,
        hardware: myHardware
      }
    });
  });

  serverWs.on('message', (raw) => {
    try {
      const msg: WSMessage = JSON.parse(raw.toString());
      handleServerMessage(msg);
    } catch (err) {
      console.error('Error handling coordinator msg:', err);
    }
  });

  serverWs.on('close', () => {
    console.warn(`[Coordinator] Connection closed. Reconnecting in 3s...`);
    setTimeout(connectToCoordinator, 3000);
  });

  serverWs.on('error', () => {
    // Handled in close
  });
}

function handleServerMessage(msg: WSMessage): void {
  // Forward relevant events to Web UI
  broadcastToUI(msg);

  switch (msg.type) {
    case 'ROOM_STATE': {
      currentRoomState = msg.payload;
      currentRoomCode = msg.payload.roomCode;
      initSyncManager(msg.payload.roomCode);
      break;
    }

    case 'ELECTION_RESULT': {
      const election: ElectionResult = msg.payload;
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
}

function initSyncManager(roomCode: string): void {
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

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    let filePath = path.join(webDir, url.pathname === '/' ? 'index.html' : url.pathname);

    if (!fs.existsSync(filePath)) {
      filePath = path.join(webDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css',
      '.js': 'application/javascript',
      '.json': 'application/json',
      '.png': 'image/png'
    };

    const contentType = mimeTypes[ext] || 'text/plain';

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(500);
        res.end(`Server Error: ${err.message}`);
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType });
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
        savedUsername: myUsername
      }
    }));

    if (currentRoomState) {
      ws.send(JSON.stringify({
        type: 'ROOM_STATE',
        payload: currentRoomState
      }));
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'CREATE_ROOM') {
          myUsername = msg.payload.username || myUsername;
          sendServerWS({
            type: 'CREATE_ROOM',
            payload: { worldName: msg.payload.worldName }
          });
        } else if (msg.type === 'JOIN_ROOM') {
          myUsername = msg.payload.username || myUsername;
          sendServerWS({
            type: 'JOIN_ROOM',
            payload: { roomCode: msg.payload.roomCode }
          });
        } else if (msg.type === 'TRIGGER_PLAY_SYNC') {
          if (!syncManager || !currentRoomCode) return;
          const worldPaths = ClientAnvilEngine.resolveWorldPaths(currentRoomCode);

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

    // Automatically open in default browser on Windows
    if (process.platform === 'win32') {
      exec(`start ${localUrl}`);
    }
  });
}

function sendServerWS(msg: any): void {
  if (serverWs && serverWs.readyState === WebSocket.OPEN) {
    serverWs.send(JSON.stringify(msg));
  }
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
