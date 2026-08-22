import type { DependencyEdge, DependencyNode } from '../dependencies/types';
import type { ArchitectureWarning, Layer, LayerRole } from './types';

/** One dependency-graph edge whose endpoints both fall within a detected
 * layer — the unit dependencyEvidence.ts's scoring/violation/cycle
 * functions all operate on. Built once per analysis (see
 * computeLayerEdges) and reused by all three, rather than each re-deriving
 * it from the raw DependencyGraph. */
export interface LayerEdge {
  sourceRole: LayerRole;
  targetRole: LayerRole;
  sourcePath: string;
  targetPath: string;
  sourceNodeId: string;
  targetNodeId: string;
}

/** Inverts Layer[] into a nodeId -> role lookup, the shape computeLayerEdges
 * needs to classify each DependencyEdge's endpoints. A node can only ever
 * belong to one layer (layers are built from disjoint directory matches —
 * see layerDetection.ts), so a plain Map is sufficient. */
export function mapNodesToLayers(layers: readonly Layer[]): Map<string, LayerRole> {
  const map = new Map<string, LayerRole>();
  for (const layer of layers) {
    for (const nodeId of layer.nodeIds) {
      map.set(nodeId, layer.role);
    }
  }
  return map;
}

/** Narrows the full dependency graph down to just the edges relevant to
 * layer analysis: both endpoints must be files that fall inside a detected
 * layer (a file outside every layer — e.g. a loose root-level script — is
 * simply not evidence either way, not a violation). */
export function computeLayerEdges(
  edges: readonly DependencyEdge[],
  nodesById: ReadonlyMap<string, DependencyNode>,
  nodeToLayer: ReadonlyMap<string, LayerRole>,
): LayerEdge[] {
  const result: LayerEdge[] = [];
  for (const edge of edges) {
    const sourceRole = nodeToLayer.get(edge.source);
    const targetRole = nodeToLayer.get(edge.target);
    if (!sourceRole || !targetRole) {
      continue;
    }
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    if (!sourceNode || !targetNode) {
      continue;
    }
    result.push({
      sourceRole,
      targetRole,
      sourcePath: sourceNode.path,
      targetPath: targetNode.path,
      sourceNodeId: edge.source,
      targetNodeId: edge.target,
    });
  }
  return result;
}

export interface DirectionScore {
  /** Edges going exactly one step inward per `order` (the expected case). */
  matchingCount: number;
  /** Edges that skip a layer or go backward relative to `order`. */
  violatingCount: number;
  /** matchingCount + violatingCount — same-layer edges are excluded from
   * both, since they say nothing about cross-layer direction. */
  totalRelevant: number;
}

/** How well the observed cross-layer edges follow `order`'s expected
 * inward direction — the basis for the "dependency direction matches
 * expected layering" evidence item. Patterns with no meaningful linear
 * order (MVC, feature-first, repository-service) pass `order: undefined`
 * and simply get no direction evidence, rather than a guessed-at one. */
export function scoreDependencyDirection(
  layerEdges: readonly LayerEdge[],
  order: readonly LayerRole[] | undefined,
): DirectionScore {
  if (!order || order.length < 2) {
    return { matchingCount: 0, violatingCount: 0, totalRelevant: 0 };
  }
  const indexOf = new Map(order.map((role, i) => [role, i]));
  let matchingCount = 0;
  let violatingCount = 0;
  for (const edge of layerEdges) {
    const from = indexOf.get(edge.sourceRole);
    const to = indexOf.get(edge.targetRole);
    if (from === undefined || to === undefined || from === to) {
      continue;
    }
    if (to - from === 1) {
      matchingCount++;
    } else {
      violatingCount++;
    }
  }
  return { matchingCount, violatingCount, totalRelevant: matchingCount + violatingCount };
}

const MAX_VIOLATION_EXAMPLES = 3;

