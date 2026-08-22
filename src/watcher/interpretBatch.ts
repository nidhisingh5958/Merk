import type { FileChangeEvent } from './types';

export type InterpretedChange =
  | { kind: 'created'; rootId: string; path: string }
  | { kind: 'changed'; rootId: string; path: string }
  | { kind: 'deleted'; rootId: string; path: string }
  | { kind: 'renamed'; rootId: string; fromPath: string; toPath: string };

export interface InterpretedBatch {
  changes: InterpretedChange[];
  /** Roots where the batch was too ambiguous to interpret incrementally —
   * the caller should perform a controlled full rescan for exactly these
   * roots (and only these; other roots keep their normal incremental
   * changes from the same batch — see the file header). */
  ambiguousRoots: Set<string>;
}

/**
 * VS Code's FileSystemWatcher has no native "renamed" event — a rename
 * always arrives as a separate delete (old path) + create (new path)
 * pair, with no correlation between them. This turns a flushed batch of
 * raw events back into a rename where that inference is safe, and
 * flags a root as ambiguous where it isn't — rather than ever guessing
 * wrong and silently producing an incorrect graph (the task's explicit
 * instruction for the rename case).
 *
 * The rule, applied per workspace root independently (a burst in root A
 * must never affect how root B's events are interpreted): count deletes
 * (D) and creates (C) other than plain 'changed' events.
 *   - D === 0 or C === 0: no ambiguity — every event is independently
 *     well-defined (any number of unrelated creates, or unrelated
 *     deletes, or both if one side is empty).
 *   - D === 1 and C === 1: unambiguous — treat as exactly one rename.
 *   - otherwise (both sides present and not exactly one each): could be
 *     several independent creates/deletes, or a multi-file directory
 *     rename/move — genuinely ambiguous without deeper filesystem
 *     inspection this layer deliberately doesn't attempt. The whole root
 *     is marked for a full rescan instead, and none of its raw events are
 *     translated (the rescan supersedes them).
 */
export function interpretBatch(events: readonly FileChangeEvent[]): InterpretedBatch {
  const byRoot = new Map<string, FileChangeEvent[]>();
  for (const event of events) {
    const list = byRoot.get(event.rootId);
    if (list) {
      list.push(event);
    } else {
      byRoot.set(event.rootId, [event]);
    }
  }

  const changes: InterpretedChange[] = [];
  const ambiguousRoots = new Set<string>();

  for (const [rootId, rootEvents] of byRoot) {
    const deletes = rootEvents.filter((e) => e.type === 'deleted');
    const creates = rootEvents.filter((e) => e.type === 'created');
    const others = rootEvents.filter((e) => e.type === 'changed');

    if (deletes.length === 0 || creates.length === 0) {
      for (const e of rootEvents) {
        changes.push({ kind: e.type, rootId, path: e.path });
      }
      continue;
    }

    if (deletes.length === 1 && creates.length === 1) {
      changes.push({ kind: 'renamed', rootId, fromPath: deletes[0].path, toPath: creates[0].path });
      for (const e of others) {
        changes.push({ kind: 'changed', rootId, path: e.path });
      }
      continue;
    }

    ambiguousRoots.add(rootId);
  }

  return { changes, ambiguousRoots };
}
