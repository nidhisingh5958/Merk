import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { GraphNodeData } from '../../../graph';
import { formatBytes } from '../../utils/formatBytes';

/**
 * UI-only additions layered onto the pure GraphNodeData for rendering —
 * a callback and a derived highlight flag, neither of which belongs in
 * src/graph (which stays free of React and UI concerns). Defined as a
 * `type` (not `interface`) so the intersection still satisfies React
 * Flow's `Record<string, unknown>` constraint on node data — see
 * src/graph/types.ts for why that matters.
 */
export type ProjectGraphNodeData = GraphNodeData & {
  onToggleCollapse: (id: string) => void;
  isSearchMatch: boolean;
  /** The file matching the active VS Code editor (task section 9). */
  isActiveFile: boolean;
};

const ICONS: Record<GraphNodeData['type'], string> = {
  directory: '📁',
  file: '📄',
  symlink: '🔗',
};

export function ProjectGraphNode({
  id,
  data,
  selected,
}: NodeProps<Node<ProjectGraphNodeData>>): JSX.Element {
  const { label, type, metadata, isSearchMatch, isActiveFile, onToggleCollapse } = data;
  const canToggle = type === 'directory' && metadata.hasChildren === true;

  const classNames = ['project-node', `project-node--${type}`];
  if (selected) classNames.push('project-node--selected');
  if (isSearchMatch) classNames.push('project-node--match');
  if (isActiveFile) classNames.push('project-node--active-file');

  return (
    <div className={classNames.join(' ')}>
      <Handle type="target" position={Position.Top} />

      <div className="project-node-row">
        <span className="project-node-icon" aria-hidden="true">
          {ICONS[type]}
        </span>
        <span className="project-node-label" title={label}>
          {label}
        </span>
        {canToggle && (
          <button
            type="button"
            className="project-node-toggle"
            aria-label={metadata.isCollapsed ? 'Expand directory' : 'Collapse directory'}
            onClick={(event) => {
              event.stopPropagation();
              onToggleCollapse(id);
            }}
          >
            {metadata.isCollapsed ? '▸' : '▾'}
          </button>
        )}
      </div>

      <div className="project-node-meta">
        {type === 'directory' &&
          `${metadata.childCount ?? 0} item${metadata.childCount === 1 ? '' : 's'}`}
        {type === 'file' &&
          [
            metadata.extension?.toUpperCase(),
            metadata.size !== undefined && formatBytes(metadata.size),
          ]
            .filter(Boolean)
            .join(' · ')}
        {type === 'symlink' && 'Symlink'}
      </div>

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