/**
 * Flags edges that skip a layer or point backward relative to the expected
 * order (task section 11's "Presentation -> Data" example: skips Domain).
 * Grouped by (sourceRole, targetRole) pair so a systemic issue ("12 files
 * import data directly") is one warning, not twelve — with a handful of
 * concrete example paths so the warning is actionable, matching the task's
 * "presentation/login.dart -> data/api_client.dart" style. Deliberately
 * worded as "potential" throughout — this is heuristic layer-boundary
 * evidence, not a verified rule violation (task section 11).
 */
export function findBoundaryViolations(
  layerEdges: readonly LayerEdge[],
  order: readonly LayerRole[] | undefined,
): ArchitectureWarning[] {
  if (!order || order.length < 2) {
    return [];
  }
  const indexOf = new Map(order.map((role, i) => [role, i]));
  const groups = new Map<string, LayerEdge[]>();

  for (const edge of layerEdges) {
    const from = indexOf.get(edge.sourceRole);
    const to = indexOf.get(edge.targetRole);
    if (from === undefined || to === undefined || to - from === 1 || to === from) {
      continue; // expected step, same layer, or a role outside this pattern's order
    }
    const key = `${edge.sourceRole}->${edge.targetRole}`;
    const list = groups.get(key);
    if (list) {
      list.push(edge);
    } else {
      groups.set(key, [edge]);
    }
  }

  const warnings: ArchitectureWarning[] = [];
  for (const group of groups.values()) {
    const examples = group.slice(0, MAX_VIOLATION_EXAMPLES);
    const exampleText = examples
      .map((e) => `${e.sourcePath} -> ${e.targetPath}`)
      .join(examples.length > 1 ? '; ' : '');
    const countSuffix =
      group.length > examples.length ? ` (+${group.length - examples.length} more)` : '';
    const { sourceRole, targetRole } = group[0];
    warnings.push({
      type: 'boundary-violation',
      message:
        `Potential architectural boundary violation: ${group.length} dependenc${group.length === 1 ? 'y' : 'ies'} ` +
        `from ${sourceRole} directly to ${targetRole}, bypassing the expected layering. ` +
        `Example: ${exampleText}${countSuffix}.`,
      relatedPaths: group.map((e) => e.sourcePath).concat(group.map((e) => e.targetPath)),
      relatedNodeIds: group.map((e) => e.sourceNodeId).concat(group.map((e) => e.targetNodeId)),
    });
  }
  return warnings;
}

/**
 * Detects layer-level cycles (task section 12) via the same
 * strongly-connected-components approach as dependencies/cycles.ts, but
 * over the much smaller graph of *layer roles* (at most ~14 nodes) rather
 * than files — a deliberate, small reimplementation rather than reusing
 * findCycles() directly, since that function's signature is tied to
 * DependencyNode/DependencyEdge shapes this subsystem has no reason to
 * fabricate fake instances of.
 */
export function findLayerCycles(layerEdges: readonly LayerEdge[]): LayerRole[][] {
  const adjacency = new Map<LayerRole, Set<LayerRole>>();
  for (const edge of layerEdges) {
    if (edge.sourceRole === edge.targetRole) {
      continue;
    }
    let targets = adjacency.get(edge.sourceRole);
    if (!targets) {
      targets = new Set();
      adjacency.set(edge.sourceRole, targets);
    }
    targets.add(edge.targetRole);
  }

  let counter = 0;
  const indices = new Map<LayerRole, number>();
  const lowlink = new Map<LayerRole, number>();
  const onStack = new Set<LayerRole>();
  const stack: LayerRole[] = [];
  const cycles: LayerRole[][] = [];

  const strongConnect = (v: LayerRole): void => {
    indices.set(v, counter);
    lowlink.set(v, counter);
    counter++;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: LayerRole[] = [];
      let w: LayerRole;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
      } while (w !== v);
      if (component.length > 1) {
        cycles.push(component);
      }
    }
  };

  for (const role of adjacency.keys()) {
    if (!indices.has(role)) {
      strongConnect(role);
    }
  }

  return cycles;
}
