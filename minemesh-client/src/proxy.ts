import * as net from 'node:net';

export interface ProxyConfig {
  listenPort: number; // usually 25565
  roomCode: string;
  hostName: string;
  targetHost: string | null;
  targetPort: number;
  isSelfHosting: boolean;
}

/**
 * MineMesh Local Virtual Proxy
 * Provides universal compatibility with any Minecraft Java Edition version.
 * Intercepts 127.0.0.1:25565 and routes seamlessly to the elected peer.
 */
export class MinecraftLocalProxy {
  private server: net.Server | null = null;
  private config: ProxyConfig;

  constructor(config: Partial<ProxyConfig> = {}) {
    this.config = {
      listenPort: config.listenPort || 25565,
      roomCode: config.roomCode || 'NONE',
      hostName: config.hostName || 'En attente...',
      targetHost: config.targetHost || null,
      targetPort: config.targetPort || 25565,
      isSelfHosting: config.isSelfHosting || false
    };
  }

  public updateConfig(newConfig: Partial<ProxyConfig>): void {
    this.config = { ...this.config, ...newConfig };
  }

  public start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((clientSocket) => this.handleClient(clientSocket));

      this.server.listen(this.config.listenPort, '127.0.0.1', () => {
        console.log(`[Proxy] Minecraft Virtual Proxy listening on 127.0.0.1:${this.config.listenPort}`);
        resolve(this.config.listenPort);
      });

      this.server.on('error', (err: any) => {
        if (err.code === 'EADDRINUSE') {
          console.warn(`[Proxy] Port ${this.config.listenPort} in use, trying next available port...`);
          this.config.listenPort = 25566;
          this.server?.listen(this.config.listenPort, '127.0.0.1', () => {
            resolve(this.config.listenPort);
          });
        } else {
          reject(err);
        }
      });
    });
  }

  private handleClient(clientSocket: net.Socket): void {
    if (!this.config.targetHost) {
      // If no host elected yet, respond with simple status or close
      clientSocket.end();
      return;
    }

    // Connect to actual target (Elected host or Relay)
    const targetSocket = net.connect({
      host: this.config.targetHost,
      port: this.config.targetPort
    }, () => {
      // Bi-directional transparent stream
      clientSocket.pipe(targetSocket);
      targetSocket.pipe(clientSocket);
    });

    targetSocket.on('error', (err) => {
      console.warn('[Proxy] Error connecting to target host:', err.message);
      clientSocket.destroy();
    });

    clientSocket.on('error', (err) => {
      targetSocket.destroy();
    });
  }

  public stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
  }
}
