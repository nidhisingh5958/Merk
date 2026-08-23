import type { ArchitectureAnalysis } from '../architecture/types';
import type { ArchitectureHealth } from './types';

/**
 * Reshapes Part 8's architecture analysis into health-relevant numbers
 * (task section 7). Does no analysis of its own — every input here was
 * already computed by ArchitectureDetector.ts; this just counts and
 * divides.
 *
 * Returns undefined when there's nothing meaningful to report: no
 * analysis was supplied, or the winning classification is
 * 'mixed-unknown' (there's no "expected direction" to be consistent
 * with when Merk couldn't identify an architecture at all).
 */
export function computeArchitectureHealth(
  analysis: ArchitectureAnalysis | undefined,
): ArchitectureHealth | undefined {
  if (!analysis || analysis.architecture === 'mixed-unknown') {
    return undefined;
  }

  const boundaryViolationCount = analysis.warnings.filter(
    (w) => w.type === 'boundary-violation',
  ).length;
  const layerCycleCount = analysis.warnings.filter((w) => w.type === 'layer-cycle').length;

  return {
    boundaryViolationCount,
    layerCycleCount,
    directionScore: computeDirectionScore(analysis),
    warnings: analysis.warnings,
  };
}

/**
 * Architecture Direction Score = matching-direction cross-layer edges /
 * (matching + violating cross-layer edges) × 100, rounded (task section
 * 7: "prefer a transparent score... document how it is calculated").
 * Undefined — never fabricated as 0 or 100 — when there's nothing to
 * measure: the winning pattern has no defined direction (e.g. MVC), or
 * no dependency graph was available when architecture was analyzed.
 */
function computeDirectionScore(analysis: ArchitectureAnalysis): number | undefined {
  const consistency = analysis.directionConsistency;
  if (!consistency) {
    return undefined;
  }
  const total = consistency.matchingEdges + consistency.violatingEdges;
  if (total === 0) {
    return undefined;
  }
  return Math.round((consistency.matchingEdges / total) * 100);
}
