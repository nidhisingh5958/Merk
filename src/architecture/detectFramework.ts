import { detectDjango } from './detectors/djangoDetector';
import { detectFastapi } from './detectors/fastapiDetector';
import { detectFlutter } from './detectors/flutterDetector';
import { detectGeneric } from './detectors/genericDetector';
import { detectNode } from './detectors/nodeDetector';
import { detectReact } from './detectors/reactDetector';
import { detectSpring } from './detectors/springDetector';
import type { FrameworkDetectionContext } from './detectors/types';
import type { FrameworkDetectionResult } from './types';

/**
 * Runs each framework detector in a fixed priority order and returns the
 * first match — never combines detectors, since a workspace root has one
 * dominant ecosystem for this purpose (a polyglot monorepo root is a known
 * limitation, not solved here; see ArchitectureAnalyzer.ts).
 *
 * Order matters: Flutter/Django/FastAPI/Spring signals (pubspec.yaml,
 * manage.py, a Python/Java manifest mentioning the framework) are close to
 * unambiguous and run first; React/Next.js and the plain-Node fallback
 * both key off package.json, so React must be checked before the weaker,
 * more general Node match; genericDetector.ts always matches last, as the
 * explicit "nothing recognized" case rather than leaving `framework`
 * undefined.
 */
const DETECTORS = [
  detectFlutter,
  detectDjango,
  detectFastapi,
  detectSpring,
  detectReact,
  detectNode,
  detectGeneric,
];

export function detectFramework(context: FrameworkDetectionContext): FrameworkDetectionResult {
  for (const detector of DETECTORS) {
    const result = detector(context);
    if (result) {
      return result;
    }
  }
  // Unreachable — detectGeneric always matches — but keeps the return type
  // non-nullable without an assertion.
  return { framework: 'unknown', evidence: [] };
}
