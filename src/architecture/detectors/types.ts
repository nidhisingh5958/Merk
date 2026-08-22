import type { ProjectNode, ProjectRoot } from '../../scanner/types';
import type { FrameworkDetectionResult } from '../types';

/**
 * Shared input every framework detector operates on. `flatNodes` is
 * computed once per root by ArchitectureAnalyzer.ts and handed to every
 * detector, rather than each one re-walking the tree.
 *
 * `manifestContent` looks up the *already-read* text of a small, bounded
 * set of manifest files (package.json, pubspec.yaml, requirements.txt,
 * pyproject.toml, pom.xml, build.gradle[.kts]) by root-relative path —
 * ArchitectureAnalyzer.ts decides which of these exist (from the tree,
 * no I/O) and reads only those before calling any detector, so this
 * function never triggers filesystem access itself and a detector can
 * check for a dependency name (e.g. "react" in package.json) without
 * being the one to fetch it.
 */
export interface FrameworkDetectionContext {
  root: ProjectRoot;
  flatNodes: readonly ProjectNode[];
  manifestContent: (relativePath: string) => string | undefined;
}

export type FrameworkDetector = (
  context: FrameworkDetectionContext,
) => FrameworkDetectionResult | undefined;

/** Case-insensitive "does this file exist at the workspace root" check —
 * every detector's cheapest, first-pass signal. */
export function hasRootFile(context: FrameworkDetectionContext, name: string): boolean {
  return context.root.children?.some((n) => n.type === 'file' && n.name === name) ?? false;
}

export function hasNamedDirectory(context: FrameworkDetectionContext, name: string): boolean {
  return context.flatNodes.some((n) => n.type === 'directory' && n.name === name);
}

export function hasFileWithExtension(
  context: FrameworkDetectionContext,
  extension: string,
): boolean {
  return context.flatNodes.some((n) => n.type === 'file' && n.extension === extension);
}

/** Loose "is this package name mentioned as a dependency" check against a
 * package.json's raw text — deliberately not a full JSON-schema parse of
 * dependencies/devDependencies, since all this needs to know is whether
 * the string appears as a quoted key, which is enough to distinguish
 * "react is a dependency" from "the word react appears somewhere." */
export function manifestMentionsPackage(content: string, packageName: string): boolean {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`"${escaped}"\\s*:`, 'i').test(content);
}
