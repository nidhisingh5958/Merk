import type { DependencyEdge, DependencyNode } from '../dependencies/types';
import type { ArchitecturePatternDefinition } from './architecturePatterns';
import {
  flattenNodes,
  groupByParent,
  LAYER_ROLE_ALIASES,
  type LayerDirectoryMatch,
} from './layerRoles';
import type { Layer, LayerRole } from './types';

/** One sibling group of layer-role directories sharing a parent — e.g.
 * `lib/presentation`, `lib/domain`, `lib/data` all sharing parent `lib`.
 * See layerRoles.ts's groupByParent for why shared parentage is the
 * grouping key: it's the structural signal that these directories were
 * designed together as one layering, rather than coincidentally
 * same-named directories in unrelated parts of the tree. */
export interface LayerGroup {
  parentPath: string;
  depth: number;
  roles: ReadonlyMap<LayerRole, LayerDirectoryMatch>;
}

export function buildLayerGroups(matches: readonly LayerDirectoryMatch[]): LayerGroup[] {
  const byParent = groupByParent(matches);
  const groups: LayerGroup[] = [];
  for (const [parentPath, group] of byParent) {
    const roles = new Map<LayerRole, LayerDirectoryMatch>();
    for (const match of group) {
      // If the same role appears twice under one parent (unusual), keep
      // the first — deterministic and simple; not worth a tie-break rule
      // for a case this rare.
      if (!roles.has(match.role)) {
        roles.set(match.role, match);
      }
    }
    groups.push({ parentPath, depth: group[0].depth, roles });
  }
  return groups;
}

/**
 * Picks the strongest LayerGroup for a pattern: it must contain every
 * required role, and among groups that qualify, the shallowest one wins
 * (closer to the workspace root reads as a more deliberate, project-wide
 * layering than one that happens to recur deep in an unrelated subtree).
 * Ties broken by whichever group also has more of the pattern's optional
 * roles present.
 */
export function selectBestGroup(
  groups: readonly LayerGroup[],
  def: ArchitecturePatternDefinition,
): LayerGroup | undefined {
  const qualifying = groups.filter((group) =>
    def.requiredRoles.every((role) => group.roles.has(role)),
  );
  if (qualifying.length === 0) {
    return undefined;
  }
  qualifying.sort((a, b) => {
    if (a.depth !== b.depth) {
      return a.depth - b.depth;
    }
    const aOptional = def.optionalRoles.filter((role) => a.roles.has(role)).length;
    const bOptional = def.optionalRoles.filter((role) => b.roles.has(role)).length;
    return bOptional - aOptional;
  });
  return qualifying[0];
}

/** Turns a chosen LayerGroup into the Layer[] the rest of the analysis
 * (dependency-direction scoring, the UI's layer list, graph highlighting)
 * consumes — one Layer per role present in the group, `nodeIds` covering
 * the role directory itself and every real descendant node beneath it. */
export function buildLayersFromGroup(
  group: LayerGroup,
  roleLabels: Readonly<Record<LayerRole, string>>,
): Layer[] {
  const layers: Layer[] = [];
  for (const [role, match] of group.roles) {
    const nodes = flattenNodes(match.node);
    layers.push({
      name: roleLabels[role],
      role,
      paths: [match.node.path],
      nodeIds: nodes.map((n) => n.id),
    });
  }
  return layers;
}

export interface FeatureFirstCandidate {
  featuresDirPath: string;
  /** Each top-level child of the features/modules directory that itself
   * contains at least two recognizable layer-role subdirectories — the
   * signal that distinguishes "this is feature-first" from "there's just
   * a folder named features/ with unrelated contents." */
  qualifyingFeatures: { name: string; path: string; nodeId: string; roleCount: number }[];
  layers: Layer[];
}

const FEATURE_SUBSTRUCTURE_ROLES: readonly LayerRole[] = [
  'presentation',
  'domain',
  'data',
  'models',
  'views',
  'viewmodels',
  'controllers',
  'services',
];

/**
 * Feature-first detection is structurally different from every other
 * pattern here: instead of one sibling group of layer directories, it's a
 * `features/`(or `modules/`) directory whose *children* are themselves
 * mini-layered modules (task section 2: "each feature contains its own
 * presentation/domain/data or similar substructure"). Picks the shallowest
 * `features`/`modules` match, one Layer per qualifying feature.
 */
export function detectFeatureFirst(
  matches: readonly LayerDirectoryMatch[],
): FeatureFirstCandidate | undefined {
  const featureDirMatches = matches
    .filter((m) => m.role === 'features')
    .sort((a, b) => a.depth - b.depth);
  if (featureDirMatches.length === 0) {
    return undefined;
  }
  const featuresDir = featureDirMatches[0].node;

  const qualifyingFeatures: FeatureFirstCandidate['qualifyingFeatures'] = [];
  const layers: Layer[] = [];

  for (const child of featuresDir.children ?? []) {
    if (child.type !== 'directory') {
      continue;
    }
    const grandchildRoles = new Set<LayerRole>();
    for (const grandchild of child.children ?? []) {
      if (grandchild.type !== 'directory') {
        continue;
      }
      const name = grandchild.name.toLowerCase();
      for (const role of FEATURE_SUBSTRUCTURE_ROLES) {
        // Reuses the same alias check as layerRoles.ts's global scan, but
        // scoped to this one feature's immediate children.
        if (roleMatchesName(role, name)) {
          grandchildRoles.add(role);
        }
      }
    }
    if (grandchildRoles.size >= 2) {
      qualifyingFeatures.push({
        name: child.name,
        path: child.path,
        nodeId: child.id,
        roleCount: grandchildRoles.size,
      });
      layers.push({
        name: child.name,
        role: 'features',
        paths: [child.path],
        nodeIds: flattenNodes(child).map((n) => n.id),
      });
    }
  }

  if (qualifyingFeatures.length < 2) {
    return undefined; // need at least two feature modules to call this "feature-first"
  }

  return { featuresDirPath: featuresDir.path, qualifyingFeatures, layers };
}

function roleMatchesName(role: LayerRole, lowerName: string): boolean {
  return LAYER_ROLE_ALIASES[role].includes(lowerName);
}

/** Fraction of dependency edges that stay within the same feature module,
 * among edges where at least one endpoint belongs to a qualifying feature
 * — the "feature encapsulation" evidence (task section 4's dependency-
 * relationship evidence, applied to feature-first's defining property:
 * features should be more self-contained than cross-cutting). Returns
 * undefined when there's no dependency-graph evidence to measure at all,
 * so the caller can skip this evidence item rather than scoring a 0%. */
export function computeFeatureEncapsulation(
  candidate: FeatureFirstCandidate,
  edges: readonly DependencyEdge[],
  nodesById: ReadonlyMap<string, DependencyNode>,
): number | undefined {
  const nodeToFeaturePath = new Map<string, string>();
  for (const layer of candidate.layers) {
    for (const nodeId of layer.nodeIds) {
      nodeToFeaturePath.set(nodeId, layer.paths[0]);
    }
  }

  let within = 0;
  let cross = 0;
  for (const edge of edges) {
    if (!nodesById.has(edge.source) || !nodesById.has(edge.target)) {
      continue;
    }
    const sourceFeature = nodeToFeaturePath.get(edge.source);
    const targetFeature = nodeToFeaturePath.get(edge.target);
    if (!sourceFeature || !targetFeature) {
      continue;
    }
    if (sourceFeature === targetFeature) {
      within++;
    } else {
      cross++;
    }
  }

  const total = within + cross;
  return total === 0 ? undefined : within / total;
}
