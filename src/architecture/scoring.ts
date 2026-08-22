import type { ConfidenceLevel } from './types';

/**
 * Confidence thresholds and score arithmetic shared by ArchitectureDetector.ts.
 *
 * This is a heuristic scoring system, not a statistically calibrated
 * probability model: the point values in ArchitectureDetector.ts were
 * chosen to match the *relative* weight the task's own example gives each
 * kind of evidence (folder structure > dependency direction > repository
 * separation > framework compatibility), not fit to any labeled dataset.
 * "82/100" means "82 points of heuristic evidence accumulated," not
 * "82% likely correct" — surfaced in the UI as-is, deliberately never
 * described as a statistical confidence interval.
 */

export const CONFIDENCE_THRESHOLDS = {
  /** score < LOW_MAX -> 'low' */
  LOW_MAX: 40,
  /** LOW_MAX <= score < MEDIUM_MAX -> 'medium'; score >= MEDIUM_MAX -> 'high' */
  MEDIUM_MAX: 70,
} as const;

/** Below this score, a candidate isn't reported as a real architecture
 * classification at all — see ArchitectureDetector.ts's fallback to
 * 'mixed-unknown' (task section 16: "do not force a classification"). */
export const MINIMUM_CLASSIFIABLE_SCORE = 30;

export function scoreToConfidence(score: number): ConfidenceLevel {
  if (score < CONFIDENCE_THRESHOLDS.LOW_MAX) {
    return 'low';
  }
  if (score < CONFIDENCE_THRESHOLDS.MEDIUM_MAX) {
    return 'medium';
  }
  return 'high';
}

export function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}
