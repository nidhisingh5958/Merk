import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProjectNode, ProjectRoot, ScanResult } from '../../scanner/types';
import { countByKey, searchItems, type SearchableItem } from '../../graph/navigation';
import type { HealthAnalysisState } from '../hooks/useHealthAnalysis';
import { useProjectGraph, type ProjectGraphLayoutMode } from '../hooks/useProjectGraph';
import { useGraphKeyboardShortcuts } from '../hooks/useGraphKeyboardShortcuts';
import { findNodeHealthInfo } from '../utils/healthLookup';
import { postMessageToHost } from '../vscodeApi';
import { GraphCanvas, type FitViewRequest } from './GraphCanvas';
import { GraphFilterPanel, type FilterOption } from './GraphFilterPanel';
import { GraphLegend } from './GraphLegend';
import { NodeDetails } from './NodeDetails';
import { StatusMessage } from './StatusMessage';
import { Toolbar } from './Toolbar';

interface GraphViewProps {
  tree: ScanResult;
  /** The file matching the active VS Code editor (task section 9), or null. */
  activeFileNodeId: string | null;
  /** "Merk: Focus Current File" (task section 8). */
  externalFocus: StructureExternalFocus | null;
  /** Bumped by MerkWorkspace on host:resetFilters. */
  resetNonce: number;
  /** Set of node ids to highlight and frame, from the Architecture panel's
   * "click a layer to highlight its files" action (Part 8, task section
   * 10) — reuses the same highlight styling search matches already use
   * rather than a new visual treatment or a second graph renderer. */
  layerHighlight: LayerHighlightRequest | null;
  /** "Ask Merk about this file" (Part 9, task section 9) — bubbles the
   * selected node up to MerkWorkspace, which owns the Ask Merk panel. */
  onAskMerk: (presetNode: { nodeId: string; path: string }) => void;
  /** Part 10's per-file health data, for NodeDetails' enhancement (task
   * section 12) — lifted to MerkWorkspace, see useHealthAnalysis.ts. */
  healthState: HealthAnalysisState;
}

export interface StructureExternalFocus {
  nodeId: string;
  nonce: number;
}

export interface LayerHighlightRequest {
  nodeIds: readonly string[];
  nonce: number;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

const LEGEND_ITEMS = [
  { swatchClassName: 'legend-swatch--directory', label: 'Directory' },
  { swatchClassName: 'legend-swatch--file', label: 'File' },
  { swatchClassName: 'legend-swatch--symlink', label: 'Symlink' },
];

const NODE_TYPE_LABELS: Record<string, string> = {
  directory: 'Directories',
  file: 'Files',
  symlink: 'Symlinks',
};

/**
 * Owns all graph-page state: which directories are collapsed, which node is
 * selected, the search term, filters, and pending "fit view" requests. Kept
 * out of App.tsx so App.tsx stays a thin state-machine switch
 * (loading/empty/ready) — see App.tsx.
 *
 * No filesystem access happens here or anywhere downstream of it: `tree` is
 * the ProjectNode tree already delivered by host:projectTree /
 * host:projectTreeUpdated, and every interaction (collapsing a directory,
 * searching, filtering, selecting a node) just re-derives a view over that
 * same in-memory tree — task section 19's "operate on existing graph data,
 * never rescan/reparse" applies here exactly as it does in Dependency mode.
 *
 * `tree` can also change *while this component stays mounted* (Part 6:
 * host:projectTreeUpdated on every incremental file-watcher change) —
 * GraphView itself is never remounted for that, which is what preserves
 * search text, filters, and — since GraphCanvas/ReactFlow stays mounted
 * too — pan/zoom for free (React Flow only fits-to-view on first mount,
 * never on a nodes/edges prop update). What genuinely needs reconciling
 * against a new tree is handled explicitly below: a selected node that no
 * longer exists is cleared, and collapsedIds is pruned to drop ids for
 * directories that no longer exist.
 */
export function GraphView({
  tree,
  activeFileNodeId,
  externalFocus,
  resetNonce,
  layerHighlight,
  onAskMerk,
  healthState,
}: GraphViewProps): JSX.Element {
  // Every directory below the root level starts collapsed — the same
  // default every file explorer (including VS Code's own) already uses.
  // Without this, a large project renders its entire tree flattened into
  // one graph on first open: thousands of nodes at once, forcing fitView
  // to zoom out so far that nodes become unreadable dots. The root level
  // itself stays expanded so the first view isn't just one empty box.
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() =>
    defaultCollapsedIds(tree.roots),
  );
  const [layoutMode, setLayoutMode] = useState<ProjectGraphLayoutMode>('tree');
  const [layerHighlightIds, setLayerHighlightIds] = useState<ReadonlySet<string>>(EMPTY_IDS);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [fitViewRequest, setFitViewRequest] = useState<FitViewRequest | null>(null);
  const [nodeTypeFilter, setNodeTypeFilter] = useState<ReadonlySet<string> | null>(null);
  const [extensionFilter, setExtensionFilter] = useState<ReadonlySet<string> | null>(null);

