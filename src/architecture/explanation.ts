import type { ArchitecturePattern, ConfidenceLevel, Layer } from './types';

/**
 * Deterministic, template-generated prose (task section 13: no LLM — kept
 * local, explainable, and testable). Every sentence is assembled from
 * already-computed facts (which layers were found, whether direction
 * evidence was clean) — nothing here infers anything the rest of the
 * subsystem hasn't already decided.
 */
export function buildExplanation(
  pattern: ArchitecturePattern,
  layers: readonly Layer[],
  confidence: ConfidenceLevel,
  hasCleanDirectionEvidence: boolean,
  hasViolations: boolean,
): string {
  if (pattern === 'mixed-unknown') {
    return 'Merk could not identify a dominant architecture pattern from the available structure and dependencies.';
  }

  const layerNames = layers.map((l) => l.name.toLowerCase());
  const layerList = formatList(layerNames);
  const patternLabel = PATTERN_LABELS[pattern];

  const sentences: string[] = [
    `This project appears to use ${patternLabel}${confidence === 'low' ? ', though the evidence for it is limited' : ''}.`,
  ];

  if (layerNames.length > 0) {
    sentences.push(
      `${capitalize(layerList)} responsibilities are separated into their own directories.`,
    );
  }

  if (hasCleanDirectionEvidence) {
    sentences.push('Most dependencies flow in the expected direction between these layers.');
  } else if (hasViolations) {
    sentences.push(
      'Some dependencies cross layer boundaries in ways that do not match the expected direction — see the warnings below.',
    );
  }

  return sentences.join(' ');
}

const PATTERN_LABELS: Record<ArchitecturePattern, string> = {
  'clean-architecture': 'Clean Architecture',
  mvc: 'MVC',
  mvvm: 'MVVM',
  layered: 'a Layered Architecture',
  'feature-first': 'a Feature-First Architecture',
  hexagonal: 'Hexagonal Architecture (Ports & Adapters)',
  'repository-service': 'a Repository/Service Architecture',
  'mixed-unknown': 'a mixed or unclear architecture',
};

function formatList(items: readonly string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function capitalize(text: string): string {
  return text.length === 0 ? text : text[0].toUpperCase() + text.slice(1);
}
