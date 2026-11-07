import * as os from 'node:os';
import * as crypto from 'node:crypto';
import { HardwareMetrics, calculatePowerScore } from '@minemesh/shared';

/**
 * MineMesh Hardware Benchmark & Profiler
 * Safely measures local RAM and CPU compute power to elect the most capable host.
 */
export class HardwareBenchmark {
  public static async runBenchmark(): Promise<HardwareMetrics> {
    const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
    const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
    const cpus = os.cpus();
    const cpuCores = cpus.length;
    const cpuModel = cpus[0]?.model || 'Standard CPU';

    // Run quick 150ms mathematical hash throughput benchmark
    const benchScore = this.measureComputeScore(150);

    const metrics: HardwareMetrics = {
      totalRamMb,
      freeRamMb,
      cpuCores,
      cpuModel,
      benchScore,
      powerScore: 0
    };

    metrics.powerScore = calculatePowerScore(metrics);
    return metrics;
  }

  private static measureComputeScore(durationMs: number): number {
    const start = Date.now();
    let iterations = 0;
    const buffer = Buffer.alloc(1024, 42);

    while (Date.now() - start < durationMs) {
      crypto.createHash('sha256').update(buffer).digest();
      iterations++;
    }

    return iterations;
  }
}
