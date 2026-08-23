import { useCallback, useEffect, useMemo, useState } from 'react';
// Imported from the specific file, not the scanner barrel ('../../../scanner')
// — that barrel re-exports vscodeAdapter.ts, which imports the real `vscode`
// module and cannot be pulled into the webview bundle (esbuild has no
// "vscode" to resolve there — only the extension-host bundle marks it
// external). getExtension itself is plain string logic with no such
// dependency; only the barrel's *other* exports do.
import { getExtension } from '../../../scanner/WorkspaceScanner';
import type { SupportedLanguage } from '../../../dependencies/types';
import {
  computeFocus,
  countByKey,
  createNavigationHistory,
  findShortestPath,
  getConnectedComponent,
  getCyclicEdgeIds,
  getCyclicNodeIds,
  getIncomingNeighbors,
  getOutgoingNeighbors,
  navigateBack,
  navigateForward,
  pushNavigationHistory,
  searchItems,
  type DepthLimit,
  type SearchableItem,
  type TraversalDirection,
} from '../../../graph/navigation';
import { useDependencyGraph } from '../../hooks/useDependencyGraph';
import { useDependencyGraphFlow } from '../../hooks/useDependencyGraphFlow';
import { useGraphKeyboardShortcuts } from '../../hooks/useGraphKeyboardShortcuts';
import type { HealthAnalysisState } from '../../hooks/useHealthAnalysis';
import { findNodeHealthInfo } from '../../utils/healthLookup';
import { postMessageToHost } from '../../vscodeApi';
import type { FitViewRequest } from '../GraphCanvas';
import { GraphFilterPanel, type FilterOption } from '../GraphFilterPanel';
import { GraphLegend } from '../GraphLegend';
import { StatusMessage } from '../StatusMessage';
import { Toolbar } from '../Toolbar';
import { DependencyControls } from './DependencyControls';
import { DependencyGraphCanvas } from './DependencyGraphCanvas';
import { DependencyNodeDetails } from './DependencyNodeDetails';
import { DependencyStats } from './DependencyStats';

const EMPTY_IDS: ReadonlySet<string> = new Set();

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  dart: 'Dart',
  python: 'Python',
};

const LEGEND_ITEMS = [
  { swatchClassName: 'legend-swatch--dependency-edge', label: 'Import' },
  { swatchClassName: 'legend-swatch--self', label: 'Selected' },
  { swatchClassName: 'legend-swatch--incoming', label: 'Incoming' },
  { swatchClassName: 'legend-swatch--outgoing', label: 'Outgoing' },
  { swatchClassName: 'legend-swatch--cycle', label: 'Cycle' },
  { swatchClassName: 'legend-swatch--unresolved', label: 'Unresolved' },
];

export interface DependencyExternalFocus {
  nodeId: string;
  direction: 'incoming' | 'outgoing';
  nonce: number;
}

interface DependencyGraphViewProps {
  /** Highlights the file matching the active VS Code editor (task section 9). */
  activeFileNodeId: string | null;
  /** "Show Dependencies/Dependents of Current File" (task section 8),
   * delivered from MerkWorkspace once this view is mounted and its graph
   * is loaded — see the effect below, which waits for `graph` if needed. */
  externalFocus: DependencyExternalFocus | null;
  /** Bumped by MerkWorkspace on host:resetFilters ("Merk: Reset Graph Filters"). */
  resetNonce: number;
  /** "Ask Merk about this file" (Part 9, task section 9). */
  onAskMerk: (presetNode: { nodeId: string; path: string }) => void;
  /** Part 10's per-file health data (task section 12). */
  healthState: HealthAnalysisState;
}

/**
 * Dependency-mode page. Request/loading/error state via a hook, a pure
 * transform+layout hook, then local UI state (selection, search, filters,
 * focus, history) composing Toolbar/Controls/Canvas/Details — all the new
 * Part 7 filtering/traversal *logic* comes from graph/navigation (pure,
 * already tested); this component's job is just turning that into state
 * and wiring it to the UI, which is the "centralized state model, no
 * global store needed" the task asks for (task section 15).
 */
