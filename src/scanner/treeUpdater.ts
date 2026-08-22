import { compareNodes } from './WorkspaceScanner';
import type { ProjectNode, ProjectRoot } from './types';

/**
 * Pure, immutable updates to an already-scanned ProjectRoot[] tree — the
 * counterpart to WorkspaceScanner for the "a file changed, don't rescan
 * everything" path (Part 6). Every function here returns a *new*
 * ProjectRoot[] rather than mutating the input, which is what makes it
 * safe to hand the old tree to a React render on one tick and the updated
 * one on the next without either view ever seeing a half-mutated tree.
 *
 * Only the root whose `rootId` matches gets a new object anywhere along
 * the path to the change; every other root in the array — and every
 * sibling subtree not on that path — keeps its exact original object
 * reference. That's what guarantees a change in one workspace root can
 * never observably affect another (see the multi-root tests).
 *
 * IDs stay derived from `${rootId}:${relativePath}` throughout, exactly
 * matching WorkspaceScanner's own scheme — deliberately not changed here,
 * since introducing a second id scheme (e.g. content hashes or persistent
 * UUIDs) to make renamed files keep one identity across a rename would be
 * a real architectural change, not an incremental one. The practical
 * consequence, documented rather than hidden: a renamed/moved node's id
 * necessarily changes (it encodes the path), so a caller that cared about
 * a specific node across a rename (e.g. "was it selected?") needs to
 * decide what to do about that itself — see GraphViewPanel's rename
 * handling and the webview's selection-clearing behavior.
 */

export interface FileMetadataPatch {
  size?: number;
  extension?: string;
}

function splitPath(relativePath: string): string[] {
  return relativePath.split('/').filter((segment) => segment.length > 0);
}

function updateRoot(
  roots: readonly ProjectRoot[],
  rootId: string,
  updateFn: (root: ProjectRoot) => ProjectNode,
): ProjectRoot[] {
  return roots.map((root) => (root.id === rootId ? (updateFn(root) as ProjectRoot) : root));
}

/** Finds the node at `segments` (relative to `node`), or undefined if any
 * segment along the way doesn't exist. */
function findAt(node: ProjectNode, segments: readonly string[]): ProjectNode | undefined {
  if (segments.length === 0) {
    return node;
  }
  const [head, ...rest] = segments;
  const child = (node.children ?? []).find((c) => c.name === head);
  return child ? findAt(child, rest) : undefined;
}

/**
 * Inserts `leaf` (built by `leafFactory`) at `segments` (relative to
 * `node`, whose own accumulated path is `prefix`), synthesizing any
 * missing intermediate directory nodes along the way. Synthesizing
 * intermediates matters in practice: creating `src/newFolder/file.ts` in
 * one editor action doesn't reliably fire a separate, ordered "directory
 * created" event before the file's — this makes insertion correct either
 * way, idempotently (an already-existing intermediate directory is reused,
 * never duplicated).
 */
function insertAt(
  node: ProjectNode,
  segments: readonly string[],
  prefix: string,
  rootId: string,
  leafFactory: (fullPath: string, name: string) => ProjectNode,
): ProjectNode {
  const [head, ...rest] = segments;
  const children = node.children ?? [];
  const childPath = prefix ? `${prefix}/${head}` : head;

  if (rest.length === 0) {
    const withoutExisting = children.filter((c) => c.name !== head);
    const leaf = leafFactory(childPath, head);
    return { ...node, children: [...withoutExisting, leaf].sort(compareNodes) };
  }

  const existingIndex = children.findIndex((c) => c.name === head && c.type === 'directory');
  const dirNode: ProjectNode =
    existingIndex >= 0
      ? children[existingIndex]
      : {
          id: `${rootId}:${childPath}`,
          name: head,
          path: childPath,
          type: 'directory',
          children: [],
        };

  const updatedDir = insertAt(dirNode, rest, childPath, rootId, leafFactory);

  const newChildren =
    existingIndex >= 0
      ? children.map((c, i) => (i === existingIndex ? updatedDir : c))
      : [...children, updatedDir].sort(compareNodes);

  return { ...node, children: newChildren };
}

/** Removes the node at `segments` (relative to `node`). A missing segment
 * is a silent no-op rather than an error — the watcher can legitimately
 * report a delete for something already removed (e.g. as part of a
 * directory that was removed first in the same batch). */
function removeAt(node: ProjectNode, segments: readonly string[]): ProjectNode {
  const [head, ...rest] = segments;
  const children = node.children ?? [];
  const index = children.findIndex((c) => c.name === head);
  if (index === -1) {
    return node;
  }
  if (rest.length === 0) {
    return { ...node, children: children.filter((c) => c.name !== head) };
  }
  const updatedChild = removeAt(children[index], rest);
  return { ...node, children: children.map((c, i) => (i === index ? updatedChild : c)) };
}

