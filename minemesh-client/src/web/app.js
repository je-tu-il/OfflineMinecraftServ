/**
 * MineMesh Client Web Dashboard Logic
 */

class SoundFX {
  static playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.15);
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
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      osc.frequency.setValueAtTime(554.37, ctx.currentTime + 0.1);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.2);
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
let daemonConnected = false;
let coordinatorConnected = false;
let currentRoom = null;
let myPeerId = null;
let myHardware = null;
let myUsername = 'Joueur';

// DOM Elements
const toastContainer = document.getElementById('toastContainer');
const connectAlert = document.getElementById('connectAlert');
const connectSection = document.getElementById('connectSection');
const dashboardSection = document.getElementById('dashboardSection');
const usernameInput = document.getElementById('usernameInput');
const worldNameInput = document.getElementById('worldNameInput');
const roomCodeInput = document.getElementById('roomCodeInput');
const btnJoinRoom = document.getElementById('btnJoinRoom');
const btnCreateRoom = document.getElementById('btnCreateRoom');
const displayWorldName = document.getElementById('displayWorldName');
const displayRoomCode = document.getElementById('displayRoomCode');
const displayWorldVersion = document.getElementById('displayWorldVersion');
const btnCopyCode = document.getElementById('btnCopyCode');
const btnLeaveRoom = document.getElementById('btnLeaveRoom');
const electedHostTitle = document.getElementById('electedHostTitle');
const electedHostDesc = document.getElementById('electedHostDesc');
const peersList = document.getElementById('peersList');
const playerCount = document.getElementById('playerCount');
const btnPlaySync = document.getElementById('btnPlaySync');
const syncStatusBox = document.getElementById('syncStatusBox');
const syncSpinner = document.getElementById('syncSpinner');
const syncStatusMsg = document.getElementById('syncStatusMsg');
const btnPlaySubtext = document.getElementById('btnPlaySubtext');
const notifFeed = document.getElementById('notifFeed');
const connectionStatusBadge = document.getElementById('connectionStatusBadge');
const connectionStatusText = document.getElementById('connectionStatusText');
const myPowerScore = document.getElementById('myPowerScore');

roomCodeInput.addEventListener('input', (e) => {
  e.target.value = e.target.value.toUpperCase().replace(/[^2-9A-Z]/g, '');
  hideConnectAlert();
});

roomCodeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    btnJoinRoom.click();
  }
});

function showConnectAlert(message, level = 'error') {
  connectAlert.textContent = message;
  connectAlert.className = `inline-alert${level === 'warn' ? ' alert-warn' : ''}`;
}

function hideConnectAlert() {
  connectAlert.className = 'inline-alert hidden';
  connectAlert.textContent = '';
}

function showToast(message, level = 'info') {
  if (!toastContainer) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${level}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4500);
}

