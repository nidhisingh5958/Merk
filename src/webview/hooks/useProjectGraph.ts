import { useMemo } from 'react';
import type { Edge, Node } from '@xyflow/react';
import type { ProjectRoot } from '../../scanner/types';
import {
  computeRadialTreeLayout,
  computeTreeLayout,
  treeToGraph,
  type GraphNodeData,
} from '../../graph';

export type ProjectGraphLayoutMode = 'tree' | 'radial';

export interface UseProjectGraphResult {
  nodes: Node<GraphNodeData>[];
  edges: Edge[];
  error: string | null;
}

/**
 * Bridges the pure graph transform layer (src/graph/) to React Flow's
 * node/edge shape. Memoized on [roots, collapsedIds] — `roots` only changes
 * identity when a new host:projectTree message arrives, and `collapsedIds`
 * only changes on an explicit expand/collapse action, so this recomputes
 * only when the visible tree actually could have changed, never on every
 * render (e.g. selecting a node or typing in search do not touch this).
 *
 * `layoutMode` picks between the two interchangeable layout algorithms in
 * src/graph/layout.ts — 'tree' (top-down, the default) or 'radial' (root
 * at the center, rings by depth). The radial layout pairs with the
 * 'floating' edge type (see FloatingEdge.tsx) rather than 'smoothstep',
 * since a fixed top/bottom handle pair would route every edge as if the
 * tree were still vertical.
 *
 * treeToGraph/computeTreeLayout/computeRadialTreeLayout are pure and
 * already unit tested in isolation (see src/graph/*.test.ts); the
 * try/catch here exists only to turn an unexpected failure into the UI's
 * "Unable to analyze this workspace" state instead of a blank crashed
 * webview. This runs in the browser sandbox, not the extension host, so it
 * reports via the webview's own devtools console rather than the host's
 * output-channel logger (which depends on `vscode` and isn't reachable
 * from here).
 */
export function useProjectGraph(
  roots: readonly ProjectRoot[],
  collapsedIds: ReadonlySet<string>,
  layoutMode: ProjectGraphLayoutMode = 'tree',
): UseProjectGraphResult {
  return useMemo(() => {
    try {
      const graph = treeToGraph(roots, { collapsedIds });
      const positions =
        layoutMode === 'radial' ? computeRadialTreeLayout(graph) : computeTreeLayout(graph);

      const nodes: Node<GraphNodeData>[] = graph.nodes.map((node) => ({
        id: node.id,
        type: 'projectNode',
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        data: node,
      }));

      const edges: Edge[] = graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: layoutMode === 'radial' ? 'floating' : 'smoothstep',
      }));

      return { nodes, edges, error: null };
    } catch (error) {
      console.error('[merk] Failed to build the project graph from the scanned tree.', error);
      return {
        nodes: [],
        edges: [],
        error: error instanceof Error ? error.message : 'Unknown graph error.',
      };
    }
  }, [roots, collapsedIds, layoutMode]);
}
