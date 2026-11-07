/**
 * MineMesh Client Web Dashboard Logic
 */

// Synthesize pleasant UI audio feedback using Web Audio API (zero external assets)
class SoundFX {
  static playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime); // C5
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.15); // E5
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch (e) {}
  }

  static playSuccess() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(440, ctx.currentTime); // A4
      osc.frequency.setValueAtTime(554.37, ctx.currentTime + 0.1); // C#5
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.2); // E5
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.45);
    } catch (e) {}
  }
}

// State
let ws = null;
let currentRoom = null;
let myPeerId = null;
let myHardware = null;
let myUsername = 'Joueur';

// DOM Elements
const connectSection = document.getElementById('connectSection');
const dashboardSection = document.getElementById('dashboardSection');
const usernameInput = document.getElementById('usernameInput');
const roomCodeInput = document.getElementById('roomCodeInput');
const btnJoinRoom = document.getElementById('btnJoinRoom');
const btnCreateRoom = document.getElementById('btnCreateRoom');
const displayRoomCode = document.getElementById('displayRoomCode');
const displayWorldVersion = document.getElementById('displayWorldVersion');
const btnCopyCode = document.getElementById('btnCopyCode');
const btnLeaveRoom = document.getElementById('btnLeaveRoom');
const electionBanner = document.getElementById('electionBanner');
const electedHostTitle = document.getElementById('electedHostTitle');
const electedHostDesc = document.getElementById('electedHostDesc');
const peersList = document.getElementById('peersList');
const playerCount = document.getElementById('playerCount');
const btnPlaySync = document.getElementById('btnPlaySync');
const syncSpinner = document.getElementById('syncSpinner');
const syncStatusMsg = document.getElementById('syncStatusMsg');
const btnPlaySubtext = document.getElementById('btnPlaySubtext');
const notifFeed = document.getElementById('notifFeed');
const connectionStatusBadge = document.getElementById('connectionStatusBadge');
const connectionStatusText = document.getElementById('connectionStatusText');
const myPowerScore = document.getElementById('myPowerScore');

// Auto-uppercase room code
roomCodeInput.addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^2-9A-Z]/g, '');
});

// Connect to Local Client Backend API & WebSocket
function initConnection() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;

  updateConnectionStatus('connecting');

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    updateConnectionStatus('online');
    addNotification('Connecté au démon local MineMesh.', 'info');
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      handleMessage(msg);
    } catch (err) {
      console.error('Failed to parse WS msg:', err);
    }
  };

  ws.onclose = () => {
    updateConnectionStatus('offline');
    setTimeout(initConnection, 2000); // Auto reconnect
  };
}

function updateConnectionStatus(status) {
  if (status === 'online') {
    connectionStatusBadge.className = 'badge badge-online';
    connectionStatusText.textContent = 'En Ligne';
  } else if (status === 'connecting') {
    connectionStatusBadge.className = 'badge badge-offline';
    connectionStatusText.textContent = 'Connexion...';
  } else {
    connectionStatusBadge.className = 'badge badge-offline';
    connectionStatusText.textContent = 'Hors Ligne';
  }
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'LOCAL_INIT':
      myPeerId = msg.payload.peerId;
      myHardware = msg.payload.hardware;
      myPowerScore.textContent = `${myHardware.powerScore}/100`;
      if (msg.payload.savedUsername) {
        myUsername = msg.payload.savedUsername;
        usernameInput.value = myUsername;
      }
      break;

    case 'ROOM_STATE':
      currentRoom = msg.payload;
      renderDashboard();
      break;

    case 'PEER_JOINED':
      SoundFX.playChime();
      addNotification(`${msg.payload.username} a rejoint le salon !`, 'success');
      if (currentRoom) {
        currentRoom.peers[msg.payload.peerId] = msg.payload;
        renderPeers();
      }
      break;

    case 'PEER_LEFT':
      if (currentRoom && currentRoom.peers[msg.payload.peerId]) {
        currentRoom.peers[msg.payload.peerId].isOnline = false;
        renderPeers();
      }
      break;

    case 'ELECTION_RESULT':
      handleElectionResult(msg.payload);
      break;

    case 'SYNC_PROGRESS':
      syncStatusMsg.textContent = msg.payload.message;
      if (msg.payload.state === 'pulling' || msg.payload.state === 'pushing') {
        syncSpinner.classList.remove('hidden');
      } else {
        syncSpinner.classList.add('hidden');
      }
      if (msg.payload.state === 'ready_to_play') {
        SoundFX.playSuccess();
        btnPlaySubtext.textContent = 'Monde prêt ! Vous pouvez lancer Minecraft.';
      }
      break;

    case 'NOTIFICATION':
      addNotification(msg.payload.message, msg.payload.level);
      break;
  }
}