  const { nodes, edges, error } = useProjectGraph(tree.roots, collapsedIds, layoutMode);

  const directoryIds = useMemo(() => collectDirectoryIds(tree.roots), [tree.roots]);

  // Drop collapsed-directory ids that no longer exist in the current tree.
  useEffect(() => {
    setCollapsedIds((previous) => {
      const stillValid = new Set(directoryIds);
      let changed = false;
      const next = new Set<string>();
      for (const id of previous) {
        if (stillValid.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [directoryIds]);

  // If the selected node was deleted (or renamed — see treeUpdater.ts on
  // why a rename necessarily changes a node's id), clear the selection
  // gracefully rather than leaving a reference to a node that's gone.
  useEffect(() => {
    if (selectedNodeId && !nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [nodes, selectedNodeId]);

  // --- filters: generated from the actual project (task section 6) ---
  const nodeTypeOptions = useMemo<FilterOption[]>(() => {
    const counts = countByKey(nodes, (n) => n.data.type);
    return Array.from(counts.entries()).map(([type, count]) => ({
      key: type,
      label: NODE_TYPE_LABELS[type] ?? type,
      count,
    }));
  }, [nodes]);

  const extensionOptions = useMemo<FilterOption[]>(() => {
    const counts = countByKey(nodes, (n) => n.data.metadata.extension);
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([extension, count]) => ({ key: extension, label: `.${extension}`, count }));
  }, [nodes]);

  const visibleIds = useMemo<Set<string> | null>(() => {
    if (!nodeTypeFilter && !extensionFilter) {
      return null;
    }
    let ids: Set<string> | null = null;
    const intersect = (candidate: ReadonlySet<string>): void => {
      const previous: Set<string> | null = ids;
      ids =
        previous === null
          ? new Set(candidate)
          : new Set([...previous].filter((id) => candidate.has(id)));
    };
    if (nodeTypeFilter) {
      intersect(new Set(nodes.filter((n) => nodeTypeFilter.has(n.data.type)).map((n) => n.id)));
    }
    if (extensionFilter) {
      intersect(
        new Set(
          nodes
            .filter((n) => extensionFilter.has(n.data.metadata.extension ?? ''))
            .map((n) => n.id),
        ),
      );
    }
    if (ids) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const finalIds = new Set<string>(ids as Set<string>);
      for (const id of (ids as Set<string>)) {
        let current = byId.get(id);
        while (current && current.data.parentId && !finalIds.has(current.data.parentId)) {
          finalIds.add(current.data.parentId);
          current = byId.get(current.data.parentId);
        }
      }
      return finalIds;
    }
    return ids;
  }, [nodes, nodeTypeFilter, extensionFilter]);

  const filteredNodes = useMemo(
    () => (visibleIds ? nodes.filter((n) => visibleIds.has(n.id)) : nodes),
    [nodes, visibleIds],
  );
  const filteredEdges = useMemo(
    () =>
      visibleIds
        ? edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target))
        : edges,
    [edges, visibleIds],
  );

  // --- search: upgraded (fuzzy/path/extension matching, task section 7) ---
  const searchableItems = useMemo<SearchableItem[]>(
    () =>
      filteredNodes.map((n) => ({
        id: n.id,
        label: n.data.label,
        path: n.data.path,
        extension: n.data.metadata.extension,
      })),
    [filteredNodes],
  );

  const matchedIds = useMemo(() => {
    if (!searchTerm.trim()) return EMPTY_IDS;
    return new Set(searchItems(searchableItems, searchTerm).map((m) => m.id));
  }, [searchableItems, searchTerm]);

  // A fresh search clears any prior layer highlight — the two are
  // alternative ways of asking "what should be emphasized right now,"
  // never shown blended together.
  useEffect(() => {
    if (searchTerm.trim() && layerHighlightIds.size > 0) {
      setLayerHighlightIds(EMPTY_IDS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchTerm]);

  const highlightedIds = matchedIds.size > 0 ? matchedIds : layerHighlightIds;

  // Auto-frame whatever the current search matches as they change.
  useEffect(() => {
    if (matchedIds.size > 0) {
      setFitViewRequest({ nodeIds: Array.from(matchedIds), nonce: Date.now() });
    }
  }, [matchedIds]);

  const handleToggleCollapse = useCallback((id: string) => {
    setCollapsedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleExpandAll = useCallback(() => setCollapsedIds(EMPTY_IDS), []);
  const handleCollapseAll = useCallback(
    () => setCollapsedIds(new Set(directoryIds)),
    [directoryIds],
  );
  const handleFitView = useCallback(() => setFitViewRequest({ nonce: Date.now() }), []);

  // Switching layout mode repositions every node completely — the
  // viewport from the previous layout is meaningless afterward, so this
  // re-fits automatically rather than leaving the user panned/zoomed into
  // empty space.
  useEffect(() => {
    setFitViewRequest({ nonce: Date.now() });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutMode]);
  const handleSelectNode = useCallback((id: string | null) => setSelectedNodeId(id), []);
  const handleCloseDetails = useCallback(() => setSelectedNodeId(null), []);

  const handleResetFilters = useCallback(() => {
    setSearchTerm('');
    setNodeTypeFilter(null);
    setExtensionFilter(null);
    setLayerHighlightIds(EMPTY_IDS);
  }, []);

  // host:resetFilters ("Merk: Reset Graph Filters")
  const isFirstResetRender = resetNonce === 0;
  useEffect(() => {
    if (!isFirstResetRender) handleResetFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetNonce]);

  // host:focusNode ("Merk: Focus Current File")
  useEffect(() => {
    if (!externalFocus) return;
    if (!nodes.some((n) => n.id === externalFocus.nodeId)) return;
    setSelectedNodeId(externalFocus.nodeId);
    setFitViewRequest({ nodeIds: [externalFocus.nodeId], nonce: externalFocus.nonce });
  }, [externalFocus, nodes]);

  // Architecture panel "highlight this layer" (Part 8, task section 10) —
  // only the ids that actually exist in the current (possibly filtered)
  // node set are kept, same defensive pattern as externalFocus above.
  useEffect(() => {
    if (!layerHighlight) return;
    const existing = new Set(nodes.map((n) => n.id));
    const ids = layerHighlight.nodeIds.filter((id) => existing.has(id));
    if (ids.length === 0) return;
    setLayerHighlightIds(new Set(ids));
    setFitViewRequest({ nodeIds: ids, nonce: layerHighlight.nonce });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerHighlight]);

  const handleFocusSelected = useCallback(() => {
    if (!selectedNodeId) return;
    const descendantIds = collectDescendantIds(selectedNodeId, filteredNodes);
    setFitViewRequest({ nodeIds: [selectedNodeId, ...descendantIds], nonce: Date.now() });
  }, [selectedNodeId, filteredNodes]);

  const handleToggleSelectedCollapse = useCallback(() => {
    if (selectedNodeId) handleToggleCollapse(selectedNodeId);
  }, [selectedNodeId, handleToggleCollapse]);

  const handleOpenSelected = useCallback(() => {
    if (!selectedNodeId) return;
    const node = filteredNodes.find((n) => n.id === selectedNodeId);
    if (node && node.data.type !== 'directory') {
      postMessageToHost({ type: 'webview:openFile', nodeId: selectedNodeId });
    }
  }, [selectedNodeId, filteredNodes]);

  const handleAskMerkAboutSelected = useCallback(() => {
    if (!selectedNodeId) return;
    const node = filteredNodes.find((n) => n.id === selectedNodeId);
    if (node) {
      onAskMerk({ nodeId: node.id, path: node.data.path });
    }
  }, [selectedNodeId, filteredNodes, onAskMerk]);

  useGraphKeyboardShortcuts({
    onFitView: handleFitView,
    onClearSelection: () => setSelectedNodeId(null),
    onOpenSelected: handleOpenSelected,
    onResetFilters: handleResetFilters,
    onAskMerk: selectedNodeId ? handleAskMerkAboutSelected : undefined,
  });

  if (error) {
    return <StatusMessage message="Unable to analyze this workspace." />;
  }

  const selectedNode = selectedNodeId
    ? filteredNodes.find((node) => node.id === selectedNodeId)?.data
    : undefined;

  return (
    <div className="graph-view">
      <Toolbar
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        matchCount={matchedIds.size}
        onFitView={handleFitView}
        onExpandAll={handleExpandAll}
        onCollapseAll={handleCollapseAll}
        layoutMode={layoutMode}
        onLayoutModeChange={setLayoutMode}
      />
      <div className="filter-bar">
        <GraphFilterPanel
          title="Type"
          options={nodeTypeOptions}
          selected={nodeTypeFilter}
          onChange={setNodeTypeFilter}
        />
        <GraphFilterPanel
          title="Extension"
          options={extensionOptions}
          selected={extensionFilter}
          onChange={setExtensionFilter}
        />
      </div>
      <div className="graph-view-body">
        <GraphCanvas
          nodes={filteredNodes}
          edges={filteredEdges}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectNode}
          onToggleCollapse={handleToggleCollapse}
          highlightedIds={highlightedIds}
          activeFileNodeId={activeFileNodeId}
          fitViewRequest={fitViewRequest}
        />
        {selectedNode && (
          <NodeDetails
            node={selectedNode}
            onClose={handleCloseDetails}
            onFocus={handleFocusSelected}
            onToggleCollapse={handleToggleSelectedCollapse}
            onAskMerk={handleAskMerkAboutSelected}
            healthInfo={findNodeHealthInfo(healthState, selectedNode.id)}
          />
        )}
      </div>
      <GraphLegend items={LEGEND_ITEMS} />
    </div>
  );
}

/** Every directory id *except* the roots themselves — root-level entries
 * stay visible/expanded on first render, and everything nested under them
 * starts collapsed. */
function defaultCollapsedIds(roots: readonly ProjectRoot[]): ReadonlySet<string> {
  const rootIds = new Set(roots.map((r) => r.id));
  return new Set(collectDirectoryIds(roots).filter((id) => !rootIds.has(id)));
}

function collectDirectoryIds(roots: readonly ProjectRoot[]): string[] {
  const ids: string[] = [];
  const stack: ProjectNode[] = [...roots];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (node.type === 'directory') {
      ids.push(node.id);
      if (node.children) {
        stack.push(...node.children);
      }
    }
  }
  return ids;
}

/** Every id in `nodes` whose ancestry (via parentId) leads back to
 * `rootId` — used by the "Focus" action to frame a directory's whole
 * (currently visible) subtree, not just the directory node itself. */
function collectDescendantIds(
  rootId: string,
  nodes: readonly { id: string; data: { parentId: string | null } }[],
): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const node of nodes) {
    if (node.data.parentId === null) continue;
    const list = childrenByParent.get(node.data.parentId);
    if (list) {
      list.push(node.id);
    } else {
      childrenByParent.set(node.data.parentId, [node.id]);
    }
  }

  const result: string[] = [];
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const childId of childrenByParent.get(current) ?? []) {
      result.push(childId);
      queue.push(childId);
    }
  }
  return result;
}
