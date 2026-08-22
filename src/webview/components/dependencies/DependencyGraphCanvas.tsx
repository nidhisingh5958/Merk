import { useCallback, useEffect, useMemo } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FitViewRequest } from '../GraphCanvas';
import type { DependencyFlowNodeData } from '../../hooks/useDependencyGraphFlow';
import { DependencyGraphNode, type DependencyGraphNodeData } from './nodes/DependencyGraphNode';

const nodeTypes = { dependencyNode: DependencyGraphNode };

interface DependencyGraphCanvasProps {
  nodes: Node<DependencyFlowNodeData>[];
  edges: Edge[];
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  highlightedIds: ReadonlySet<string>;
  incomingIds: ReadonlySet<string>;
  outgoingIds: ReadonlySet<string>;
  cyclicEdgeIds: ReadonlySet<string>;
  fitViewRequest: FitViewRequest | null;
}

/**
 * Owns the React Flow instance for dependency mode — structurally the same
 * shape as GraphCanvas.tsx (Part 4), reusing the same FitViewRequest
 * contract, but a distinct component: dependency edges need arrows and
 * selection-driven highlight/dim behavior that the tree view has no
 * equivalent for, so forcing one canvas component to cover both would mean
 * threading a lot of "only if this is a dependency graph" branches through
 * otherwise-simple code — the "separate dependency layout abstraction"
 * the task asks for extends naturally to a separate rendering component.
 */
export function DependencyGraphCanvas(props: DependencyGraphCanvasProps): JSX.Element {
  return (
    <ReactFlowProvider>
      <DependencyGraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function DependencyGraphCanvasInner({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
  highlightedIds,
  incomingIds,
  outgoingIds,
  cyclicEdgeIds,
  fitViewRequest,
}: DependencyGraphCanvasProps): JSX.Element {
  const { fitView } = useReactFlow();

  useEffect(() => {
    if (!fitViewRequest) {
      return;
    }
    if (fitViewRequest.nodeIds && fitViewRequest.nodeIds.length > 0) {
      void fitView({
        nodes: fitViewRequest.nodeIds.map((id) => ({ id })),
        duration: 300,
        padding: 0.3,
      });
    } else {
      void fitView({ duration: 300, padding: 0.2 });
    }
  }, [fitViewRequest, fitView]);

  const styledNodes = useMemo<Node<DependencyGraphNodeData>[]>(
    () =>
      nodes.map((node) => {
        let relation: DependencyGraphNodeData['relation'] = 'none';
        if (selectedNodeId) {
          if (node.id === selectedNodeId) {
            relation = 'self';
          } else if (incomingIds.has(node.id)) {
            relation = 'incoming';
          } else if (outgoingIds.has(node.id)) {
            relation = 'outgoing';
          } else {
            relation = 'unrelated';
          }
        }
        return {
          ...node,
          selected: node.id === selectedNodeId,
          data: { ...node.data, isSearchMatch: highlightedIds.has(node.id), relation },
        };
      }),
    [nodes, selectedNodeId, incomingIds, outgoingIds, highlightedIds],
  );

  const styledEdges = useMemo<Edge[]>(
    () =>
      edges.map((edge) => {
        const isCyclic = cyclicEdgeIds.has(edge.id);
        const isRelatedToSelection =
          !selectedNodeId || edge.source === selectedNodeId || edge.target === selectedNodeId;

        return {
          ...edge,
          style: isCyclic
            ? {
                stroke: 'var(--vscode-charts-orange, #f59e0b)',
                strokeDasharray: '4 3',
                strokeWidth: 2,
              }
            : !isRelatedToSelection
              ? { opacity: 0.15 }
              : undefined,
        };
      }),
    [edges, cyclicEdgeIds, selectedNodeId],
  );

  const handleNodeClick = useCallback<NodeMouseHandler>(
    (_event, node) => onSelectNode(node.id),
    [onSelectNode],
  );

  const handlePaneClick = useCallback(() => onSelectNode(null), [onSelectNode]);

  return (
    <ReactFlow
      nodes={styledNodes}
      edges={styledEdges}
      nodeTypes={nodeTypes}
      onNodeClick={handleNodeClick}
      onPaneClick={handlePaneClick}
      fitView
      minZoom={0.05}
      maxZoom={2}
      proOptions={{ hideAttribution: true }}
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={20}
        size={1}
        color="var(--vscode-panel-border)"
      />
      <Controls showInteractive={false} />
      <MiniMap
        pannable
        zoomable
        nodeColor="var(--vscode-charts-purple, #a855f7)"
        maskColor="rgba(0, 0, 0, 0.35)"
      />
    </ReactFlow>
  );
}
