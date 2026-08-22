import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import type { SupportedLanguage } from '../../../../dependencies/types';
import type { DependencyFlowNodeData } from '../../../hooks/useDependencyGraphFlow';

export type NodeRelation = 'self' | 'incoming' | 'outgoing' | 'unrelated' | 'none';

/** UI-only additions layered onto DependencyFlowNodeData for rendering —
 * see ProjectGraphNode.tsx for why these stay out of the pure data model. */
export type DependencyGraphNodeData = DependencyFlowNodeData & {
  isSearchMatch: boolean;
  /** The file matching the active VS Code editor (task section 9). */
  isActiveFile: boolean;
  /** This node's relationship to the currently selected node — 'none' when
   * nothing is selected, in which case every node renders normally. */
  relation: NodeRelation;
};

const LANGUAGE_LABELS: Record<SupportedLanguage, string> = {
  typescript: 'TS',
  javascript: 'JS',
  dart: 'DART',
  python: 'PY',
};

export function DependencyGraphNode({
  data,
}: NodeProps<Node<DependencyGraphNodeData>>): JSX.Element {
  const {
    label,
    path,
    language,
    importCount,
    importedByCount,
    isPartOfCycle,
    isSearchMatch,
    isActiveFile,
    relation,
  } = data;

  const classNames = ['dependency-node', `dependency-node--lang-${language}`];
  if (relation !== 'none') {
    classNames.push(`dependency-node--${relation}`);
  }
  if (isSearchMatch) {
    classNames.push('dependency-node--match');
  }
  if (isPartOfCycle) {
    classNames.push('dependency-node--cycle');
  }
  if (isActiveFile) {
    classNames.push('dependency-node--active-file');
  }

  return (
    <div className={classNames.join(' ')}>
      <Handle type="target" position={Position.Top} />

      <div className="dependency-node-row">
        <span className="dependency-node-badge">{LANGUAGE_LABELS[language]}</span>
        <span className="dependency-node-label" title={path}>
          {label}
        </span>
        {isPartOfCycle && (
          <span className="dependency-node-cycle-indicator" title="Part of a circular dependency">
            ⟲
          </span>
        )}
      </div>

      <div className="dependency-node-meta">
        {importCount} out · {importedByCount} in
      </div>

      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
