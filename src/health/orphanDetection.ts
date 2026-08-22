import type { CouplingInfo, IsolatedFile } from './types';

/**
 * Filename patterns Merk recognizes as conventional entry points across
 * the ecosystems it understands (task section 5's own list, plus the
 * lowercase/uppercase variants each ecosystem actually uses) — a file
 * matching one of these is never reported as isolated, regardless of its
 * degree, since having zero dependents is exactly what an entry point is
 * supposed to look like.
 */
const ENTRY_POINT_PATTERNS: readonly RegExp[] = [
  /^main\.[a-z0-9]+$/i,
  /^index\.[a-z0-9]+$/i,
  /^app\.[a-z0-9]+$/i,
  /^bootstrap\.[a-z0-9]+$/i,
  /^server\.[a-z0-9]+$/i,
  /^manage\.py$/i,
];

export function isLikelyEntryPoint(fileName: string): boolean {
  return ENTRY_POINT_PATTERNS.some((pattern) => pattern.test(fileName));
}

/**
 * Files with zero incoming AND zero outgoing dependency edges, excluding
 * recognized entry points (task section 5). Deliberately called
 * "potentially isolated" throughout the UI, never "unused" — a file with
 * no *parsed* dependency edges may still be referenced in ways Merk
 * doesn't track (dynamic imports, non-code references, build config),
 * so this is evidence, not a verdict.
 */
export function findIsolatedFiles(coupling: readonly CouplingInfo[]): IsolatedFile[] {
  return coupling
    .filter((c) => c.incomingDegree === 0 && c.outgoingDegree === 0)
    .filter((c) => !isLikelyEntryPoint(basename(c.path)))
    .map((c) => ({ nodeId: c.nodeId, path: c.path }));
}

function basename(filePath: string): string {
  return filePath.split('/').pop() ?? filePath;
}
