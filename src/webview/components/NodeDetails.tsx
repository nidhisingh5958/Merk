import type { GraphNodeData } from '../../graph';
import { formatBytes } from '../utils/formatBytes';

interface NodeDetailsProps {
  node: GraphNodeData;
  onClose: () => void;
}

/** Selected-node info panel. Field set depends on node type, per spec:
 * directories show child count, files show extension/size, symlinks just
 * indicate what they are — no dependency information yet. */
export function NodeDetails({ node, onClose }: NodeDetailsProps): JSX.Element {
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
    </aside>
  );
}
