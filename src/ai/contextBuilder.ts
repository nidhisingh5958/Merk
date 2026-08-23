import type { ArchitectureAnalysis } from '../architecture/types';
import type { DependencyGraph, DependencyNode } from '../dependencies/types';
import { findShortestPath } from '../graph/navigation/graphTraversal';
import {
  searchItems,
  type SearchableItem,
  type SearchMatch,
} from '../graph/navigation/graphSearch';
import type { HealthAnalysis } from '../health/types';
import type { ScanResult } from '../scanner/types';
import {
  buildArchitectureSummary,
  buildHealthSummary,
  buildNodeNeighborhood,
  buildProjectSummary,
  buildTopConnected,
} from './AiContext';
import type { AiContext, AiDependencyPath, AiNodeNeighborhood, AiSourceFile } from './types';

export interface ProjectData {
  scanResult: ScanResult;
  dependencyGraph?: DependencyGraph;
  architectureAnalyses: readonly ArchitectureAnalysis[];
  /** Part 10 — HealthAnalysis per root, same "already computed, never
   * recalculated here" contract as architectureAnalyses (task section 16:
   * "Ask Merk should receive deterministic health metrics rather than
   * calculating them itself"). Defaults to an empty array so existing
   * callers (and Part 9's tests) don't need updating. */
  healthAnalyses?: readonly HealthAnalysis[];
}

export interface BuildContextOptions {
  /** The node currently selected in the graph, if any (task section 9). */
  selectedNodeId?: string;
  /** Already-read, already-filtered file content — see sourceContext.ts.
   * This function never reads a file itself. */
  sourceFiles?: readonly AiSourceFile[];
}

const MAX_MENTIONED_ENTITIES = 4;
const ENTITY_MATCH_SCORE_THRESHOLD = 60; // searchItems' prefix/exact tier — excludes weak fuzzy guesses

/**
 * Question-relevance selection (task section 5): decides which pieces of
 * Merk's already-computed project intelligence are worth attaching for a
 * given question, rather than always sending everything. No vector search
 * or embeddings — just keyword classification plus the same entity-name
 * search (graphSearch.ts) the graph UI's own search box already uses.
 */
export function buildContext(
  question: string,
  data: ProjectData,
  options: BuildContextOptions = {},
): AiContext {
  const project = buildProjectSummary(
    data.scanResult,
    data.dependencyGraph,
    data.architectureAnalyses,
  );
  const intents = classifyQuestion(question);

  const healthAnalyses = data.healthAnalyses ?? [];

  const selectedFile =
    options.selectedNodeId && data.dependencyGraph
      ? buildNodeNeighborhood(
          options.selectedNodeId,
          data.dependencyGraph,
          data.architectureAnalyses,
          healthAnalyses,
        )
      : undefined;

  const mentionedEntities = data.dependencyGraph
    ? resolveMentionedEntities(
        question,
        data.dependencyGraph,
        data.architectureAnalyses,
        options.selectedNodeId,
        healthAnalyses,
      )
    : [];

  const architecture =
    (intents.has('architecture') || (!selectedFile && mentionedEntities.length === 0)) &&
    data.architectureAnalyses.length > 0
      ? buildArchitectureSummary(data.architectureAnalyses[0])
      : undefined;

  const dependencyPath = data.dependencyGraph
    ? buildDependencyPathIfRelevant(intents, selectedFile, mentionedEntities, data.dependencyGraph)
    : undefined;

  const topConnected =
    intents.has('connectivity') && data.dependencyGraph
      ? buildTopConnected(data.dependencyGraph)
      : undefined;

  const health =
    (intents.has('health') || (!selectedFile && mentionedEntities.length === 0)) &&
    healthAnalyses.length > 0
      ? buildHealthSummary(healthAnalyses[0])
      : undefined;

  return {
    project,
    selectedFile,
    mentionedEntities,
    architecture,
    dependencyPath,
    topConnected,
    health,
    sourceFiles: options.sourceFiles ?? [],
  };
}

type QuestionIntent = 'architecture' | 'path' | 'connectivity' | 'health';

const ARCHITECTURE_KEYWORDS =
  /architecture|clean architecture|\bmvc\b|\bmvvm\b|layered|hexagonal|ports?\s*(and|&)\s*adapters?|feature-first|repository.service|\bframework\b|\bconfidence\b|\bevidence\b|\blayer\b|\bpattern\b/i;
const PATH_KEYWORDS =
  /\bpath\b|relationship|\bconnect(s|ion)?\b|\bflow\b|\bfrom\b.+\bto\b|between .+ and/i;
const CONNECTIVITY_KEYWORDS =
  /tightly connected|most connected|\bcentral\b|most depended|most important|\bhub\b/i;
/** Part 10 (task section 16): "biggest hotspots," "most coupled,"
 * "circular dependencies," "why is X considered a hotspot," "structural
 * health/risk." */
const HEALTH_KEYWORDS =
  /\bhotspot|\bcoupl(ed|ing)\b|circular|\bisolated\b|structural health|\bhealth\b|\brisk(s|y)?\b|\borphan/i;

export function classifyQuestion(question: string): Set<QuestionIntent> {
  const intents = new Set<QuestionIntent>();
  if (ARCHITECTURE_KEYWORDS.test(question)) intents.add('architecture');
  if (PATH_KEYWORDS.test(question)) intents.add('path');
  if (CONNECTIVITY_KEYWORDS.test(question)) intents.add('connectivity');
  if (HEALTH_KEYWORDS.test(question)) intents.add('health');
  return intents;
}

