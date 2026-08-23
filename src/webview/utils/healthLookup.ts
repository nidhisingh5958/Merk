import type { HealthAnalysisState } from '../hooks/useHealthAnalysis';

export interface NodeHealthInfo {
  incomingDegree: number;
  outgoingDegree: number;
  couplingLevel: 'low' | 'medium' | 'high';
  hotspotLevel?: 'low' | 'medium' | 'high';
  inCycle: boolean;
}

/**
 * Looks up one file's health info across whichever root's HealthAnalysis
 * contains it — the per-file basis for NodeDetails' enhancement (task
 * section 12). Pure lookup, no computation: everything here was already
 * produced by HealthAnalyzer on the host. Returns undefined while health
 * analysis is still loading/unavailable, or for a node health analysis
 * has no coupling entry for (e.g. a directory, or a non-source file).
 */
export function findNodeHealthInfo(
  healthState: HealthAnalysisState,
  nodeId: string,
): NodeHealthInfo | undefined {
  if (healthState.status !== 'ready') {
    return undefined;
  }
  for (const analysis of healthState.analyses) {
    const coupling = analysis.coupling.find((c) => c.nodeId === nodeId);
    if (!coupling) {
      continue;
    }
    const hotspot = analysis.hotspots.find((h) => h.nodeId === nodeId);
    const inCycle = analysis.cycles.cycles.some((c) => c.nodeIds.includes(nodeId));
    return {
      incomingDegree: coupling.incomingDegree,
      outgoingDegree: coupling.outgoingDegree,
      couplingLevel: coupling.level,
      hotspotLevel: hotspot?.level,
      inCycle,
    };
  }
  return undefined;
}
