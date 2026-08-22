import { isLikelySecretFile } from './secretFileFilter';
import type { AiFileRef, AiNodeNeighborhood, AiSourceFile } from './types';

/**
 * Source-code context assembly (task sections 13/14) — entirely opt-in,
 * never automatic. This module only ever decides *which* already-known
 * files are eligible and how much of their *already-read* content fits
 * within the size budget; it never reads a file itself (that needs
 * `vscode.workspace.fs`, which stays in GraphViewPanel — see
 * resolveSourceFileTargets's doc comment).
 *
 * Scope is deliberately narrow rather than a full multi-file picker UI:
 * "explicitly select relevant source files" is satisfied here by scoping
 * automatically to the selected file plus its immediate dependency
 * neighbors (never the whole repository), combined with the toggle itself
 * being an explicit user action and the UI showing exactly which paths
 * were sent (see AskMerkPanel.tsx) — the user always knows what went out
 * before/when it does.
 */

export const MAX_SOURCE_FILES = 4;
export const MAX_CHARS_PER_FILE = 4000;
export const MAX_TOTAL_SOURCE_CHARS = 12000;

/**
 * Which files are *eligible* to be read as source context: the selected
 * file itself plus its direct incoming/outgoing dependencies, capped at
 * MAX_SOURCE_FILES and with anything secret-shaped excluded before it's
 * ever handed to a file reader — the exclusion happens here, at
 * selection time, not just as a post-hoc filter after reading.
 */
export function resolveSourceFileTargets(
  neighborhood: AiNodeNeighborhood | undefined,
): AiFileRef[] {
  if (!neighborhood) {
    return [];
  }
  const candidates: AiFileRef[] = [
    { nodeId: neighborhood.nodeId, path: neighborhood.path },
    ...neighborhood.incoming,
    ...neighborhood.outgoing,
  ];

  const seen = new Set<string>();
  const targets: AiFileRef[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.nodeId)) {
      continue;
    }
    const fileName = candidate.path.split('/').pop() ?? candidate.path;
    if (isLikelySecretFile(fileName)) {
      continue;
    }
    seen.add(candidate.nodeId);
    targets.push(candidate);
    if (targets.length >= MAX_SOURCE_FILES) {
      break;
    }
  }
  return targets;
}

/**
 * Caps already-read file content to the total/per-file size budget,
 * re-applying the secret-filename check as defense in depth (in case a
 * caller ever passes files that skipped resolveSourceFileTargets). Files
 * are processed in order and dropped entirely once the total budget is
 * exhausted, rather than shrinking every file evenly — the first files
 * (selected file, then its direct neighbors) are the ones most likely to
 * matter for the question being asked.
 */
export function truncateSourceFiles(
  files: readonly { path: string; content: string }[],
): AiSourceFile[] {
  const result: AiSourceFile[] = [];
  let totalUsed = 0;

  for (const file of files) {
    const fileName = file.path.split('/').pop() ?? file.path;
    if (isLikelySecretFile(fileName)) {
      continue;
    }
    const remainingBudget = MAX_TOTAL_SOURCE_CHARS - totalUsed;
    if (remainingBudget <= 0) {
      break;
    }
    const cap = Math.min(MAX_CHARS_PER_FILE, remainingBudget);
    const truncated = file.content.length > cap;
    const content = truncated ? file.content.slice(0, cap) : file.content;
    totalUsed += content.length;
    result.push({ path: file.path, content, truncated });
  }

  return result;
}
