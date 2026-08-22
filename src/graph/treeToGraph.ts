import type { ProjectNode, ProjectRoot } from '../scanner/types';
import type { GraphData, GraphEdgeData, GraphNodeData, TreeToGraphOptions } from './types';

const EMPTY_SET: ReadonlySet<string> = new Set();

/**
 * Flattens one or more ProjectNode trees (as produced by WorkspaceScanner)
 * into the flat node/edge lists a graph renderer consumes.
 *
 * Pure and synchronous: no filesystem access, no `vscode`, no React. The
 * source ProjectNode tree is only ever read, never mutated or deep-cloned —
 * this walks it once and copies out the handful of primitive fields each
 * graph node needs.
 *
 * A collapsed directory (see TreeToGraphOptions.collapsedIds) is still
 * included as a node — only its descendants are left out of the output.
 * Recomputing this is cheap (a single tree walk), so toggling collapse
 * state re-derives the whole graph rather than trying to patch it in
 * place; that keeps this function's behavior simple and correct for
 * whatever collapse state is passed in, at whatever tree size.
 */
export function treeToGraph(
  roots: readonly ProjectRoot[],
  options: TreeToGraphOptions = {},
): GraphData {
  const collapsedIds = options.collapsedIds ?? EMPTY_SET;
  const nodes: GraphNodeData[] = [];
  const edges: GraphEdgeData[] = [];

  function visit(node: ProjectNode, parentId: string | null, depth: number): void {
    const isDirectory = node.type === 'directory';
    const hasChildren = isDirectory && (node.children?.length ?? 0) > 0;
    const isCollapsed = isDirectory && collapsedIds.has(node.id);

    nodes.push({
      id: node.id,
      label: node.name,
      type: node.type,
      path: node.path,
      parentId,
      depth,
      metadata: {
        childCount: isDirectory ? (node.children?.length ?? 0) : undefined,
        size: node.type === 'file' ? node.size : undefined,
        extension: node.type === 'file' ? node.extension : undefined,
        hasChildren: isDirectory ? hasChildren : undefined,
        isCollapsed: isDirectory ? isCollapsed : undefined,
      },
    });

    if (parentId !== null) {
      edges.push({ id: `${parentId}->${node.id}`, source: parentId, target: node.id });
    }

    if (isDirectory && !isCollapsed) {
      for (const child of node.children ?? []) {
        visit(child, node.id, depth + 1);
      }
    }
  }

  for (const root of roots) {
    visit(root, null, 0);
  }

  return { nodes, edges };
}
