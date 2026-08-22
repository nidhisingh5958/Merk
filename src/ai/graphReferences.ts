import type { AiContext, GraphReference } from './types';

export interface ReferenceCandidate {
  nodeId: string;
  /** The bare, human-readable name a model would plausibly write when
   * talking about this file — e.g. "AuthService" for
   * "src/services/AuthService.ts". */
  label: string;
}

const MAX_REFERENCES = 6;

/**
 * The reliability boundary from task section 10: the model writes plain
 * prose naming files/classes it was told about; this function is the
 * *only* place that turns a name mentioned in that prose into a real
 * graph node id, by looking it up against the candidates Merk already
 * knows are real (never anything the model supplied directly). A name the
 * model invents or mis-spells simply produces no reference — it never
 * becomes a broken or fabricated id.
 */
export function resolveReferences(
  answerText: string,
  candidates: readonly ReferenceCandidate[],
): GraphReference[] {
  const found: { candidate: ReferenceCandidate; index: number }[] = [];
  const seen = new Set<string>();

  for (const candidate of candidates) {
    if (seen.has(candidate.nodeId) || !candidate.label) {
      continue;
    }
    const index = indexOfWholeWord(answerText, candidate.label);
    if (index === -1) {
      continue;
    }
    seen.add(candidate.nodeId);
    found.push({ candidate, index });
  }

  found.sort((a, b) => a.index - b.index);

  const references: GraphReference[] = found
    .slice(0, MAX_REFERENCES)
    .map(({ candidate }): GraphReference => ({
      kind: 'node',
      nodeId: candidate.nodeId,
      label: candidate.label,
    }));

  return references;
}

/** Case-sensitive whole-"word" search (word here meaning not immediately
 * preceded/followed by another identifier character) — deliberately
 * case-sensitive, since class-like names (AuthService) are far more
 * likely to collide with an unrelated common word if matched loosely
 * ("service" the word vs. "Service" the class). */
function indexOfWholeWord(text: string, word: string): number {
  let from = 0;
  while (from <= text.length) {
    const index = text.indexOf(word, from);
    if (index === -1) {
      return -1;
    }
    const before = text[index - 1];
    const after = text[index + word.length];
    const boundaryBefore = before === undefined || !/[A-Za-z0-9_]/.test(before);
    const boundaryAfter = after === undefined || !/[A-Za-z0-9_]/.test(after);
    if (boundaryBefore && boundaryAfter) {
      return index;
    }
    from = index + 1;
  }
  return -1;
}

/** Builds the reference candidate list from an AiContext's own already-
 * resolved entities (selected file + mentioned entities) — deliberately
 * NOT the entire dependency graph: only files Merk already decided were
 * relevant enough to include in the prompt are eligible to become a
 * clickable reference in the answer, which keeps reference resolution
 * consistent with what the model was actually told about. */
export function candidatesFromContext(context: AiContext): ReferenceCandidate[] {
  const neighborhoods = [
    ...(context.selectedFile ? [context.selectedFile] : []),
    ...context.mentionedEntities,
  ];
  return neighborhoods.map((n) => ({ nodeId: n.nodeId, label: labelFromPath(n.path) }));
}

function labelFromPath(filePath: string): string {
  const fileName = filePath.split('/').pop() ?? filePath;
  return fileName.replace(/\.[^.]+$/, '');
}

/** A "Show Path" reference for whatever dependency path contextBuilder.ts
 * already computed for this question — offered unconditionally whenever
 * one was part of the context sent (rather than trying to detect whether
 * the model's prose specifically echoed it), since it was already
 * determined relevant to this exact question. */
export function pathReferenceFromContext(context: AiContext): GraphReference | undefined {
  if (!context.dependencyPath) {
    return undefined;
  }
  const { fromLabel, toLabel, nodeIds } = context.dependencyPath;
  return { kind: 'path', nodeIds, label: `${fromLabel} → ${toLabel}` };
}