/** Applies `patch` to the leaf at `segments`. Silent no-op if missing, same
 * reasoning as removeAt. */
function patchAt(
  node: ProjectNode,
  segments: readonly string[],
  patch: (target: ProjectNode) => ProjectNode,
): ProjectNode {
  const [head, ...rest] = segments;
  const children = node.children ?? [];
  const index = children.findIndex((c) => c.name === head);
  if (index === -1) {
    return node;
  }
  if (rest.length === 0) {
    return { ...node, children: children.map((c, i) => (i === index ? patch(c) : c)) };
  }
  const updatedChild = patchAt(children[index], rest, patch);
  return { ...node, children: children.map((c, i) => (i === index ? updatedChild : c)) };
}

/** Rebuilds `node` (and every descendant) with ids/paths/names re-derived
 * for living at `newPath` instead of wherever it was before — used by
 * renameNode to move a whole subtree. */
function rePath(node: ProjectNode, newPath: string, rootId: string): ProjectNode {
  const name = newPath.split('/').pop() ?? newPath;
  return {
    ...node,
    id: `${rootId}:${newPath}`,
    name,
    path: newPath,
    children: node.children?.map((child) => rePath(child, `${newPath}/${child.name}`, rootId)),
  };
}

export function addFile(
  roots: readonly ProjectRoot[],
  rootId: string,
  relativePath: string,
  metadata: FileMetadataPatch = {},
): ProjectRoot[] {
  return updateRoot(roots, rootId, (root) =>
    insertAt(root, splitPath(relativePath), '', rootId, (fullPath, name) => ({
      id: `${rootId}:${fullPath}`,
      name,
      path: fullPath,
      type: 'file',
      extension: metadata.extension,
      size: metadata.size,
    })),
  );
}

export function addDirectory(
  roots: readonly ProjectRoot[],
  rootId: string,
  relativePath: string,
): ProjectRoot[] {
  return updateRoot(roots, rootId, (root) =>
    insertAt(root, splitPath(relativePath), '', rootId, (fullPath, name) => ({
      id: `${rootId}:${fullPath}`,
      name,
      path: fullPath,
      type: 'directory',
      children: [],
    })),
  );
}

/** Removes a file or directory (and, for a directory, its whole subtree)
 * at `relativePath`. Works for either node type — the caller doesn't need
 * to know which, since removal is the same tree-surgery either way. */
export function removeNode(
  roots: readonly ProjectRoot[],
  rootId: string,
  relativePath: string,
): ProjectRoot[] {
  return updateRoot(roots, rootId, (root) => removeAt(root, splitPath(relativePath)));
}

export function updateFileMetadata(
  roots: readonly ProjectRoot[],
  rootId: string,
  relativePath: string,
  metadata: FileMetadataPatch,
): ProjectRoot[] {
  return updateRoot(roots, rootId, (root) =>
    patchAt(root, splitPath(relativePath), (target) => ({ ...target, ...metadata })),
  );
}

/** Read-only lookup: the node at `relativePath` within `rootId`, or
 * undefined if no such root or path exists. Callers use this to decide
 * *how* to apply an update — e.g. GraphViewPanel checks whether a watcher
 * "created/changed" event's path already names a known file vs. directory
 * before deciding whether to add, upsert metadata, or leave it alone. */
export function findNode(
  roots: readonly ProjectRoot[],
  rootId: string,
  relativePath: string,
): ProjectNode | undefined {
  const root = roots.find((r) => r.id === rootId);
  return root ? findAt(root, splitPath(relativePath)) : undefined;
}

/** Moves/renames the node at `fromRelativePath` to `toRelativePath`,
 * preserving its content (children, size, etc.) — only ids/paths/names
 * along the moved subtree are recomputed (see the file header for why ids
 * can't stay literally identical across a rename in this scheme). A
 * missing source is a silent no-op; the caller (GraphViewPanel) is
 * expected to have already confirmed the rename is unambiguous before
 * calling this — see watcher/interpretBatch.ts. */
export function renameNode(
  roots: readonly ProjectRoot[],
  rootId: string,
  fromRelativePath: string,
  toRelativePath: string,
): ProjectRoot[] {
  return updateRoot(roots, rootId, (root) => {
    const found = findAt(root, splitPath(fromRelativePath));
    if (!found) {
      return root;
    }
    const rePathed = rePath(found, toRelativePath, rootId);
    const withoutOld = removeAt(root, splitPath(fromRelativePath));
    return insertAt(withoutOld, splitPath(toRelativePath), '', rootId, () => rePathed);
  });
}
