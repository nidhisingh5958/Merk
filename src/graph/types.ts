import type { ProjectNodeType } from '../scanner/types';

/**
 * Types for the graph transformation layer: turning a scanned ProjectNode
 * tree into flat node/edge data a graph renderer (React Flow, in
 * src/webview/) can consume.
 *
 * Defined as `type` aliases rather than `interface`s deliberately: React
 * Flow's `Node<NodeData>` generic requires `NodeData extends
 * Record<string, unknown>`, and only object-literal type aliases pick up
 * the implicit index signature TypeScript needs to satisfy that — an
 * `interface` with the same members does not. See ProjectGraphNode.tsx.
 *
 * Nothing here imports React, `vscode`, or `@xyflow/react` — this module
 * only describes data, so it stays usable by any future renderer and stays
 * trivially unit-testable (see treeToGraph.test.ts / layout.test.ts).
 */

export type GraphNodeType = ProjectNodeType;

export type GraphNodeMetadata = {
  /** Direct child count. Only meaningful for directories. */
  childCount?: number;
  /** File size in bytes. Only ever present for files. */
  size?: number;
  /** Lowercased extension without the leading dot. Only ever present for files. */
  extension?: string;
  /** Whether this directory has at least one child in the source tree —
   * independent of `isCollapsed`, so the UI can still show/hide an expand
   * affordance correctly even while expanded. Only meaningful for directories. */
  hasChildren?: boolean;
  /** Whether this directory's descendants are currently omitted from the
   * graph. Only meaningful for directories. */
  isCollapsed?: boolean;
};

export type GraphNodeData = {
  /** Reuses the scanner's stable ProjectNode id verbatim — never a
   * randomly generated id — so identity survives re-renders and future
   * incremental rescans. */
  id: string;
  label: string;
  type: GraphNodeType;
  /** Workspace-root-relative path, same convention as ProjectNode.path. */
  path: string;
  /** Id of the parent node, or null for a workspace root. */
  parentId: string | null;
  /** Distance from its workspace root (root = 0). Cheap to keep around for
   * layout/UI decisions instead of recomputing it by walking parentId. */
  depth: number;
  metadata: GraphNodeMetadata;
};

export type GraphEdgeData = {
  id: string;
  source: string;
  target: string;
};

export type GraphData = {
  nodes: GraphNodeData[];
  edges: GraphEdgeData[];
};

/** Controls what treeToGraph() includes in its output. */
export type TreeToGraphOptions = {
  /** Ids of directories whose descendants should be omitted. The directory
   * node itself is still included — only what's inside it is hidden. */
  collapsedIds?: ReadonlySet<string>;
};

/**
 * Shared by every layout algorithm in this package (see layout.ts and
 * dependencyLayout.ts) — a layout's only job is producing one of these per
 * node id, regardless of which algorithm computed it, which is what keeps
 * layouts swappable independently of the rendering code that consumes them.
 */
export type NodePosition = { x: number; y: number };
export type LayoutResult = ReadonlyMap<string, NodePosition>;