function renderDashboard() {
  if (!currentRoom) return;

  connectSection.classList.add('hidden');
  dashboardSection.classList.remove('hidden');

  displayRoomCode.textContent = currentRoom.roomCode;
  displayWorldVersion.textContent = `v${currentRoom.worldVersion}`;

  renderPeers();
}

function renderPeers() {
  if (!currentRoom) return;

  peersList.innerHTML = '';
  const peers = Object.values(currentRoom.peers);
  playerCount.textContent = peers.filter(p => p.isOnline).length;

  peers.forEach(peer => {
    const isHost = currentRoom.activeHostPeerId === peer.peerId;
    const isMe = peer.peerId === myPeerId;

    const card = document.createElement('div');
    card.className = `peer-card ${isHost ? 'is-host' : ''}`;

    const ramGb = Math.round(peer.hardware.freeRamMb / 1024 * 10) / 10;
    const cpuCores = peer.hardware.cpuCores;

    card.innerHTML = `
      <div class="peer-header">
        <span class="peer-name">${escapeHtml(peer.username)} ${isMe ? '(Vous)' : ''}</span>
        <span class="peer-rank-badge ${isHost ? 'rank-host' : 'rank-client'}">
          ${isHost ? '👑 Hôte' : 'Client'}
        </span>
      </div>
      <div class="peer-specs">
        <span>⚡ Score Puissance : <strong>${peer.hardware.powerScore}</strong>/100</span>
        <span>💾 RAM Libre : ${ramGb} Go</span>
        <span>🧠 Processeur : ${cpuCores} Cœurs</span>
        <span>📶 Statut : <strong style="color: ${peer.isOnline ? '#10b981' : '#94a3b8'}">${peer.isOnline ? 'En ligne' : 'Absent'}</strong></span>
      </div>
    `;
    peersList.appendChild(card);
  });
}

function handleElectionResult(result) {
  const isMe = result.electedHostPeerId === myPeerId;
  electedHostTitle.textContent = isMe 
    ? '🎉 Votre PC a été élu Serveur Hôte !' 
    : `👑 Serveur Hôte : ${escapeHtml(result.electedUsername)}`;

  electedHostDesc.textContent = isMe
    ? 'Votre machine possède les meilleures performances. Vos amis se connecteront directement sur vous.'
    : `Connectez-vous à 127.0.0.1:25565 dans Minecraft. Le proxy redirige automatiquement vers ${escapeHtml(result.electedUsername)}.`;

  if (currentRoom) {
    currentRoom.activeHostPeerId = result.electedHostPeerId;
    renderPeers();
  }
}

function addNotification(text, level = 'info') {
  const item = document.createElement('div');
  item.className = `notif-item notif-${level}`;
  item.textContent = `[${new Date().toLocaleTimeString()}] ${text}`;
  notifFeed.prepend(item);
}

// Event Listeners
btnJoinRoom.addEventListener('click', () => {
  const code = roomCodeInput.value.trim().toUpperCase();
  const username = usernameInput.value.trim() || 'Joueur';

  if (code.length !== 5) {
    alert('Veuillez entrer un code de salon valide à 5 caractères.');
    return;
  }

  myUsername = username;
  ws.send(JSON.stringify({
    type: 'JOIN_ROOM',
    payload: { roomCode: code, username }
  }));
});

btnCreateRoom.addEventListener('click', () => {
  const username = usernameInput.value.trim() || 'Joueur';
  myUsername = username;
  ws.send(JSON.stringify({
    type: 'CREATE_ROOM',
    payload: { worldName: 'Mon Monde MineMesh', username }
  }));
});

btnPlaySync.addEventListener('click', () => {
  if (!currentRoom) return;
  syncSpinner.classList.remove('hidden');
  syncStatusMsg.textContent = 'Synchronisation en cours...';
  
  ws.send(JSON.stringify({
    type: 'TRIGGER_PLAY_SYNC',
    payload: { roomCode: currentRoom.roomCode }
  }));
});

btnCopyCode.addEventListener('click', () => {
  if (currentRoom) {
    navigator.clipboard.writeText(currentRoom.roomCode);
    addNotification(`Code ${currentRoom.roomCode} copié dans le presse-papier !`, 'success');
  }
});

btnLeaveRoom.addEventListener('click', () => {
  if (confirm('Voulez-vous vraiment quitter ce salon ?')) {
    location.reload();
  }
});

function escapeHtml(str) {
  return str.replace(/[&<>'"]/g, 
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}

// Start
initConnection();