function initConnection() {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${window.location.host}/ws`;

  daemonConnected = false;
  updateConnectionBadge();

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    daemonConnected = true;
    updateConnectionBadge();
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
    daemonConnected = false;
    coordinatorConnected = false;
    updateConnectionBadge();
    setTimeout(initConnection, 2000);
  };
}

function updateConnectionBadge() {
  if (!daemonConnected) {
    connectionStatusBadge.className = 'badge badge-offline';
    connectionStatusText.textContent = 'Démon Hors Ligne';
  } else if (coordinatorConnected) {
    connectionStatusBadge.className = 'badge badge-online';
    connectionStatusText.textContent = 'En Ligne (Coordinateur)';
  } else {
    connectionStatusBadge.className = 'badge badge-warn';
    connectionStatusText.textContent = 'Mode Local (Sans Coordinateur)';
  }
}

function sendWS(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    showConnectAlert('Démon local non connecté. Attendez la reconnexion automatique.', 'error');
    showToast('Démon local déconnecté.', 'error');
    return false;
  }
  ws.send(JSON.stringify(msg));
  return true;
}

function handleMessage(msg) {
  switch (msg.type) {
    case 'LOCAL_INIT':
      myPeerId = msg.payload.peerId;
      myHardware = msg.payload.hardware;
      coordinatorConnected = Boolean(msg.payload.coordinatorConnected);
      updateConnectionBadge();
      if (myHardware && typeof myHardware.powerScore !== 'undefined') {
        myPowerScore.textContent = `${myHardware.powerScore}/100`;
      }
      if (msg.payload.savedUsername) {
        myUsername = msg.payload.savedUsername;
        usernameInput.value = myUsername;
      }
      break;

    case 'COORDINATOR_STATUS':
      coordinatorConnected = Boolean(msg.payload && msg.payload.connected);
      updateConnectionBadge();
      break;

    case 'ROOM_STATE':
      hideConnectAlert();
      currentRoom = msg.payload;
      renderDashboard();
      break;

    case 'LEFT_ROOM':
      currentRoom = null;
      dashboardSection.classList.add('hidden');
      connectSection.classList.remove('hidden');
      syncSpinner.classList.add('hidden');
      syncStatusBox.className = 'sync-status-indicator';
      syncStatusMsg.textContent = 'Prêt à synchroniser';
      btnPlaySync.disabled = false;
      btnPlaySubtext.textContent = 'Télécharge les modifications et prépare le monde';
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
        syncStatusBox.className = 'sync-status-indicator';
        btnPlaySync.disabled = true;
      } else {
        syncSpinner.classList.add('hidden');
        btnPlaySync.disabled = false;
      }

      if (msg.payload.state === 'ready_to_play') {
        syncStatusBox.className = 'sync-status-indicator sync-ready';
        SoundFX.playSuccess();
        btnPlaySubtext.textContent = 'Monde prêt ! Vous pouvez lancer Minecraft.';
        showToast('Monde prêt pour Minecraft !', 'success');
      } else if (msg.payload.state === 'error') {
        syncStatusBox.className = 'sync-status-indicator sync-error';
        showToast(msg.payload.message || 'Échec de synchronisation.', 'error');
      } else if (msg.payload.state === 'idle') {
        syncStatusBox.className = 'sync-status-indicator sync-ready';
      }
      break;

    case 'NOTIFICATION': {
      const level = msg.payload.level || 'info';
      addNotification(msg.payload.message, level);
      if (level === 'error' || level === 'warn') {
        if (!currentRoom) {
          showConnectAlert(msg.payload.message, level);
        }
        showToast(msg.payload.message, level);
      } else if (level === 'success') {
        showToast(msg.payload.message, level);
      }
      break;
    }
  }
}

function renderDashboard() {
  if (!currentRoom) return;

  connectSection.classList.add('hidden');
  dashboardSection.classList.remove('hidden');

  displayWorldName.textContent = currentRoom.worldName || 'Salon Actif';
  displayRoomCode.textContent = currentRoom.roomCode;
  displayWorldVersion.textContent = `v${currentRoom.worldVersion}`;

  renderPeers();
}

function renderPeers() {
  if (!currentRoom) return;

  peersList.innerHTML = '';
  const peers = Object.values(currentRoom.peers || {});
  playerCount.textContent = peers.filter(p => p.isOnline).length;

  peers.forEach(peer => {
    const isHost = currentRoom.activeHostPeerId === peer.peerId;
    const isMe = peer.peerId === myPeerId;

    const card = document.createElement('div');
    card.className = `peer-card ${isHost ? 'is-host' : ''}`;

    const ramGb = Math.round((peer.hardware?.freeRamMb || 0) / 1024 * 10) / 10;
    const cpuCores = peer.hardware?.cpuCores || '-';
    const powerScore = peer.hardware?.powerScore ?? '--';

    card.innerHTML = `
      <div class="peer-header">
        <span class="peer-name">${escapeHtml(peer.username)} ${isMe ? '(Vous)' : ''}</span>
        <span class="peer-rank-badge ${isHost ? 'rank-host' : 'rank-client'}">
          ${isHost ? '👑 Hôte' : 'Client'}
        </span>
      </div>
      <div class="peer-specs">
        <span>⚡ Score Puissance : <strong>${powerScore}</strong>/100</span>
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
    : `👑 Serveur Hôte : ${result.electedUsername}`;

  electedHostDesc.textContent = isMe
    ? 'Votre machine possède les meilleures performances. Vos amis se connecteront sur votre monde.'
    : `Connectez-vous à 127.0.0.1:25565 dans Minecraft. Le proxy redirige automatiquement vers ${result.electedUsername}.`;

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
    showConnectAlert('Veuillez entrer un code de salon valide à 5 caractères.', 'error');
    roomCodeInput.focus();
    return;
  }

  hideConnectAlert();
  myUsername = username;
  sendWS({
    type: 'JOIN_ROOM',
    payload: { roomCode: code, username }
  });
});

btnCreateRoom.addEventListener('click', () => {
  const username = usernameInput.value.trim() || 'Joueur';
  const worldName = (worldNameInput?.value || '').trim() || 'Mon Monde MineMesh';
  hideConnectAlert();
  myUsername = username;
  sendWS({
    type: 'CREATE_ROOM',
    payload: { worldName, username }
  });
});

btnPlaySync.addEventListener('click', () => {
  if (!currentRoom) return;
  syncSpinner.classList.remove('hidden');
  syncStatusBox.className = 'sync-status-indicator';
  syncStatusMsg.textContent = 'Synchronisation en cours...';
  btnPlaySync.disabled = true;

  if (!sendWS({
    type: 'TRIGGER_PLAY_SYNC',
    payload: { roomCode: currentRoom.roomCode }
  })) {
    syncSpinner.classList.add('hidden');
    btnPlaySync.disabled = false;
  }
});

btnCopyCode.addEventListener('click', async () => {
  if (!currentRoom) return;
  const code = currentRoom.roomCode;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(code);
    } else {
      throw new Error('Clipboard API unavailable');
    }
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = code;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
  }
  btnCopyCode.textContent = '✓';
  setTimeout(() => { btnCopyCode.textContent = '📋'; }, 1500);
  addNotification(`Code ${code} copié dans le presse-papier !`, 'success');
  showToast(`Code ${code} copié !`, 'success');
});

btnLeaveRoom.addEventListener('click', () => {
  if (confirm('Voulez-vous vraiment quitter ce salon ?')) {
    sendWS({ type: 'LEAVE_ROOM', payload: { roomCode: currentRoom?.roomCode } });
  }
});

function escapeHtml(str) {
  return String(str).replace(/[&<>'"]/g,
    tag => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[tag] || tag));
}

// Start
initConnection();
