import type { ArchitectureAnalysis } from '../architecture/types';
import type { DependencyGraph } from '../dependencies/types';
import { findShortestPath } from '../graph/navigation/graphTraversal';
import { searchItems, type SearchableItem } from '../graph/navigation/graphSearch';
import type { ScanResult } from '../scanner/types';
import {
  buildArchitectureSummary,
  buildNodeNeighborhood,
  buildProjectSummary,
  buildTopConnected,
} from './AiContext';
import type { AiContext, AiDependencyPath, AiNodeNeighborhood, AiSourceFile } from './types';

export interface ProjectData {
  scanResult: ScanResult;
  dependencyGraph?: DependencyGraph;
  architectureAnalyses: readonly ArchitectureAnalysis[];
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
  const project = buildProjectSummary(data.scanResult, data.dependencyGraph, data.architectureAnalyses);
  const intents = classifyQuestion(question);

  const selectedFile =
    options.selectedNodeId && data.dependencyGraph
      ? buildNodeNeighborhood(options.selectedNodeId, data.dependencyGraph, data.architectureAnalyses)
      : undefined;

  const mentionedEntities = data.dependencyGraph
    ? resolveMentionedEntities(question, data.dependencyGraph, data.architectureAnalyses, options.selectedNodeId)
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
    intents.has('connectivity') && data.dependencyGraph ? buildTopConnected(data.dependencyGraph) : undefined;

  return {
    project,
    selectedFile,
    mentionedEntities,
    architecture,
    dependencyPath,
    topConnected,
    sourceFiles: options.sourceFiles ?? [],
  };
}

type QuestionIntent = 'architecture' | 'path' | 'connectivity';

const ARCHITECTURE_KEYWORDS =
  /architecture|clean architecture|\bmvc\b|\bmvvm\b|layered|hexagonal|ports?\s*(and|&)\s*adapters?|feature-first|repository.service|\bframework\b|\bconfidence\b|\bevidence\b|\blayer\b|\bpattern\b/i;
const PATH_KEYWORDS = /\bpath\b|relationship|\bconnect(s|ion)?\b|\bflow\b|\bfrom\b.+\bto\b|between .+ and/i;
const CONNECTIVITY_KEYWORDS = /tightly connected|most connected|\bcentral\b|most depended|most important|\bhub\b/i;

export function classifyQuestion(question: string): Set<QuestionIntent> {
  const intents = new Set<QuestionIntent>();
  if (ARCHITECTURE_KEYWORDS.test(question)) intents.add('architecture');
  if (PATH_KEYWORDS.test(question)) intents.add('path');
  if (CONNECTIVITY_KEYWORDS.test(question)) intents.add('connectivity');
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

const ENTITY_TOKEN_PATTERN = /\b[A-Z][a-zA-Z0-9]*(?:[A-Z][a-zA-Z0-9]*)*\b|\b[\w-]+\.(ts|tsx|js|jsx|dart|py)\b/g;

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
): AiNodeNeighborhood[] {
  const candidates = Array.from(new Set(matchEntityTokens(question))).filter((t) => !STOPWORDS.has(t));
  if (candidates.length === 0) {
    return [];
  }

  const searchable: SearchableItem[] = dependencyGraph.nodes.map((n) => ({
    id: n.id,
    label: n.label,
    path: n.path,
    language: n.language,
  }));

  const resolvedIds = new Set<string>();
  const results: AiNodeNeighborhood[] = [];
  for (const token of candidates) {
    if (results.length >= MAX_MENTIONED_ENTITIES) break;
    const matches = searchItems(searchable, token);
    const best = matches[0];
    if (!best || best.score < ENTITY_MATCH_SCORE_THRESHOLD) continue;
    if (best.id === excludeNodeId || resolvedIds.has(best.id)) continue;
    const neighborhood = buildNodeNeighborhood(best.id, dependencyGraph, architectureAnalyses);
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
