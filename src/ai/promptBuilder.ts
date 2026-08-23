import type { AiChatMessage } from './AiProvider';
import type { AiContext, AiHealthSummary, AiNodeNeighborhood } from './types';

/**
 * The system prompt (task section 6) — every rule here maps directly to a
 * task requirement: only the supplied context is a source of facts,
 * inference must be distinguishable from fact, insufficient context must
 * be said outright, and the model must never claim to have executed code
 * or read source it wasn't explicitly given.
 */
export const SYSTEM_PROMPT = `You are Merk's codebase assistant, built into a VS Code extension that visualizes project structure, dependencies, and architecture.

Rules:
- Use only the project context supplied below the question. Do not invent files, classes, dependencies, or relationships that are not present in it.
- Clearly distinguish facts stated in the supplied context from your own inference or reasoning — say when you are inferring rather than stating something the context confirmed.
- If the supplied context is insufficient to answer confidently, say so directly rather than guessing.
- You have not executed any code, run any command, or observed runtime behavior. Never claim otherwise.
- You have not read this project's source code unless a "Source files" section is included below. Never claim to have read source code beyond what was explicitly given.
- Be concise and developer-oriented: a short summary first, then specifics. Use short structured sections (e.g. "Summary:", "Flow:", "Relevant files:", "Confidence:") when they make an answer clearer, but do not force every answer into that shape — a one- or two-sentence answer is fine when that's all the question needs.`;

/**
 * Builds the full message list to send a provider: system prompt, prior
 * conversation turns (task section 20's session-scoped history), then the
 * new question with its structured context attached. Deterministic —
 * given the same inputs this always produces the same messages, which is
 * what keeps it unit-testable without a real model in the loop.
 */
export function buildPrompt(
  question: string,
  context: AiContext,
  history: readonly AiChatMessage[],
): AiChatMessage[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history,
    { role: 'user', content: `${formatContext(context)}\n\nQuestion: ${question}` },
  ];
}

export function formatContext(context: AiContext): string {
  const sections: string[] = [];

  sections.push(
    [
      `Project: ${context.project.name}`,
      `Framework: ${context.project.framework}`,
      `Architecture: ${context.project.architecture}`,
      `Files: ${context.project.fileCount}`,
      `Dependencies: ${context.project.dependencyCount}`,
    ].join('\n'),
  );

  if (context.selectedFile) {
    sections.push(`Selected file:\n${formatNeighborhood(context.selectedFile)}`);
  }

  for (const entity of context.mentionedEntities) {
    sections.push(`Mentioned file (resolved from the question):\n${formatNeighborhood(entity)}`);
  }

  if (context.architecture) {
    const a = context.architecture;
    const lines = [
      `Architecture analysis:`,
      `  Pattern: ${a.architecture}`,
      `  Confidence: ${a.confidence} (${a.score}/100)`,
      `  Framework: ${a.framework}`,
      `  Layers: ${a.layers.map((l) => `${l.name}(${l.fileCount} files)`).join(', ') || '(none)'}`,
      `  Evidence:`,
      ...a.evidence.map((e) => `    - ${e.description} (+${e.strength})`),
      `  Warnings: ${a.warnings.length === 0 ? '(none)' : a.warnings.map((w) => w.message).join(' | ')}`,
      `  Alternatives: ${a.alternatives.map((alt) => `${alt.architecture}(${alt.score})`).join(', ') || '(none)'}`,
    ];
    sections.push(lines.join('\n'));
  }

  if (context.dependencyPath) {
    const p = context.dependencyPath;
    sections.push(`Dependency path: ${p.pathLabels.join(' -> ')}`);
  }

  if (context.topConnected && context.topConnected.length > 0) {
    const lines = [
      'Most connected files:',
      ...context.topConnected.map((s) => `  - ${s.path} (degree ${s.degree})`),
    ];
    sections.push(lines.join('\n'));
  }

  if (context.health) {
    sections.push(formatHealth(context.health));
  }

  if (context.sourceFiles.length > 0) {
    const lines = [
      'Source files (explicitly included by the user — treat as ground truth for these files only):',
      ...context.sourceFiles.map(
        (f) => `--- ${f.path}${f.truncated ? ' (truncated)' : ''} ---\n${f.content}`,
      ),
    ];
    sections.push(lines.join('\n\n'));
  }

  return sections.join('\n\n');
}

function formatNeighborhood(neighborhood: AiNodeNeighborhood): string {
  const lines = [`  Path: ${neighborhood.path}`];
  if (neighborhood.language) lines.push(`  Language: ${neighborhood.language}`);
  if (neighborhood.layer) lines.push(`  Layer: ${neighborhood.layer}`);
  lines.push(`  Incoming: ${neighborhood.incoming.map((r) => r.path).join(', ') || '(none)'}`);
  lines.push(`  Outgoing: ${neighborhood.outgoing.map((r) => r.path).join(', ') || '(none)'}`);
  if (neighborhood.hotspot) {
    lines.push(
      `  Hotspot: ${neighborhood.hotspot.level} (${neighborhood.hotspot.score}/100) — ${neighborhood.hotspot.reasons.join(', ')}`,
    );
  }
  if (neighborhood.isIsolated) {
    lines.push('  Potentially isolated: no detected incoming or outgoing dependencies.');
  }
  return lines.join('\n');
}

function formatHealth(health: AiHealthSummary): string {
  const lines = [
    'Codebase health:',
    `  Structural health: ${health.structuralHealthScore}/100 (heuristic, not a quality judgment)`,
    `  Circular dependencies: ${health.circularDependencyCount}`,
    `  Isolated files: ${health.isolatedFileCount}`,
    `  High-coupling files: ${health.highCouplingFileCount}`,
  ];
  if (health.architectureDirectionScore !== undefined) {
    lines.push(`  Architecture direction score: ${health.architectureDirectionScore}/100`);
  }
  if (health.boundaryViolationCount !== undefined) {
    lines.push(`  Architecture boundary violations: ${health.boundaryViolationCount}`);
  }
  if (health.topHotspots.length > 0) {
    lines.push('  Top hotspots:');
    for (const h of health.topHotspots) {
      lines.push(
        `    - ${h.path}: ${h.level} (${h.score}/100, ${h.incomingDegree} incoming, ${h.outgoingDegree} outgoing)`,
      );
    }
  }
  return lines.join('\n');
}
