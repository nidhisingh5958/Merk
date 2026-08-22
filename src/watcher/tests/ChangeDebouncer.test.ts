import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChangeDebouncer } from '../ChangeDebouncer';
import type { FileChangeEvent } from '../types';

function event(type: FileChangeEvent['type'], path: string, rootId = 'root'): FileChangeEvent {
  return { type, path, rootId };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ChangeDebouncer — event coalescing', () => {
  it('flushes nothing until the debounce window elapses', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('changed', 'a.ts'));
    vi.advanceTimersByTime(299);

    expect(onFlush).not.toHaveBeenCalled();
  });

  it('coalesces repeated changes to the same file into one event', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('changed', 'a.ts'));
    vi.advanceTimersByTime(100);
    debouncer.push(event('changed', 'a.ts'));
    vi.advanceTimersByTime(100);
    debouncer.push(event('changed', 'a.ts'));
    vi.advanceTimersByTime(300);

    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledWith([event('changed', 'a.ts')]);
  });

  it('collapses a delete immediately followed by a create for the same path into one "changed"', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('deleted', 'a.ts'));
    debouncer.push(event('created', 'a.ts'));
    vi.advanceTimersByTime(300);

    expect(onFlush).toHaveBeenCalledWith([event('changed', 'a.ts')]);
  });

  it('collapses a create immediately followed by a delete for the same path into one "changed"', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('created', 'a.ts'));
    debouncer.push(event('deleted', 'a.ts'));
    vi.advanceTimersByTime(300);

    expect(onFlush).toHaveBeenCalledWith([event('changed', 'a.ts')]);
  });

  it('batches unrelated files together into a single flush', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('created', 'a.ts'));
    debouncer.push(event('changed', 'b.ts'));
    debouncer.push(event('deleted', 'c.ts'));
    vi.advanceTimersByTime(300);

    expect(onFlush).toHaveBeenCalledTimes(1);
    const [batch] = onFlush.mock.calls[0] as [FileChangeEvent[]];
    expect(batch).toHaveLength(3);
  });

  it('keeps files in different roots as separate entries even with the same relative path', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('changed', 'a.ts', 'root-1'));
    debouncer.push(event('changed', 'a.ts', 'root-2'));
    vi.advanceTimersByTime(300);

    const [batch] = onFlush.mock.calls[0] as [FileChangeEvent[]];
    expect(batch).toHaveLength(2);
  });

  it('resets the window on each new event (true debounce, not a fixed interval)', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('changed', 'a.ts'));
    vi.advanceTimersByTime(250);
    debouncer.push(event('changed', 'b.ts'));
    vi.advanceTimersByTime(250); // 500ms total, but only 250ms since the last push

    expect(onFlush).not.toHaveBeenCalled();

    vi.advanceTimersByTime(50);
    expect(onFlush).toHaveBeenCalledTimes(1);
  });
});

describe('ChangeDebouncer — disposal', () => {
  it('cancels a pending flush and emits nothing after dispose', () => {
    const onFlush = vi.fn();
    const debouncer = new ChangeDebouncer(onFlush, { debounceMs: 300 });

    debouncer.push(event('changed', 'a.ts'));
    debouncer.dispose();
    vi.advanceTimersByTime(1000);

    expect(onFlush).not.toHaveBeenCalled();
  });
});
