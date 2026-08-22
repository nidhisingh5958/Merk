import type { DependencyGraph, DependencyNode } from '../dependencies/types';
import type { ProjectRoot } from '../scanner/types';
import {
  ARCHITECTURE_PATTERNS,
  FRAMEWORK_COMPATIBILITY,
  type ArchitecturePatternDefinition,
} from './architecturePatterns';
import {
  computeLayerEdges,
  findBoundaryViolations,
  findLayerCycles,
  mapNodesToLayers,
  scoreDependencyDirection,
  type LayerEdge,
} from './dependencyEvidence';
import { buildExplanation } from './explanation';
import { findFileNamingMatches } from './fileNamingEvidence';
import {
  buildLayerGroups,
  buildLayersFromGroup,
  computeFeatureEncapsulation,
  detectFeatureFirst,
  selectBestGroup,
} from './layerDetection';
import { findLayerDirectories, flattenNodes, ROLE_LABELS } from './layerRoles';
import { clampScore, MINIMUM_CLASSIFIABLE_SCORE, scoreToConfidence } from './scoring';
import type {
  Alternative,
  ArchitectureAnalysis,
  ArchitectureWarning,
  Evidence,
  FrameworkDetectionResult,
  Layer,
} from './types';

const MAX_ALTERNATIVES = 3;
const MIN_FILE_NAMING_MATCHES = 2;

interface Candidate {
  def: ArchitecturePatternDefinition;
  score: number;
  evidence: Evidence[];
  layers: Layer[];
  layerEdges: LayerEdge[];
}

/**
 * The pure architecture-classification engine: given an already-scanned
 * root, an already-analyzed dependency graph (optional — see task section
 * 14, this subsystem never triggers analysis itself), and an
 * already-detected framework, scores every candidate pattern and returns
 * the full ArchitectureAnalysis for the winner.
 *
 * Nothing here does I/O. Every input is data the rest of Merk already
 * computed (WorkspaceScanner's tree, DependencyAnalyzer/IncrementalAnalyzer's
 * graph, detectFramework.ts's result) — see ArchitectureAnalyzer.ts for the
 * orchestration that gathers those and calls this.
 */
export function detectArchitecture(
  root: ProjectRoot,
  dependencyGraph: DependencyGraph | undefined,
  framework: FrameworkDetectionResult,
): ArchitectureAnalysis {
  const matches = findLayerDirectories(root);
  const flatRootNodes = flattenNodes(root);
  const namingMatches = findFileNamingMatches(flatRootNodes);
  const nodesById: ReadonlyMap<string, DependencyNode> = dependencyGraph
    ? new Map(dependencyGraph.nodes.map((n) => [n.id, n]))
    : new Map();

  const candidates: Candidate[] = [];

  for (const def of ARCHITECTURE_PATTERNS) {
    if (def.pattern === 'feature-first') {
      const candidate = scoreFeatureFirst(def, matches, dependencyGraph, nodesById, framework);
      if (candidate) candidates.push(candidate);
      continue;
    }
    const candidate = scoreGenericPattern(
      def,
      matches,
      namingMatches,
      dependencyGraph,
      nodesById,
      framework,
    );
    if (candidate) candidates.push(candidate);
  }

  candidates.sort((a, b) => b.score - a.score);
  const winner = candidates[0];
  const analyzedAt = new Date().toISOString();

  if (!winner || winner.score < MINIMUM_CLASSIFIABLE_SCORE) {
    return {
      rootId: root.id,
      rootName: root.name,
      architecture: 'mixed-unknown',
      confidence: 'low',
      score: winner?.score ?? 0,
      evidence: winner?.evidence ?? [],
      layers: [],
      framework: framework.framework,
      frameworkEvidence: framework.evidence,
      warnings: [],
      alternatives: buildAlternatives(candidates, undefined),
      directionConsistency: undefined,
      explanation: buildExplanation('mixed-unknown', [], 'low', false, false),
      analyzedAt,
    };
  }

  const direction = scoreDependencyDirection(winner.layerEdges, winner.def.order);
  const boundaryWarnings = findBoundaryViolations(winner.layerEdges, winner.def.order);
  const cycleWarnings = findLayerCycles(winner.layerEdges).map((cycle): ArchitectureWarning => ({
    type: 'layer-cycle',
    message: `Potential architectural cycle: ${cycle.map((r) => ROLE_LABELS[r]).join(' -> ')} -> ${ROLE_LABELS[cycle[0]]}.`,
    relatedPaths: [],
    relatedNodeIds: [],
  }));

  const confidence = scoreToConfidence(winner.score);

  return {
    rootId: root.id,
    rootName: root.name,
    architecture: winner.def.pattern,
    confidence,
    score: winner.score,
    evidence: winner.evidence,
    layers: winner.layers,
    framework: framework.framework,
    frameworkEvidence: framework.evidence,
    warnings: [...boundaryWarnings, ...cycleWarnings],
    alternatives: buildAlternatives(candidates, winner.def.pattern),
    directionConsistency:
      winner.def.order && direction.totalRelevant > 0
        ? { matchingEdges: direction.matchingCount, violatingEdges: direction.violatingCount }
        : undefined,
    explanation: buildExplanation(
      winner.def.pattern,
      winner.layers,
      confidence,
      direction.totalRelevant > 0 && direction.violatingCount === 0,
      boundaryWarnings.length > 0,
    ),
    analyzedAt,
  };
}

