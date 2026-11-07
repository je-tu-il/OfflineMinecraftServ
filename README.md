# ⛏️ MineMesh

> **Moteur de synchronisation P2P & Relais distribué pour Minecraft Java Edition**  
> Jouez à 2, 3 ou 5+ joueurs sur des PC modestes, synchronisez vos mondes sans conflit, et élisez automatiquement le PC le plus puissant comme serveur de jeu.

---

## 🌟 Points Clés & Fonctionnalités

1. **🔗 Appairage en 3 secondes (Code à 5 caractères)** :
   * Pas d'adresses IP à configurer, pas de redirection de port sur la box.
   * L'un des joueurs crée un salon et obtient un code court (ex: `K7M9P`). Les autres entrent ce code pour se connecter.
   * Compatible **2 à 5+ comptes** simultanés.

2. **⚡ Élection Dynamique du Serveur Hôte (Smart Hosting)** :
   * Dès que plusieurs joueurs sont en ligne en même temps, un benchmark rapide évalue le matériel de chaque machine (RAM disponible, vitesse CPU, nombre de cœurs).
   * **Le PC le plus puissant est automatiquement désigné Hôte du serveur.**
   * Les autres joueurs sont redirigés de manière transparente via le proxy virtuel local (`127.0.0.1:25565`).

3. **🍓 Rôle du Raspberry Pi (Coordinateur Léger)** :
   * **Le Raspberry Pi ne fait pas tourner Minecraft ni ses 300 mods.** Il consomme moins de 40 Mo de RAM.
   * Il sert de garant de la vérité : registre des verrous de territoires, carrefour des événements en ligne ("Le Joueur A a posé un bloc"), présence en temps réel et relais TCP si le NAT est strict.

4. **🧩 Moteur Différentiel Anvil (`.mca`)** :
   * Dans Minecraft, un fichier de région regroupe 1024 chunks. Un outil de synchro classique (Syncthing / Git) écrase tout le fichier binaire.
   * MineMesh lit les en-têtes de 8 Ko et extrait **uniquement les chunks modifiés** lors de votre session.
   * Deux joueurs construisant dans la même région mais sur des chunks différents voient leurs modifications fusionnées sans aucun conflit.

5. **🛡️ Registre Anti-Duplication d'Items** :
   * Empreinte cryptographique sur les transactions de conteneurs.
   * Si deux joueurs retirent le même item d'un coffre commun pendant deux sessions hors-ligne désynchronisées, la collision est détectée et l'item est placé en quarantaine pour empêcher la duplication.

6. **☕ Compatibilité Universelle Minecraft Java** :
   * Fonctionne avec **toutes les versions** (Vanilla 1.7 à 1.21+, Forge, Fabric, NeoForge, Quilt, modpacks lourds comme All The Mods, DawnCraft).

---

## 🏗️ Architecture Globale

```mermaid
flowchart TD
    subgraph Clients [Machines des Joueurs]
        ClientA[PC Joueur A\nScore: 84/100 👑]
        ClientB[PC Joueur B\nScore: 32/100]
        ClientC[PC Joueur C\nScore: 50/100]
    end

    subgraph PiServer [Raspberry Pi / VPS Léger]
        Broker[Coordinateur MineMesh\n- Registre des Salons (5 Caractères)\n- Verrous de Chunks\n- Registre Anti-Duplication\n- Relais P2P/TCP]
    end

    ClientA <-->|WebSocket & Deltas Chunks| Broker
    ClientB <-->|WebSocket & Deltas Chunks| Broker
    ClientC <-->|WebSocket & Deltas Chunks| Broker

    ClientA ===|Hôte Élu: Session LAN Ouverte| ClientB
    ClientA ===|Proxy Virtuel 127.0.0.1:25565| ClientC
```

---

## 🚀 Démarrage Rapide

### Sur Windows (Joueurs)