export function DependencyGraphView({
  activeFileNodeId,
  externalFocus,
  resetNonce,
  onAskMerk,
  healthState,
}: DependencyGraphViewProps): JSX.Element {
  const state = useDependencyGraph();
  const graph = state.status === 'ready' ? state.graph : undefined;

  const [selectedNodeId, setSelectedNodeIdRaw] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [fitViewRequest, setFitViewRequest] = useState<FitViewRequest | null>(null);
  const [languageFilter, setLanguageFilter] = useState<ReadonlySet<SupportedLanguage> | null>(null);
  const [extensionFilter, setExtensionFilter] = useState<ReadonlySet<string> | null>(null);
  const [direction, setDirection] = useState<TraversalDirection>('both');
  const [depth, setDepth] = useState<DepthLimit>('all');
  const [connectedOnly, setConnectedOnly] = useState(false);
  const [cyclesOnly, setCyclesOnly] = useState(false);
  const [history, setHistory] = useState(() => createNavigationHistory<string>());
  const [findPathResult, setFindPathResult] = useState<string[] | 'not-found' | null>(null);

  const { nodes, edges, error } = useDependencyGraphFlow(graph);

  const isFocused = Boolean(selectedNodeId) && (direction !== 'both' || depth !== 'all');

  // --- selection, with history tracking (deliberate navigation only —
  // not every incidental deselect counts as a "visit") ---
  const selectNode = useCallback((id: string | null) => {
    setSelectedNodeIdRaw(id);
    setFindPathResult(null);
    if (id) {
      setHistory((previous) => pushNavigationHistory(previous, id));
    }
  }, []);

  const handleBack = useCallback(() => {
    setHistory((previous) => {
      const next = navigateBack(previous);
      if (next.current) setSelectedNodeIdRaw(next.current);
      return next;
    });
  }, []);
  const handleForward = useCallback(() => {
    setHistory((previous) => {
      const next = navigateForward(previous);
      if (next.current) setSelectedNodeIdRaw(next.current);
      return next;
    });
  }, []);

  // --- derived: direct relations (selection dim/highlight), cycles ---
  const { incomingIds, outgoingIds } = useMemo(() => {
    if (!graph || !selectedNodeId) {
      return { incomingIds: EMPTY_IDS, outgoingIds: EMPTY_IDS };
    }
    return {
      incomingIds: getIncomingNeighbors(selectedNodeId, graph.edges),
      outgoingIds: getOutgoingNeighbors(selectedNodeId, graph.edges),
    };
  }, [graph, selectedNodeId]);

  const cyclicNodeIds = useMemo(
    () => (graph ? getCyclicNodeIds(graph.cycles) : EMPTY_IDS),
    [graph],
  );
  const cyclicEdgeIds = useMemo(
    () => (graph ? getCyclicEdgeIds(graph.cycles, graph.edges) : EMPTY_IDS),
    [graph],
  );

  // --- derived: filter options generated from the actual project (task section 6) ---
  const languageOptions = useMemo<FilterOption[]>(() => {
    if (!graph) return [];
    const counts = countByKey(graph.nodes, (n) => n.language);
    return Array.from(counts.entries()).map(([language, count]) => ({
      key: language,
      label: LANGUAGE_LABELS[language],
      count,
    }));
  }, [graph]);

  const extensionOptions = useMemo<FilterOption[]>(() => {
    if (!graph) return [];
    const counts = countByKey(graph.nodes, (n) => getExtension(n.label));
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([extension, count]) => ({ key: extension, label: `.${extension}`, count }));
  }, [graph]);

  // --- derived: hard filters (language/extension/focus/connected —
  // these actually hide nodes, unlike cyclesOnly which only dims; see
  // DependencyGraphCanvas) ---
  const visibleNodeIds = useMemo<Set<string> | null>(() => {
    if (!graph) return null;
    let ids: Set<string> | null = null;
    const intersect = (candidate: ReadonlySet<string>): void => {
      const previous: Set<string> | null = ids;
      ids =
        previous === null
          ? new Set(candidate)
          : new Set([...previous].filter((id) => candidate.has(id)));
    };

    if (languageFilter) {
      intersect(
        new Set(graph.nodes.filter((n) => languageFilter.has(n.language)).map((n) => n.id)),
      );
    }
    if (extensionFilter) {
      intersect(
        new Set(
          graph.nodes
            .filter((n) => extensionFilter.has(getExtension(n.label) ?? ''))
            .map((n) => n.id),
        ),
      );
    }
    if (isFocused && selectedNodeId) {
      intersect(computeFocus(selectedNodeId, graph.edges, { direction, depth }).nodeIds);
    }
    if (connectedOnly && selectedNodeId) {
      intersect(
        getConnectedComponent(
          selectedNodeId,
          graph.nodes.map((n) => n.id),
          graph.edges,
        ),
      );
    }

    return ids;
  }, [
    graph,
    languageFilter,
    extensionFilter,
    isFocused,
    selectedNodeId,
    direction,
    depth,
    connectedOnly,
  ]);

  const filteredNodes = useMemo(
    () => (visibleNodeIds ? nodes.filter((n) => visibleNodeIds.has(n.id)) : nodes),
    [nodes, visibleNodeIds],
  );
  const filteredEdges = useMemo(
    () =>
      visibleNodeIds
        ? edges.filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target))
        : edges,
    [edges, visibleNodeIds],
  );

  // --- derived: search (upgraded — fuzzy/path/extension/language, task section 7) ---
  const searchableItems = useMemo<SearchableItem[]>(
    () =>
      filteredNodes.map((n) => ({
        id: n.id,
        label: n.data.label,
        path: n.data.path,
        extension: getExtension(n.data.label),
        language: n.data.language,
      })),
    [filteredNodes],
  );

  const matchedIds = useMemo(() => {
    if (!searchTerm.trim()) return EMPTY_IDS;
    return new Set(searchItems(searchableItems, searchTerm).map((m) => m.id));
  }, [searchableItems, searchTerm]);

  const pathHighlightIds = useMemo(
    () => (findPathResult && findPathResult !== 'not-found' ? new Set(findPathResult) : EMPTY_IDS),
    [findPathResult],
  );

  const highlightedIds = useMemo(
    () => (pathHighlightIds.size > 0 ? pathHighlightIds : matchedIds),
    [pathHighlightIds, matchedIds],
  );

  useEffect(() => {
    if (highlightedIds.size > 0) {
      setFitViewRequest({ nodeIds: Array.from(highlightedIds), nonce: Date.now() });
    }
  }, [highlightedIds]);

  // host:dependencyGraphUpdated (Part 6) can replace `graph` while this
  // view stays mounted — clear a selection that no longer exists, same
  // reasoning as GraphView.tsx.
  useEffect(() => {
    if (selectedNodeId && graph && !graph.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeIdRaw(null);
    }
  }, [graph, selectedNodeId]);

  // "Show Dependencies/Dependents of Current File" (task section 8) —
  // waits for `graph` to exist (this effect re-runs once it does) rather
  // than requiring MerkWorkspace to know when analysis finished.
  useEffect(() => {
    if (!externalFocus || !graph) return;
    if (!graph.nodes.some((n) => n.id === externalFocus.nodeId)) return;
    selectNode(externalFocus.nodeId);
    setDirection(externalFocus.direction);
    setDepth('all');
  }, [externalFocus, graph, selectNode]);

  const handleResetFilters = useCallback(() => {
    setSearchTerm('');
    setLanguageFilter(null);
    setExtensionFilter(null);
    setDirection('both');
    setDepth('all');
    setConnectedOnly(false);
    setCyclesOnly(false);
    setFindPathResult(null);
  }, []);

  // host:resetFilters ("Merk: Reset Graph Filters")
  const isFirstResetRender = resetNonce === 0;
  useEffect(() => {
    if (!isFirstResetRender) handleResetFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetNonce]);

  const handleFindPath = useCallback(
    (fromId: string, toId: string) => {
      if (!graph) return;
      const path = findShortestPath(fromId, toId, graph.edges);
      setFindPathResult(path ?? 'not-found');
    },
    [graph],
  );

  // GraphFilterPanel is generic over `ReadonlySet<string>`, but the keys
  // it can ever hand back are exactly the ones from `languageOptions`,
  // which are always valid SupportedLanguage values — safe to narrow here.
  const handleLanguageFilterChange = useCallback((next: ReadonlySet<string> | null) => {
    setLanguageFilter(next as ReadonlySet<SupportedLanguage> | null);
  }, []);

  const handleCloseDetails = useCallback(() => selectNode(null), [selectNode]);
  const handleFitView = useCallback(() => setFitViewRequest({ nonce: Date.now() }), []);
  const handleOpenSelected = useCallback(() => {
    if (selectedNodeId) postMessageToHost({ type: 'webview:openFile', nodeId: selectedNodeId });
  }, [selectedNodeId]);

  const handleAskMerkAboutSelected = useCallback(() => {
    const node = graph?.nodes.find((n) => n.id === selectedNodeId);
    if (node) onAskMerk({ nodeId: node.id, path: node.path });
  }, [graph, selectedNodeId, onAskMerk]);

  useGraphKeyboardShortcuts({
    onFitView: handleFitView,
    onClearSelection: () => selectNode(null),
    onOpenSelected: handleOpenSelected,
    onResetFilters: handleResetFilters,
    onAskMerk: selectedNodeId ? handleAskMerkAboutSelected : undefined,
  });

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
      <div className="filter-bar">
        <GraphFilterPanel
          title="Language"
          options={languageOptions}
          selected={languageFilter}
          onChange={handleLanguageFilterChange}
        />
        <GraphFilterPanel
          title="Extension"
          options={extensionOptions}
          selected={extensionFilter}
          onChange={setExtensionFilter}
        />
      </div>
      <DependencyControls
        selectedNodeId={selectedNodeId}
        isFocused={isFocused}
        direction={direction}
        depth={depth}
        onDirectionChange={setDirection}
        onDepthChange={setDepth}
        onClearFocus={() => {
          setDirection('both');
          setDepth('all');
        }}
        connectedOnly={connectedOnly}
        onToggleConnectedOnly={() => setConnectedOnly((v) => !v)}
        cyclesOnly={cyclesOnly}
        onToggleCyclesOnly={() => setCyclesOnly((v) => !v)}
        hasCycles={graph.cycles.length > 0}
        canGoBack={history.past.length > 0}
        canGoForward={history.future.length > 0}
        onBack={handleBack}
        onForward={handleForward}
        searchableItems={searchableItems}
        onFindPath={handleFindPath}
        findPathResult={findPathResult}
        onClearFindPath={() => setFindPathResult(null)}
      />
      <div className="graph-view-body">
        <DependencyGraphCanvas
          nodes={filteredNodes}
          edges={filteredEdges}
          selectedNodeId={selectedNodeId}
          onSelectNode={selectNode}
          highlightedIds={highlightedIds}
          incomingIds={incomingIds}
          outgoingIds={outgoingIds}
          cyclicNodeIds={cyclicNodeIds}
          cyclicEdgeIds={cyclicEdgeIds}
          dimNonCyclic={cyclesOnly}
          activeFileNodeId={activeFileNodeId}
          fitViewRequest={fitViewRequest}
        />
        {selectedNode && (
          <DependencyNodeDetails
            graph={graph}
            node={selectedNode}
            onClose={handleCloseDetails}
            onShowIncoming={() => {
              setDirection('incoming');
              setDepth('all');
            }}
            onShowOutgoing={() => {
              setDirection('outgoing');
              setDepth('all');
            }}
            onShowBoth={() => {
              setDirection('both');
              setDepth('all');
            }}
            onAskMerk={handleAskMerkAboutSelected}
            healthInfo={findNodeHealthInfo(healthState, selectedNode.id)}
          />
        )}
      </div>
      <GraphLegend items={LEGEND_ITEMS} />
    </div>
  );
}
