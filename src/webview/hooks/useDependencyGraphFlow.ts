import { useMemo } from 'react';
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type { DependencyGraph, DependencyNode } from '../../dependencies/types';
import { computeDependencyGraphLayout } from '../../graph';

/** Structural extras derived purely from graph shape (never from selection
 * or search, which are UI state layered on later in DependencyGraphCanvas —
 * same split Part 4 uses between useProjectGraph and GraphCanvas). */
export type DependencyFlowNodeData = DependencyNode & {
  importCount: number;
  importedByCount: number;
  isPartOfCycle: boolean;
};

export interface UseDependencyGraphFlowResult {
  nodes: Node<DependencyFlowNodeData>[];
  edges: Edge[];
  error: string | null;
}

/**
 * Bridges DependencyGraph (already flat — no treeToGraph-equivalent
 * transform needed, unlike the ProjectNode tree in Part 4) to React Flow's
 * node/edge shape, laid out via dagre (see graph/dependencyLayout.ts).
 * Memoized on the DependencyGraph reference, which only changes when a new
 * host:dependencyGraph message arrives.
 */
export function useDependencyGraphFlow(
  graph: DependencyGraph | undefined,
): UseDependencyGraphFlowResult {
  return useMemo(() => {
    if (!graph) {
      return { nodes: [], edges: [], error: null };
    }

    try {
      const positions = computeDependencyGraphLayout(graph);

      const importCounts = new Map<string, number>();
      const importedByCounts = new Map<string, number>();
      for (const edge of graph.edges) {
        importCounts.set(edge.source, (importCounts.get(edge.source) ?? 0) + 1);
        importedByCounts.set(edge.target, (importedByCounts.get(edge.target) ?? 0) + 1);
      }
      const cyclicNodeIds = new Set(graph.cycles.flat());

      const nodes: Node<DependencyFlowNodeData>[] = graph.nodes.map((node) => ({
        id: node.id,
        type: 'dependencyNode',
        position: positions.get(node.id) ?? { x: 0, y: 0 },
        data: {
          ...node,
          importCount: importCounts.get(node.id) ?? 0,
          importedByCount: importedByCounts.get(node.id) ?? 0,
          isPartOfCycle: cyclicNodeIds.has(node.id),
        },
      }));

      const edges: Edge[] = graph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--vscode-descriptionForeground)' },
      }));

      return { nodes, edges, error: null };
    } catch (error) {
      console.error('[merk] Failed to build the dependency graph layout.', error);
      return {
        nodes: [],
        edges: [],
        error: error instanceof Error ? error.message : 'Unknown dependency graph error.',
      };
    }
  }, [graph]);
}