function scoreGenericPattern(
  def: ArchitecturePatternDefinition,
  matches: ReturnType<typeof findLayerDirectories>,
  namingMatches: ReturnType<typeof findFileNamingMatches>,
  dependencyGraph: DependencyGraph | undefined,
  nodesById: ReadonlyMap<string, DependencyNode>,
  framework: FrameworkDetectionResult,
): Candidate | undefined {
  const groups = buildLayerGroups(matches);
  const group = selectBestGroup(groups, def);
  if (!group) {
    return undefined;
  }

  const layers = buildLayersFromGroup(group, ROLE_LABELS);
  const nodeToLayer = mapNodesToLayers(layers);
  const layerEdges = dependencyGraph
    ? computeLayerEdges(dependencyGraph.edges, nodesById, nodeToLayer)
    : [];

  const evidence: Evidence[] = [];

  const requiredPaths = layers
    .filter((l) => def.requiredRoles.includes(l.role))
    .map((l) => l.paths[0]);
  evidence.push({
    type: 'folder-structure',
    description: `${def.requiredRoles.map((r) => ROLE_LABELS[r]).join('/')} folder separation found`,
    strength: 30,
    relatedPaths: requiredPaths,
    relatedNodeIds: [],
  });

  const optionalFound = def.optionalRoles.filter((role) => group.roles.has(role));
  if (optionalFound.length > 0) {
    evidence.push({
      type: 'folder-structure',
      description: `Optional ${optionalFound.map((r) => ROLE_LABELS[r]).join(', ')} layer(s) also present`,
      strength: 10,
      relatedPaths: optionalFound.map((r) => group.roles.get(r)!.node.path),
      relatedNodeIds: [],
    });
  }

  if (def.order) {
    const direction = scoreDependencyDirection(layerEdges, def.order);
    if (direction.totalRelevant > 0) {
      if (direction.violatingCount === 0) {
        evidence.push({
          type: 'dependency-direction',
          description: 'Dependency direction matches the expected layering',
          strength: 20,
          relatedPaths: [],
          relatedNodeIds: [],
        });
      } else if (direction.matchingCount > direction.violatingCount) {
        evidence.push({
          type: 'dependency-direction',
          description:
            'Dependency direction mostly matches the expected layering, with some exceptions',
          strength: 12,
          relatedPaths: [],
          relatedNodeIds: [],
        });
      }
    }
  }

  const hasRepositoriesRole = matches.some((m) => m.role === 'repositories');
  const dataLikeRolePresent = group.roles.has('data') || def.requiredRoles.includes('repositories');
  if (hasRepositoriesRole && dataLikeRolePresent && def.pattern !== 'repository-service') {
    evidence.push({
      type: 'folder-structure',
      description: 'Repository/data separation present',
      strength: 15,
      relatedPaths: [],
      relatedNodeIds: [],
    });
  }

  const relevantRoles = new Set<string>([...def.requiredRoles, ...def.optionalRoles]);
  const relevantNaming = namingMatches.filter((m) => relevantRoles.has(m.role));
  if (relevantNaming.length >= MIN_FILE_NAMING_MATCHES) {
    evidence.push({
      type: 'file-naming',
      description: `${relevantNaming.length} files follow ${def.displayName}-style naming conventions`,
      strength: 10,
      relatedPaths: relevantNaming.slice(0, 5).map((m) => m.node.path),
      relatedNodeIds: relevantNaming.slice(0, 5).map((m) => m.node.id),
    });
  }

  if (FRAMEWORK_COMPATIBILITY[def.pattern].includes(framework.framework)) {
    evidence.push({
      type: 'framework-convention',
      description: `${framework.framework} project structure is commonly compatible with ${def.displayName}`,
      strength: 10,
      relatedPaths: [],
      relatedNodeIds: [],
    });
  }

  const rawScore = evidence.reduce((sum, e) => sum + e.strength, 0);
  const score = clampScore(Math.min(rawScore, def.baseScoreCap));

  return { def, score, evidence, layers, layerEdges };
}

