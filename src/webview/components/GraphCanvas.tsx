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
import type { GraphNodeData } from '../../graph';
import { FloatingEdge } from './edges/FloatingEdge';
import { ProjectGraphNode, type ProjectGraphNodeData } from './nodes/ProjectGraphNode';

// Defined once at module scope: React Flow warns (and pays a real perf
// cost) if `nodeTypes`/`edgeTypes` are a fresh object on every render.
const nodeTypes = { projectNode: ProjectGraphNode };
const edgeTypes = { floating: FloatingEdge };

/** A request to fit the view, either to everything or to a specific set of
 * nodes. `nonce` makes repeated identical requests (e.g. clicking "Fit
 * View" twice with nothing else changed) still trigger the effect below. */
export interface FitViewRequest {
  nodeIds?: string[];
  nonce: number;
}

interface GraphCanvasProps {
  nodes: Node<GraphNodeData>[];
  edges: Edge[];
  selectedNodeId: string | null;
  onSelectNode: (id: string | null) => void;
  onToggleCollapse: (id: string) => void;
  highlightedIds: ReadonlySet<string>;
  /** The file matching the active VS Code editor (task section 9), or null. */
  activeFileNodeId: string | null;
  fitViewRequest: FitViewRequest | null;
}

/** Owns the React Flow instance. Wrapped in its own ReactFlowProvider so
 * GraphCanvasInner can call useReactFlow() to implement the toolbar's
 * "Fit View" action and auto-focus search matches. */
export function GraphCanvas(props: GraphCanvasProps): JSX.Element {
  return (
    <ReactFlowProvider>
      <GraphCanvasInner {...props} />
    </ReactFlowProvider>
  );
}

function GraphCanvasInner({
  nodes,
  edges,
  selectedNodeId,
  onSelectNode,
  onToggleCollapse,
  highlightedIds,
  activeFileNodeId,
  fitViewRequest,
}: GraphCanvasProps): JSX.Element {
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

  // Selection/highlight/callback are UI-only concerns layered onto the
  // otherwise-pure nodes coming from useProjectGraph — see
  // ProjectGraphNode.tsx for why they're kept out of the graph data model.
  const styledNodes = useMemo<Node<ProjectGraphNodeData>[]>(
    () =>
      nodes.map((node) => ({
        ...node,
        selected: node.id === selectedNodeId,
        data: {
          ...node.data,
          isSearchMatch: highlightedIds.has(node.id),
          isActiveFile: node.id === activeFileNodeId,
          onToggleCollapse,
        },
      })),
    [nodes, selectedNodeId, highlightedIds, activeFileNodeId, onToggleCollapse],
  );

  const handleNodeClick = useCallback<NodeMouseHandler>(
    (_event, node) => onSelectNode(node.id),
    [onSelectNode],
  );

  const handlePaneClick = useCallback(() => onSelectNode(null), [onSelectNode]);

  return (
    <ReactFlow
      nodes={styledNodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodeClick={handleNodeClick}
      onPaneClick={handlePaneClick}
      defaultEdgeOptions={{ type: 'smoothstep' }}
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
        style={{ width: 140, height: 100 }}
        nodeColor={(node) =>
          (node.data as GraphNodeData).type === 'directory'
            ? 'var(--vscode-charts-blue, #3b82f6)'
            : 'var(--vscode-charts-green, #22c55e)'
        }
        nodeStrokeWidth={0}
        maskColor="rgba(0, 0, 0, 0.25)"
      />
    </ReactFlow>
  );
}
