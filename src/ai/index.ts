/** Public surface of the AI-assistant subsystem. */
export * from './types';
export * from './AiProvider';
export { AiAssistant, type AskOptions, type AskResult } from './AiAssistant';
export {
  buildContext,
  classifyQuestion,
  resolveMentionedEntities,
  type ProjectData,
  type BuildContextOptions,
} from './contextBuilder';
export { buildPrompt, formatContext, SYSTEM_PROMPT } from './promptBuilder';
export {
  resolveReferences,
  candidatesFromContext,
  pathReferenceFromContext,
} from './graphReferences';
export { isLikelySecretFile } from './secretFileFilter';
export {
  resolveSourceFileTargets,
  truncateSourceFiles,
  MAX_SOURCE_FILES,
  MAX_CHARS_PER_FILE,
  MAX_TOTAL_SOURCE_CHARS,
} from './sourceContext';
export {
  buildProjectSummary,
  buildNodeNeighborhood,
  buildArchitectureSummary,
  buildTopConnected,
  findLayerForNode,
} from './AiContext';
