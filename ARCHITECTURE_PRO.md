# Architecture Professionnelle — MineMesh (OfflineMinecraftServ)

## 1. Topologie Réseau P2P Hybride
- **Nœud Leader Élu** : Exécute le moteur serveur Minecraft.
- **Registre de Verrous (anti-dup.ts)** : Empêche la duplication d'inventaire lors des transitions de chunks.
- **Relais WebSockets Résilient** : Maintient la connectivité des joueurs même en cas de bascule de leader.
