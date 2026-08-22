import type { FileChangeEvent, FileChangeType } from './types';

export interface ChangeDebouncerOptions {
  /** Quiet-period length in milliseconds before a batch flushes. */
  debounceMs?: number;
}

const DEFAULT_DEBOUNCE_MS = 300;

/**
 * Coalesces bursts of raw filesystem events into one flushed batch after a
 * quiet period — editors and OS-level save mechanisms routinely fire
 * several raw events for what a user experiences as a single save (e.g. a
 * change event twice, or a delete+create pair for an atomic "write to a
 * temp file, then rename over the original"). Flushing a *batch* (rather
 * than debouncing each path independently) is what lets a higher layer
 * recognize cross-path patterns like a rename (interpretBatch.ts) — a
 * per-path debouncer could never see a delete on one path and a create on
 * another as related.
 *
 * No `vscode` dependency: takes and emits plain FileChangeEvent objects,
 * so it's directly unit-testable with fake timers instead of a real
 * filesystem — see WorkspaceWatcher.ts for the thin adapter that feeds it
 * real events.
 */
export class ChangeDebouncer {
  private readonly debounceMs: number;
  private readonly onFlush: (events: readonly FileChangeEvent[]) => void;
  private readonly batch = new Map<string, FileChangeEvent>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    onFlush: (events: readonly FileChangeEvent[]) => void,
    options: ChangeDebouncerOptions = {},
  ) {
    this.onFlush = onFlush;
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  }

  push(event: FileChangeEvent): void {
    const key = `${event.rootId}:${event.path}`;
    const existing = this.batch.get(key);

    if (existing) {
      // A delete immediately followed by a create for the *same* path (or
      // vice versa) within the window is very likely one atomic "replace"
      // save, not two real events — collapse it to a single 'changed'
      // rather than reporting a spurious delete+create for a file that
      // never actually stopped existing from the user's point of view.
      const coalescedType: FileChangeType =
        (existing.type === 'deleted' && event.type === 'created') ||
        (existing.type === 'created' && event.type === 'deleted')
          ? 'changed'
          : event.type;
      this.batch.set(key, { ...event, type: coalescedType });
    } else {
      this.batch.set(key, event);
    }

    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => this.flush(), this.debounceMs);
  }

  private flush(): void {
    this.timer = undefined;
    if (this.batch.size === 0) {
      return;
    }
    const events = Array.from(this.batch.values());
    this.batch.clear();
    this.onFlush(events);
  }

  /** Cancels whatever is pending without flushing it. */
  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    this.batch.clear();
  }
}
