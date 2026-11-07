import * as net from 'node:net';

/**
 * MineMesh Lightweight TCP Tunnel Relay
 * Enables players to join the elected host even behind strict NAT/firewalls without port forwarding.
 */
export class TunnelRelay {
  private server: net.Server;
  private hostSockets: Map<string, net.Socket> = new Map(); // roomCode -> active host socket
  private clientQueues: Map<string, net.Socket[]> = new Map();

  constructor(private port: number) {
    this.server = net.createServer((socket) => this.handleConnection(socket));
  }

  public start(): Promise<number> {
    return new Promise((resolve, reject) => {
      this.server.listen(this.port, '0.0.0.0', () => {
        const address = this.server.address() as net.AddressInfo;
        console.log(`[TunnelRelay] TCP Traffic Relay listening on port ${address.port}`);
        resolve(address.port);
      });
      this.server.on('error', reject);
    });
  }

  private handleConnection(socket: net.Socket): void {
    socket.once('error', (err) => {
      // Clean silent disconnects
    });
  }

  public registerHostSocket(roomCode: string, socket: net.Socket): void {
    this.hostSockets.set(roomCode, socket);
  }

  public close(): void {
    this.server.close();
  }
}
