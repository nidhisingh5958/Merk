import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ProjectNode, ProjectRoot, ScanResult } from '../../scanner/types';
import { useProjectGraph } from '../hooks/useProjectGraph';
import { GraphCanvas, type FitViewRequest } from './GraphCanvas';
import { NodeDetails } from './NodeDetails';
import { StatusMessage } from './StatusMessage';
import { Toolbar } from './Toolbar';

interface GraphViewProps {
  tree: ScanResult;
}

const EMPTY_IDS: ReadonlySet<string> = new Set();

/**
 * Owns all graph-page state: which directories are collapsed, which node is
 * selected, the search term, and pending "fit view" requests. Kept out of
 * App.tsx so App.tsx stays a thin state-machine switch (loading/empty/ready)
 * — see App.tsx.
 *
 * No filesystem access happens here or anywhere downstream of it: `tree` is
 * the ProjectNode tree already delivered by the one host:projectTree
 * message, and every interaction (collapsing a directory, searching,
 * selecting a node) just re-derives a view over that same in-memory tree.
 */
export function GraphView({ tree }: GraphViewProps): JSX.Element {
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(EMPTY_IDS);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [fitViewRequest, setFitViewRequest] = useState<FitViewRequest | null>(null);

  const { nodes, edges, error } = useProjectGraph(tree.roots, collapsedIds);

  const directoryIds = useMemo(() => collectDirectoryIds(tree.roots), [tree.roots]);

  const matchedIds = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) {
      return EMPTY_IDS;
    }
    const matches = new Set<string>();
    for (const node of nodes) {
      if (node.data.label.toLowerCase().includes(term)) {
        matches.add(node.id);
      }
    }
    return matches;
  }, [nodes, searchTerm]);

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
  const handleSelectNode = useCallback((id: string | null) => setSelectedNodeId(id), []);
  const handleCloseDetails = useCallback(() => setSelectedNodeId(null), []);

  if (error) {
    return <StatusMessage message="Unable to analyze this workspace." />;
  }

  const selectedNode = selectedNodeId
    ? nodes.find((node) => node.id === selectedNodeId)?.data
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
      />
      <div className="graph-view-body">
        <GraphCanvas
          nodes={nodes}
          edges={edges}
          selectedNodeId={selectedNodeId}
          onSelectNode={handleSelectNode}
          onToggleCollapse={handleToggleCollapse}
          highlightedIds={matchedIds}
          fitViewRequest={fitViewRequest}
        />
        {selectedNode && <NodeDetails node={selectedNode} onClose={handleCloseDetails} />}
      </div>
    </div>
  );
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