// Common sentence-starter/question words that are also valid PascalCase-
// looking tokens at the start of a sentence — excluded so "What depends
// on AuthService?" doesn't try to resolve "What" as an entity.
const STOPWORDS = new Set([
  'What',
  'How',
  'Where',
  'Why',
  'Which',
  'Who',
  'Show',
  'Explain',
  'Does',
  'This',
  'The',
  'Merk',
  'Ask',
]);

const ENTITY_TOKEN_PATTERN =
  /\b[A-Z][a-zA-Z0-9]*(?:[A-Z][a-zA-Z0-9]*)*\b|\b[\w-]+\.(ts|tsx|js|jsx|dart|py)\b/g;

/** Extracts candidate entity names from the question text (PascalCase-ish
 * identifiers, or filename-looking tokens) and resolves each against the
 * dependency graph via the same search used by the graph UI's search box
 * (graphSearch.ts) — reused rather than a second matching implementation.
 * Only prefix/exact-tier matches are kept (ENTITY_MATCH_SCORE_THRESHOLD),
 * so a question mentioning an unrelated capitalized word doesn't drag in
 * an unrelated file. */
export function resolveMentionedEntities(
  question: string,
  dependencyGraph: DependencyGraph,
  architectureAnalyses: readonly ArchitectureAnalysis[],
  excludeNodeId?: string,
  healthAnalyses: readonly HealthAnalysis[] = [],
): AiNodeNeighborhood[] {
  const candidates = Array.from(new Set(matchEntityTokens(question))).filter(
    (t) => !STOPWORDS.has(t),
  );
  if (candidates.length === 0) {
    return [];
  }

  const searchable: SearchableItem[] = dependencyGraph.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    path: n.path,
    language: n.language,
  }));

  const referencePath = dependencyGraph.nodes.find((n) => n.id === excludeNodeId)?.path;
  const nodesById = new Map(dependencyGraph.nodes.map((n) => [n.id, n]));

  const resolvedIds = new Set<string>();
  const results: AiNodeNeighborhood[] = [];
  for (const token of candidates) {
    if (results.length >= MAX_MENTIONED_ENTITIES) break;
    const matches = searchItems(searchable, token);
    const best = pickBestMatch(matches, nodesById, referencePath);
    if (!best || best.score < ENTITY_MATCH_SCORE_THRESHOLD) continue;
    if (best.id === excludeNodeId || resolvedIds.has(best.id)) continue;
    const neighborhood = buildNodeNeighborhood(
      best.id,
      dependencyGraph,
      architectureAnalyses,
      healthAnalyses,
    );
    if (neighborhood) {
      resolvedIds.add(best.id);
      results.push(neighborhood);
    }
  }
  return results;
}

function matchEntityTokens(question: string): string[] {
  const matches = question.match(ENTITY_TOKEN_PATTERN);
  return matches ?? [];
}

/**
 * Disambiguates same-named matches (task section 23's "resolve duplicate
 * names using path/context" — e.g. two files both plausibly named
 * "index.ts"): among every match tied for the top score, prefers whichever
 * one's directory is closest to the currently-selected file's directory,
 * rather than an arbitrary array-order tie-break. Falls back to the
 * first-listed tied match when there's no selection to disambiguate
 * against, which is still deterministic.
 */
function pickBestMatch(
  matches: readonly SearchMatch[],
  nodesById: ReadonlyMap<string, DependencyNode>,
  referencePath: string | undefined,
): SearchMatch | undefined {
  if (matches.length === 0) {
    return undefined;
  }
  const topScore = matches[0].score;
  const tied = matches.filter((m) => m.score === topScore);
  if (tied.length === 1 || !referencePath) {
    return tied[0];
  }
  const referenceDir = referencePath.split('/').slice(0, -1);
  let best = tied[0];
  let bestOverlap = -1;
  for (const match of tied) {
    const path = nodesById.get(match.id)?.path;
    if (!path) continue;
    const overlap = commonPrefixLength(referenceDir, path.split('/').slice(0, -1));
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      best = match;
    }
  }
  return best;
}

function commonPrefixLength(a: readonly string[], b: readonly string[]): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Computes a concrete dependency path via the same BFS shortest-path
 * traversal the Dependency graph's "Find Path" feature uses (task section
 * 5's "explain the relationship between X and Y" / "show me the path"
 * examples) — Merk computes the actual path deterministically; the model
 * only ever explains it in prose, never invents or recomputes it. */
function buildDependencyPathIfRelevant(
  intents: ReadonlySet<QuestionIntent>,
  selectedFile: AiNodeNeighborhood | undefined,
  mentionedEntities: readonly AiNodeNeighborhood[],
  dependencyGraph: DependencyGraph,
): AiDependencyPath | undefined {
  if (!intents.has('path')) {
    return undefined;
  }
  const endpoints = [...(selectedFile ? [selectedFile] : []), ...mentionedEntities];
  if (endpoints.length < 2) {
    return undefined;
  }
  const [from, to] = endpoints;
  const nodesById = new Map(dependencyGraph.nodes.map((n) => [n.id, n]));
  const forward = findShortestPath(from.nodeId, to.nodeId, dependencyGraph.edges);
  const path = forward ?? findShortestPath(to.nodeId, from.nodeId, dependencyGraph.edges);
  if (!path) {
    return undefined;
  }
  return {
    fromLabel: nodesById.get(path[0])?.label ?? path[0],
    toLabel: nodesById.get(path[path.length - 1])?.label ?? path[path.length - 1],
    nodeIds: path,
    pathLabels: path.map((id) => nodesById.get(id)?.label ?? id),
  };
}
