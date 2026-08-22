import type { ArchitecturePattern, FrameworkName, LayerRole } from './types';

/**
 * The static definition of each supported architecture pattern: which
 * layer roles it requires/accepts, and — where a meaningful "inward"
 * direction exists — the expected dependency order used by
 * dependencyEvidence.ts to score direction evidence and flag boundary
 * violations (task sections 4 and 11). Patterns without a strict linear
 * order (MVC, feature-first, repository-service) omit `order`; direction
 * scoring simply contributes nothing for them rather than guessing at one.
 *
 * `baseScoreCap` is the ceiling *before* the shared bonuses in scoring.ts
 * (framework compatibility, etc.) are added — repository-service is
 * deliberately capped lower than the more specific patterns (task section
 * 2: "when the evidence does not support stronger architectural
 * classification"), so it only wins when nothing more specific matches as
 * well.
 */
export interface ArchitecturePatternDefinition {
  pattern: ArchitecturePattern;
  displayName: string;
  /** Every role in this list must have at least one directory match
   * (anywhere in the tree) for this pattern to be considered a candidate
   * at all. */
  requiredRoles: readonly LayerRole[];
  /** Present when found alongside `requiredRoles` adds evidence but isn't
   * required for the pattern to be a candidate. */
  optionalRoles: readonly LayerRole[];
  /** Expected inward/forward dependency direction, outermost first. Used
   * for both "dependency direction matches expected layering" evidence and
   * boundary-violation detection. */
  order?: readonly LayerRole[];
  baseScoreCap: number;
}

export const ARCHITECTURE_PATTERNS: readonly ArchitecturePatternDefinition[] = [
  {
    pattern: 'clean-architecture',
    displayName: 'Clean Architecture',
    requiredRoles: ['presentation', 'domain', 'data'],
    optionalRoles: ['core'],
    order: ['presentation', 'domain', 'data'],
    baseScoreCap: 100,
  },
  {
    pattern: 'mvc',
    displayName: 'MVC',
    requiredRoles: ['models', 'views', 'controllers'],
    optionalRoles: [],
    baseScoreCap: 100,
  },
  {
    pattern: 'mvvm',
    displayName: 'MVVM',
    requiredRoles: ['views', 'viewmodels', 'models'],
    optionalRoles: ['presentation'],
    order: ['views', 'viewmodels', 'models'],
    baseScoreCap: 100,
  },
  {
    pattern: 'layered',
    displayName: 'Layered Architecture',
    requiredRoles: ['controllers', 'services', 'repositories'],
    optionalRoles: ['models'],
    order: ['controllers', 'services', 'repositories', 'models'],
    baseScoreCap: 100,
  },
  {
    pattern: 'hexagonal',
    displayName: 'Hexagonal / Ports & Adapters',
    requiredRoles: ['ports', 'adapters'],
    optionalRoles: ['domain', 'core', 'application'],
    order: ['adapters', 'ports', 'domain'],
    baseScoreCap: 100,
  },
  {
    pattern: 'feature-first',
    displayName: 'Feature-First Architecture',
    requiredRoles: ['features'],
    optionalRoles: ['presentation', 'domain', 'data', 'models', 'views', 'viewmodels'],
    baseScoreCap: 100,
  },
  {
    pattern: 'repository-service',
    displayName: 'Repository / Service Architecture',
    requiredRoles: ['repositories', 'services'],
    optionalRoles: ['controllers', 'models'],
    order: ['controllers', 'services', 'repositories'],
    baseScoreCap: 70,
  },
];

/**
 * Frameworks *commonly* associated with each pattern — used only as a
 * small evidence bonus on top of structural evidence that must already be
 * present (task section 3: "Framework detection is evidence... a Flutter
 * project does NOT automatically mean MVVM"). A framework absent from a
 * pattern's list here can still win that pattern's classification on
 * structural evidence alone; this table only ever adds points, never
 * requires or excludes a match.
 */
export const FRAMEWORK_COMPATIBILITY: Record<ArchitecturePattern, readonly FrameworkName[]> = {
  'clean-architecture': ['flutter', 'react', 'nextjs'],
  mvc: ['django', 'spring', 'node'],
  mvvm: ['flutter', 'react'],
  layered: ['spring', 'node', 'django', 'fastapi'],
  hexagonal: ['node', 'spring', 'fastapi'],
  'feature-first': ['flutter', 'react', 'nextjs'],
  'repository-service': ['spring', 'node', 'django', 'fastapi'],
  'mixed-unknown': [],
};
