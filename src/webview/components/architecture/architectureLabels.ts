import type { ArchitecturePattern, FrameworkName } from '../../../architecture/types';

/** Display labels the UI needs that the pure architecture subsystem has no
 * reason to own itself (ArchitecturePatternDefinition.displayName covers
 * the 7 real candidates but not the 'mixed-unknown' fallback, which isn't
 * a scored candidate at all — see ArchitectureDetector.ts). Kept here,
 * webview-side, rather than adding a webview-flavored field to a subsystem
 * that's otherwise deliberately UI-agnostic. */
export const ARCHITECTURE_LABELS: Record<ArchitecturePattern, string> = {
  'clean-architecture': 'Clean Architecture',
  mvc: 'MVC',
  mvvm: 'MVVM',
  layered: 'Layered Architecture',
  'feature-first': 'Feature-First Architecture',
  hexagonal: 'Hexagonal / Ports & Adapters',
  'repository-service': 'Repository / Service Architecture',
  'mixed-unknown': 'Mixed / Unclear',
};

export const FRAMEWORK_LABELS: Record<FrameworkName, string> = {
  flutter: 'Flutter',
  react: 'React',
  nextjs: 'Next.js',
  node: 'Node.js',
  fastapi: 'FastAPI',
  django: 'Django',
  spring: 'Spring Boot',
  unknown: 'Unknown',
};
