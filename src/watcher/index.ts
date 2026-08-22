/** Public surface of the file-watching subsystem. */
export * from './types';
export { ChangeDebouncer, type ChangeDebouncerOptions } from './ChangeDebouncer';
export { interpretBatch, type InterpretedBatch, type InterpretedChange } from './interpretBatch';
export { isIgnoredPath } from './ignoreRules';
export { WorkspaceWatcher, type WorkspaceWatcherOptions } from './WorkspaceWatcher';
