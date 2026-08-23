import type {
  DependencyGraph,
  DependencyNode,
  SupportedLanguage,
} from '../../../dependencies/types';
import { NodeHealthSection } from '../insights/NodeHealthSection';
import type { NodeHealthInfo } from '../../utils/healthLookup';
import { postMessageToHost } from '../../vscodeApi';

interface DependencyNodeDetailsProps {
  graph: DependencyGraph;
  node: DependencyNode;
  onClose: () => void;
  /** "Show incoming/outgoing/both dependencies" (task section 3) — set
   * the focus direction; DependencyGraphView owns actually applying it. */
  onShowIncoming: () => void;
  onShowOutgoing: () => void;
  onShowBoth: () => void;
  /** "Ask Merk about this file" (Part 9, task section 9). */
  onAskMerk: () => void;
  /** Part 10's per-file health data (task section 12). */
  healthInfo: NodeHealthInfo | undefined;
}

const LANGUAGE_NAMES: Record<SupportedLanguage, string> = {
  typescript: 'TypeScript',
  javascript: 'JavaScript',
  dart: 'Dart',
  python: 'Python',
};

/** Selected-file info panel for dependency mode: imports, imported-by,
 * unresolved imports, and language — no dependency-parsing detail beyond
 * that (no symbol-level info; out of scope for this phase). */
export function DependencyNodeDetails({
  graph,
  node,
  onClose,
  onShowIncoming,
  onShowOutgoing,
  onShowBoth,
  onAskMerk,
  healthInfo,
}: DependencyNodeDetailsProps): JSX.Element {
  const nodesById = new Map(graph.nodes.map((n) => [n.id, n]));
  const imports = graph.edges
    .filter((e) => e.source === node.id)
    .map((e) => nodesById.get(e.target));
  const importedBy = graph.edges
    .filter((e) => e.target === node.id)
    .map((e) => nodesById.get(e.source));
  const unresolved = graph.unresolvedDependencies.filter((u) => u.sourceId === node.id);

  return (
    <aside className="node-details">
      <div className="node-details-header">
        <h2>{node.label}</h2>
        <button
          type="button"
          className="node-details-close"
          onClick={onClose}
          aria-label="Close details panel"
        >
          ×
        </button>
      </div>

      <div className="node-details-actions">
        <button
          type="button"
          onClick={() => postMessageToHost({ type: 'webview:openFile', nodeId: node.id })}
        >
          Open File
        </button>
        <button
          type="button"
          onClick={() => postMessageToHost({ type: 'webview:revealInExplorer', nodeId: node.id })}
        >
          Reveal in Explorer
        </button>
      </div>
      <div className="node-details-actions">
        <button type="button" onClick={onShowIncoming}>
          Show Incoming
        </button>
        <button type="button" onClick={onShowOutgoing}>
          Show Outgoing
        </button>
        <button type="button" onClick={onShowBoth}>
          Show Both
        </button>
        <button type="button" onClick={onAskMerk}>
          Ask Merk
        </button>
      </div>

      <dl>
        <dt>Path</dt>
        <dd>{node.path}</dd>
        <dt>Language</dt>
        <dd>{LANGUAGE_NAMES[node.language]}</dd>
      </dl>

      <NodeHealthSection info={healthInfo} />

      <section className="node-details-section">
        <h3>Imports ({imports.length})</h3>
        {imports.length > 0 ? (
          <ul className="node-details-list">
            {imports.map(
              (target, index) => target && <li key={target.id ?? index}>{target.path}</li>,
            )}
          </ul>
        ) : (
          <p className="status">None</p>
        )}
      </section>

      <section className="node-details-section">
        <h3>Imported by ({importedBy.length})</h3>
        {importedBy.length > 0 ? (
          <ul className="node-details-list">
            {importedBy.map(
              (source, index) => source && <li key={source.id ?? index}>{source.path}</li>,
            )}
          </ul>
        ) : (
          <p className="status">None</p>
        )}
      </section>

      <section className="node-details-section">
        <h3>Unresolved imports ({unresolved.length})</h3>
        {unresolved.length > 0 ? (
          <ul className="node-details-list node-details-list--unresolved">
            {unresolved.map((u, index) => (
              <li key={`${u.specifier}-${index}`}>
                <code>{u.specifier}</code>{' '}
                <span className="status">
                  ({u.reason === 'external-package' ? 'external' : u.reason})
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="status">None</p>
        )}
      </section>
    </aside>
  );
}