1. Double-cliquez simplement sur **`minemesh.cmd`** à la racine du projet.
2. L'interface s'ouvre automatiquement dans votre navigateur sur `http://127.0.0.1:35565`.
3. Entrez votre pseudo, créez un salon ou entrez le code à 5 caractères de votre ami.
4. Cliquez sur **JOUER & SYNCHRONISER** :
   * L'application télécharge et fusionne automatiquement les derniers chunks.
   * Lancez Minecraft Java et rejoignez `127.0.0.1:25565` (ou ouvrez le monde solo synchronisé `MineMesh_<Code>`).
   * À la fermeture de Minecraft, l'application détecte la fin de session et envoie automatiquement vos nouvelles constructions !

---

### Sur le Raspberry Pi (Coordinateur Léger)

1. Clonez le dossier sur votre Raspberry Pi.
2. Exécutez le script d'installation :
   ```bash
   chmod +x server_raspberry.sh
   ./server_raspberry.sh
   ```
3. Ou lancez via Docker :
   ```bash
   docker build -t minemesh-server .
   docker run -d -p 3000:3000 -p 25566:25566 --name minemesh minemesh-server
   ```

---

## 🧪 Tests Automatisés

Le projet comprend une suite complète de tests unitaires couvrant la fusion des chunks Anvil, l'élection d'hôte, l'anti-duplication et la génération des codes :

```bash
npm test
```

Résultats :
- ✅ **Anti-Duplication Item Ledger & Conflict Detection** : Détection et mise en quarantaine des duplications asynchrones.
- ✅ **Dynamic Hardware Host Election** : Calcul des PowerScores et désignation de la meilleure machine parmi 5 profils hétérogènes.
- ✅ **Universal Anvil (.mca) Differential Parser & Merger** : Alignement strict sur secteurs 4096 octets sans corruption de blocs.
- ✅ **5-Character Room Code Generator** : Validation de l'entropie et exclusion des caractères ambigus.

---

## 📁 Structure du Projet

```
OfflineMinecraftServ/
├── minemesh.cmd                 # Lanceur Windows 1-clic
├── server_raspberry.sh          # Déploiement automatique Raspberry Pi
├── Dockerfile                   # Image conteneurisée pour le coordinateur
│
├── shared/                      # Types & Protocoles communs
│   └── src/
│       ├── types.ts             # Définitions WebSocket, synchronisation, élection
│       ├── utils.ts             # Générateur de code à 5 caractères & PowerScore
│       └── anvil/               # Moteur Anvil .mca (Parser & Merger universel)
│
├── minemesh-server/             # Démon Coordinateur (Raspberry Pi)
│   └── src/
│       ├── index.ts             # Serveur HTTP/REST & WebSocket
│       ├── rooms.ts             # Gestionnaire des salons 5-caractères (2 à 5+ joueurs)
│       ├── election.ts          # Algorithme d'élection de l'hôte
│       ├── tunnel-relay.ts      # Relais de paquets TCP zéro-config
│       └── ledger/
│           ├── anti-dup.ts      # Détection et quarantaine des items dupliqués
│           └── locks.ts         # Verrous de territoires & journal des blocs
│
├── minemesh-client/             # Compagnon Utilisateur Desktop
│   └── src/
│       ├── index.ts             # Processus principal & serveur Web UI
│       ├── hardware.ts          # Benchmark RAM & CPU en temps réel
│       ├── proxy.ts             # Proxy virtuel local (127.0.0.1:25565)
│       ├── sync-manager.ts      # Workflow pré-vol (pull) et post-vol (push)
│       ├── anvil-engine.ts      # Détection différentielle dans .minecraft/saves
│       └── web/                 # Interface Utilisateur Réactive (Dark Theme)
│           ├── index.html       # Tableau de bord complet
│           ├── style.css        # Design moderne glassmorphism
│           └── app.js           # Gestion WebSocket & retours sonores Web Audio
│
└── tests/                       # Suite de validation automatisée
```
