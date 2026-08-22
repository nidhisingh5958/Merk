/**
 * Validates a webview-supplied (rootId, relativePath) pair before it's
 * ever turned into a real filesystem URI and opened — the security
 * boundary for "Open File" / "Reveal in Explorer" (task section 17: never
 * allow an arbitrary filesystem path from the webview to be opened
 * without validation).
 *
 * Pure and free of `vscode` deliberately, so path-traversal rejection can
 * be verified directly with plain strings instead of a real workspace —
 * same reasoning as every other vscode-adjacent boundary in this codebase
 * (scanner/resolver.ts, dependencies/resolver.ts).
 *
 * The critical property this enforces that `vscode.Uri.joinPath` alone
 * does NOT: joining a root URI with a relative path containing enough
 * "../" segments happily produces a URI *outside* the root — joinPath
 * normalizes, it doesn't sandbox. This resolves the path itself first,
 * rejecting anything that would climb above the root, before any URI
 * ever gets constructed.
 */

export interface WorkspaceRootLookup {
  id: string;
  /** Root URI as a string, e.g. "file:///Users/name/project". */
  uri: string;
}

export type WorkspacePathRejectionReason = 'unknown-root' | 'invalid-path' | 'path-traversal';

export type WorkspacePathResolution =
  { ok: true; uri: string } | { ok: false; reason: WorkspacePathRejectionReason };

export function resolveWorkspacePath(
  rootId: string,
  relativePath: string,
  knownRoots: readonly WorkspaceRootLookup[],
): WorkspacePathResolution {
  const root = knownRoots.find((r) => r.id === rootId);
  if (!root) {
    return { ok: false, reason: 'unknown-root' };
  }

  // A legitimate root-relative path from our own tree never starts with
  // "/" (absolute), contains "\\" (Windows-style separator smuggled in),
  // or a NUL byte (a classic string-truncation trick against native path
  // APIs) — reject all three outright rather than trying to normalize them.
  if (relativePath.startsWith('/') || relativePath.includes('\\') || relativePath.includes('\0')) {
    return { ok: false, reason: 'invalid-path' };
  }

  // Resolve the path onto a stack: a real segment pushes, ".." pops. If
  // ".." is ever asked to pop an empty stack, the path is trying to climb
  // above the workspace root — reject. This is the actual sandboxing
  // check; everything above it is just rejecting obviously-malformed input.
  const resolved: string[] = [];
  for (const segment of relativePath.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (resolved.length === 0) {
        return { ok: false, reason: 'path-traversal' };
      }
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }

  return { ok: true, uri: resolved.length > 0 ? `${root.uri}/${resolved.join('/')}` : root.uri };
}

/**
 * Splits a scanner-stable node id (`${rootId}:${relativePath}`) back into
 * its two parts, given the *currently known* workspace roots — used by
 * webview:openFile/revealInExplorer, which only have a node id to work
 * from (see messages.ts for why they don't carry rootId separately).
 *
 * This is deliberately NOT "split on the first colon": a root id is
 * itself a URI (e.g. "file:///Users/name/project") and already contains
 * colons, so the first colon in the full id is never reliably the
 * rootId/path boundary. Instead, each *known* root is tried as an exact
 * candidate prefix (`${root.id}:`) — safe because two different root ids
 * can't both be an exact prefix-plus-colon match of the same id unless
 * one workspace folder's URI were literally a prefix of another's ending
 * exactly at a colon, which doesn't happen for real filesystem paths.
 * An id that doesn't match any known root (stale, forged, or the
 * workspace changed since the id was handed out) returns undefined.
 */
export function splitNodeId(
  nodeId: string,
  knownRoots: readonly WorkspaceRootLookup[],
): { rootId: string; relativePath: string } | undefined {
  for (const root of knownRoots) {
    const prefix = `${root.id}:`;
    if (nodeId.startsWith(prefix)) {
      return { rootId: root.id, relativePath: nodeId.slice(prefix.length) };
    }
  }
  return undefined;
}
