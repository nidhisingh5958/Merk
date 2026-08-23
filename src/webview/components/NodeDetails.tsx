import type { GraphNodeData } from '../../graph';
import { postMessageToHost } from '../vscodeApi';
import { NodeHealthSection } from './insights/NodeHealthSection';
import { formatBytes } from '../utils/formatBytes';
import type { NodeHealthInfo } from '../utils/healthLookup';

interface NodeDetailsProps {
  node: GraphNodeData;
  onClose: () => void;
  onFocus: () => void;
  onToggleCollapse: () => void;
  /** "Ask Merk about this file" (Part 9, task section 9). */
  onAskMerk: () => void;
  /** Per-file coupling/hotspot/cycle info from Part 10's health analysis,
   * or undefined for a directory/symlink/before health data is ready. */
  healthInfo: NodeHealthInfo | undefined;
}

/** Selected-node info panel. Field set depends on node type, per spec:
 * directories show child count, files show extension/size, symlinks just
 * indicate what they are — no dependency information yet. */
export function NodeDetails({
  node,
  onClose,
  onFocus,
  onToggleCollapse,
  onAskMerk,
  healthInfo,
}: NodeDetailsProps): JSX.Element {
  const isDirectory = node.type === 'directory';
  const canToggleCollapse = isDirectory && node.metadata.hasChildren === true;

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
        <button type="button" onClick={onFocus}>
          Focus
        </button>
        <button
          type="button"
          onClick={() => postMessageToHost({ type: 'webview:revealInExplorer', nodeId: node.id })}
        >
          Reveal in Explorer
        </button>
        {!isDirectory && (
          <button
            type="button"
            onClick={() => postMessageToHost({ type: 'webview:openFile', nodeId: node.id })}
          >
            Open File
          </button>
        )}
        {canToggleCollapse && (
          <button type="button" onClick={onToggleCollapse}>
            {node.metadata.isCollapsed ? 'Expand' : 'Collapse'}
          </button>
        )}
        <button type="button" onClick={onAskMerk}>
          Ask Merk
        </button>
      </div>

      <dl>
        <dt>Path</dt>
        <dd>{node.path || '.'}</dd>

        {node.type === 'directory' && (
          <>
            <dt>Type</dt>
            <dd>Directory</dd>
            <dt>Children</dt>
            <dd>{node.metadata.childCount ?? 0}</dd>
          </>
        )}

        {node.type === 'file' && (
          <>
            <dt>Type</dt>
            <dd>File</dd>
            <dt>Extension</dt>
            <dd>{node.metadata.extension ?? '—'}</dd>
            <dt>Size</dt>
            <dd>{node.metadata.size !== undefined ? formatBytes(node.metadata.size) : '—'}</dd>
          </>
        )}

        {node.type === 'symlink' && (
          <>
            <dt>Type</dt>
            <dd>Symlink (not followed)</dd>
          </>
        )}
      </dl>

      <NodeHealthSection info={healthInfo} />
    </aside>
  );
}
