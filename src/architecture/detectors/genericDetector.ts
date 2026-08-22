import type { FrameworkDetector } from './types';

/** Always matches, with no evidence — the last-resort fallback in
 * detectFramework.ts's priority order when nothing more specific fired.
 * Reports 'unknown' rather than guessing, matching task section 16's
 * "don't force a classification" principle applied to frameworks too. */
export const detectGeneric: FrameworkDetector = () => {
  return { framework: 'unknown', evidence: [] };
};
