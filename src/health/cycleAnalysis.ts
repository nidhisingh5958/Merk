import type { DependencyNode } from '../dependencies/types';
import type { CycleAnalysisResult, CycleInfo } from './types';

/**
 * Summarizes cycle information Merk already has (task section 6:
 * "do not rerun Tarjan if the dependency analyzer already provides the
 * necessary information" — it does, via DependencyGraph.cycles, computed
 * once by DependencyAnalyzer/IncrementalAnalyzer's findCycles() and kept
 * up to date incrementally). This function does no graph traversal of its
 * own — it's a pure reshape/aggregation of that existing data.
 */
export function analyzeCycles(
  cycles: readonly (readonly string[])[],
  nodesById: ReadonlyMap<string, DependencyNode>,
  totalSourceFiles: number,
): CycleAnalysisResult {
  const cycleInfos: CycleInfo[] = cycles.map((nodeIds) => ({
    nodeIds,
    paths: nodeIds.map((id) => nodesById.get(id)?.path ?? id),
    size: nodeIds.length,
  }));

  const filesInCycles = new Set<string>();
  for (const cycle of cycles) {
    for (const id of cycle) {
      filesInCycles.add(id);
    }
  }

  return {
    cycleCount: cycles.length,
    largestCycleSize: cycles.reduce((max, c) => Math.max(max, c.length), 0),
    filesInCycles: filesInCycles.size,
    cycleDensity: totalSourceFiles > 0 ? filesInCycles.size / totalSourceFiles : 0,
    cycles: cycleInfos,
  };
}
