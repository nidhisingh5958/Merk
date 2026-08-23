import type {
  HotspotLevel,
  StructuralHealthScore,
  StructuralHealthScoreBreakdownItem,
} from './types';

/**
 * Shared score arithmetic for the health subsystem — same heuristic-not-
 * statistical framing as architecture/scoring.ts: these numbers are
 * transparent, locally-defined heuristics over measurable structural
 * signals, never a calibrated probability or an industry-standard metric
 * (task sections 4 and 9 both say so explicitly).
 */

export function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

const HOTSPOT_THRESHOLDS = { LOW_MAX: 40, MEDIUM_MAX: 70 } as const;

export function scoreToHotspotLevel(score: number): HotspotLevel {
  if (score < HOTSPOT_THRESHOLDS.LOW_MAX) return 'low';
  if (score < HOTSPOT_THRESHOLDS.MEDIUM_MAX) return 'medium';
  return 'high';
}

export interface StructuralHealthInputs {
  circularDependencyCount: number;
  highCouplingFileCount: number;
  architectureWarningCount: number;
  isolatedFileCount: number;
}

const DISCLAIMER =
  'This score is a heuristic based on project structure and dependency relationships. It does not measure code quality, correctness, or maintainability.';

/**
 * Structural Health (task section 9): starts at 100 and subtracts
 * documented, capped penalties for each measurable structural risk
 * signal — never an absolute judgment ("90 means good code"), and always
 * shown with `DISCLAIMER`. Weights, in order of how strong a structural
 * risk signal each one is considered to be:
 *
 * - Circular dependencies (-5 each, capped at -30): the strongest signal
 *   here — a cycle means two or more files can't be reasoned about or
 *   changed independently.
 * - Architecture warnings (-3 each, capped at -20): boundary violations
 *   and layer cycles both indicate structure drifting from the pattern
 *   Merk detected.
 * - High-coupling files (-2 each, capped at -20): concentration risk —
 *   many single points where a change ripples widely — but not
 *   inherently bad (task section 3), so weighted below cycles/warnings.
 * - Isolated files (-1 each, capped at -10): the weakest signal, since an
 *   isolated file is only "potentially" unused (task section 5), not
 *   confirmed dead code.
 */
export function computeStructuralHealth(inputs: StructuralHealthInputs): StructuralHealthScore {
  const breakdown: StructuralHealthScoreBreakdownItem[] = [
    { label: 'Base score', points: 100 },
    {
      label: `Circular dependencies (${inputs.circularDependencyCount} × -5, capped at -30)`,
      points: -Math.min(30, inputs.circularDependencyCount * 5),
    },
    {
      label: `Architecture warnings (${inputs.architectureWarningCount} × -3, capped at -20)`,
      points: -Math.min(20, inputs.architectureWarningCount * 3),
    },
    {
      label: `High-coupling files (${inputs.highCouplingFileCount} × -2, capped at -20)`,
      points: -Math.min(20, inputs.highCouplingFileCount * 2),
    },
    {
      label: `Isolated files (${inputs.isolatedFileCount} × -1, capped at -10)`,
      points: -Math.min(10, inputs.isolatedFileCount * 1),
    },
  ];

  const score = clampScore(breakdown.reduce((sum, item) => sum + item.points, 0));

  return { score, disclaimer: DISCLAIMER, breakdown };
}