function scoreFeatureFirst(
  def: ArchitecturePatternDefinition,
  matches: ReturnType<typeof findLayerDirectories>,
  dependencyGraph: DependencyGraph | undefined,
  nodesById: ReadonlyMap<string, DependencyNode>,
  framework: FrameworkDetectionResult,
): Candidate | undefined {
  const featureCandidate = detectFeatureFirst(matches);
  if (!featureCandidate) {
    return undefined;
  }

  const evidence: Evidence[] = [
    {
      type: 'folder-structure',
      description: `${featureCandidate.featuresDirPath} contains ${featureCandidate.qualifyingFeatures.length} feature modules, each with its own internal layering`,
      strength: 40,
      relatedPaths: [featureCandidate.featuresDirPath],
      relatedNodeIds: [],
    },
  ];

  if (dependencyGraph) {
    const encapsulation = computeFeatureEncapsulation(
      featureCandidate,
      dependencyGraph.edges,
      nodesById,
    );
    if (encapsulation !== undefined) {
      const strength = Math.round(20 * encapsulation);
      if (strength > 0) {
        evidence.push({
          type: 'feature-encapsulation',
          description: `${Math.round(encapsulation * 100)}% of dependencies stay within the same feature module`,
          strength,
          relatedPaths: [],
          relatedNodeIds: [],
        });
      }
    }
  }

  if (FRAMEWORK_COMPATIBILITY['feature-first'].includes(framework.framework)) {
    evidence.push({
      type: 'framework-convention',
      description: `${framework.framework} project structure is commonly organized feature-first`,
      strength: 10,
      relatedPaths: [],
      relatedNodeIds: [],
    });
  }

  const rawScore = evidence.reduce((sum, e) => sum + e.strength, 0);
  const score = clampScore(Math.min(rawScore, def.baseScoreCap));
  const nodeToLayer = mapNodesToLayers(featureCandidate.layers);
  const layerEdges = dependencyGraph
    ? computeLayerEdges(dependencyGraph.edges, nodesById, nodeToLayer)
    : [];

  return { def, score, evidence, layers: featureCandidate.layers, layerEdges };
}

function buildAlternatives(
  candidates: readonly Candidate[],
  winnerPattern: string | undefined,
): Alternative[] {
  return candidates
    .filter((c) => c.def.pattern !== winnerPattern && c.score > 0)
    .slice(0, MAX_ALTERNATIVES)
    .map((c) => ({
      architecture: c.def.pattern,
      score: c.score,
      reason: `Scored ${c.score}/100 from folder structure${c.layerEdges.length > 0 ? ', dependency direction,' : ''} and naming evidence — weaker than the selected pattern.`,
    }));
}
