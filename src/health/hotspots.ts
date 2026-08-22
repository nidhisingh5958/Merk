import { meanAndStdDev } from './coupling';
import { clampScore, scoreToHotspotLevel } from './scoring';
import type { CouplingInfo, Hotspot, HotspotReason } from './types';

/** Only the strongest N hotspots are surfaced — a project with hundreds
 * of files shouldn't hand the UI (or Ask Merk's context, task section 16)
 * an unbounded list; the full per-file coupling/cycle data other health
 * views need is still `HealthAnalysis.coupling` in full. */
const MAX_HOTSPOTS = 20;

/**
 * Points awarded per signal (task section 4) — a transparent, locally-
 * defined heuristic, not an industry-standard metric. Chosen so the
 * maximum possible score is exactly 100 when every signal fires:
 * 30 (incoming outlier) + 15 (outgoing outlier) + 25 (cycle) +
 * 30 (boundary violation) = 100.
 *
 * "Outlier" means more than one standard deviation above the mean for
 * that specific degree (incoming or outgoing) across this project's own
 * source files — the same relative-to-this-project approach coupling.ts
 * uses, for the same reason (task section 3/4: never an absolute
 * cross-project threshold).
 */
const POINTS = {
  highIncoming: 30,
  highOutgoing: 15,
  cycleParticipation: 25,
  boundaryViolation: 30,
} as const;

export function computeHotspots(
  coupling: readonly CouplingInfo[],
  cycleNodeIds: ReadonlySet<string>,
  boundaryViolationNodeIds: ReadonlySet<string>,
): Hotspot[] {
  const incomingStats = meanAndStdDev(coupling.map((c) => c.incomingDegree));
  const outgoingStats = meanAndStdDev(coupling.map((c) => c.outgoingDegree));

  const hotspots: Hotspot[] = coupling
    .map((c) => {
      const reasons: HotspotReason[] = [];
      let score = 0;

      if (isOutlier(c.incomingDegree, incomingStats)) {
        score += POINTS.highIncoming;
        reasons.push('high-incoming-dependencies');
      }
      if (isOutlier(c.outgoingDegree, outgoingStats)) {
        score += POINTS.highOutgoing;
        reasons.push('high-outgoing-dependencies');
      }
      const cycleParticipation = cycleNodeIds.has(c.nodeId);
      if (cycleParticipation) {
        score += POINTS.cycleParticipation;
        reasons.push('cycle-participation');
      }
      if (boundaryViolationNodeIds.has(c.nodeId)) {
        score += POINTS.boundaryViolation;
        reasons.push('architecture-boundary-violation');
      }

      const clamped = clampScore(score);
      const hotspot: Hotspot = {
        nodeId: c.nodeId,
        path: c.path,
        score: clamped,
        level: scoreToHotspotLevel(clamped),
        reasons,
        incomingDegree: c.incomingDegree,
        outgoingDegree: c.outgoingDegree,
        cycleParticipation,
      };
      return hotspot;
    })
    .filter((h) => h.score > 0);

  hotspots.sort((a, b) => b.score - a.score);
  return hotspots.slice(0, MAX_HOTSPOTS);
}

function isOutlier(value: number, stats: { mean: number; stdDev: number }): boolean {
  return stats.stdDev > 0 && value > stats.mean + stats.stdDev;
}
