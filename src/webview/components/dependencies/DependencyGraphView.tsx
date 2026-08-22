import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DependencyGraph } from '../../../dependencies/types';
import { useDependencyGraph } from '../../hooks/useDependencyGraph';
import { useDependencyGraphFlow } from '../../hooks/useDependencyGraphFlow';
import type { FitViewRequest } from '../GraphCanvas';
import { StatusMessage } from '../StatusMessage';
import { Toolbar } from '../Toolbar';
import { DependencyGraphCanvas } from './DependencyGraphCanvas';
import { DependencyNodeDetails } from './DependencyNodeDetails';
import { DependencyStats } from './DependencyStats';

const EMPTY_IDS: ReadonlySet<string> = new Set();

/**
 * Dependency-mode page, structurally parallel to GraphView.tsx (Part 4):
 * request/loading/error state via a hook, a pure transform+layout hook,
 * then local UI state (selection, search, fit-view requests) composing
 * Toolbar/Canvas/Details — reusing those same top-level pieces where the
 * shape genuinely matches, per the task's "reuse existing graph
 * infrastructure where practical."
 */
export function DependencyGraphView(): JSX.Element {
  const state = useDependencyGraph();
  const graph = state.status === 'ready' ? state.graph : undefined;

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [fitViewRequest, setFitViewRequest] = useState<FitViewRequest | null>(null);

  const { nodes, edges, error } = useDependencyGraphFlow(graph);

  const { incomingIds, outgoingIds } = useMemo(
    () => computeDirectRelations(graph, selectedNodeId),
    [graph, selectedNodeId],
  );

  const cyclicEdgeIds = useMemo(() => computeCyclicEdgeIds(graph), [graph]);

  const matchedIds = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) {
      return EMPTY_IDS;
    }
    const matches = new Set<string>();
    for (const node of nodes) {
      if (
        node.data.label.toLowerCase().includes(term) ||
        node.data.path.toLowerCase().includes(term)
      ) {
        matches.add(node.id);
      }
    }
    return matches;
  }, [nodes, searchTerm]);

  useEffect(() => {
    if (matchedIds.size > 0) {
      setFitViewRequest({ nodeIds: Array.from(matchedIds), nonce: Date.now() });
    }
  }, [matchedIds]);

  // host:dependencyGraphUpdated (Part 6) can replace `graph` while this
  // view stays mounted — DependencyGraphView is never remounted for that
  // (same reasoning as GraphView.tsx), so a selected file that no longer
  // exists (deleted, or renamed to a new id) needs to be cleared explicitly
  // rather than left pointing at a node that's gone.
  useEffect(() => {
    if (selectedNodeId && graph && !graph.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [graph, selectedNodeId]);

  const handleSelectNode = useCallback((id: string | null) => setSelectedNodeId(id), []);
  const handleCloseDetails = useCallback(() => setSelectedNodeId(null), []);
  const handleFitView = useCallback(() => setFitViewRequest({ nonce: Date.now() }), []);

  if (state.status === 'loading') {
    return <StatusMessage message="Analyzing dependencies…" />;
  }
  if (state.status === 'error') {
    return <StatusMessage message={state.message} />;
  }
  if (error || !graph) {
    return <StatusMessage message="Unable to analyze dependencies." />;
  }

  const selectedNode = selectedNodeId
    ? graph.nodes.find((n) => n.id === selectedNodeId)
    : undefined;

  return (
    <div className="graph-view">
      <Toolbar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Search dependencies…"
        matchCount={matchedIds.size}
        onFitView={handleFitView}
      />
      <DependencyStats stats={graph.stats} />
      <div className="graph-view-body">
        <DependencyGraphCanvas
          nodes={nodes}
          edges={edges}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectNode}
          highlightedIds={matchedIds}
          incomingIds={incomingIds}
          outgoingIds={outgoingIds}
          cyclicEdgeIds={cyclicEdgeIds}
          fitViewRequest={fitViewRequest}
        />
        {selectedNode && (
          <DependencyNodeDetails graph={graph} node={selectedNode} onClose={handleCloseDetails} />
        )}
      </div>
    </div>
  );
}

/** Direct (1-hop) predecessors/successors of `selectedId` — not full
 * transitive reachability, which in a well-connected codebase would
 * highlight nearly everything and defeat the point of dimming the rest. */
function computeDirectRelations(
  graph: DependencyGraph | undefined,
  selectedId: string | null,
): { incomingIds: ReadonlySet<string>; outgoingIds: ReadonlySet<string> } {
  if (!graph || !selectedId) {
    return { incomingIds: EMPTY_IDS, outgoingIds: EMPTY_IDS };
  }
  const incomingIds = new Set<string>();
  const outgoingIds = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.target === selectedId) {
      incomingIds.add(edge.source);
    }
    if (edge.source === selectedId) {
      outgoingIds.add(edge.target);
    }
  }
  return { incomingIds, outgoingIds };
}

/** An edge is "cyclic" when both endpoints belong to the same cycle group
 * — being cyclic *somewhere* in the graph isn't enough, since two nodes
 * can each be in an unrelated cycle without an edge between them meaning
 * anything circular. */
function computeCyclicEdgeIds(graph: DependencyGraph | undefined): ReadonlySet<string> {
  if (!graph || graph.cycles.length === 0) {
    return EMPTY_IDS;
  }
  const edgeIds = new Set<string>();
  for (const cycle of graph.cycles) {
    const group = new Set(cycle);
    for (const edge of graph.edges) {
      if (group.has(edge.source) && group.has(edge.target)) {
        edgeIds.add(edge.id);
      }
    }
  }
  return edgeIds;
}
