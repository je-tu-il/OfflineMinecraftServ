#!/bin/bash
# Script d'installation et de démarrage automatique pour Raspberry Pi (Raspbian / Debian / Ubuntu)
set -e

echo "========================================================="
echo "   MineMesh Raspberry Pi Coordinator Setup & Start"
echo "========================================================="

# 1. Vérifier si Node.js est installé
if ! command -v node &> /dev/null; then
    echo "[!] Node.js non détecté. Installation de Node.js LTS..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
    sudo apt-get install -y nodejs
fi

echo "[+] Node.js version : $(node -v)"

# 2. Installation des dépendances et compilation
echo "[+] Installation des dépendances..."
npm install

echo "[+] Compilation des binaires TypeScript..."
npm run build --workspaces

# 3. Démarrage du serveur central léger
export PORT=3000
export RELAY_PORT=25566
echo "[+] Démarrage du coordinateur sur le port 3000..."
npm run server
