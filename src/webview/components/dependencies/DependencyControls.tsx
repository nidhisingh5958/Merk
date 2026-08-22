import { useState } from 'react';
import type { DepthLimit, TraversalDirection } from '../../../graph/navigation';
import { searchItems, type SearchableItem } from '../../../graph/navigation';

const DEPTH_OPTIONS: { value: DepthLimit; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
  { value: 3, label: '3' },
  { value: 4, label: '4+' },
];

interface DependencyControlsProps {
  selectedNodeId: string | null;
  isFocused: boolean;
  direction: TraversalDirection;
  depth: DepthLimit;
  onDirectionChange: (direction: TraversalDirection) => void;
  onDepthChange: (depth: DepthLimit) => void;
  onClearFocus: () => void;

  connectedOnly: boolean;
  onToggleConnectedOnly: () => void;

  cyclesOnly: boolean;
  onToggleCyclesOnly: () => void;
  hasCycles: boolean;

  canGoBack: boolean;
  canGoForward: boolean;
  onBack: () => void;
  onForward: () => void;

  searchableItems: readonly SearchableItem[];
  onFindPath: (fromId: string, toId: string) => void;
  findPathResult: string[] | 'not-found' | null;
  onClearFindPath: () => void;
}

/**
 * All of dependency mode's "advanced navigation" controls in one row —
 * task sections 3, 4, 10, 11, 12, 13 — kept as one component rather than
 * five tiny ones since they're all small, related, and always shown
 * together; splitting further would mean more prop-drilling for no real
 * separation-of-concerns benefit.
 */
export function DependencyControls({
  selectedNodeId,
  isFocused,
  direction,
  depth,
  onDirectionChange,
  onDepthChange,
  onClearFocus,
  connectedOnly,
  onToggleConnectedOnly,
  cyclesOnly,
  onToggleCyclesOnly,
  hasCycles,
  canGoBack,
  canGoForward,
  onBack,
  onForward,
  searchableItems,
  onFindPath,
  findPathResult,
  onClearFindPath,
}: DependencyControlsProps): JSX.Element {
  const [findPathQuery, setFindPathQuery] = useState('');

  const handleFindPath = (): void => {
    if (!selectedNodeId || !findPathQuery.trim()) {
      return;
    }
    const [best] = searchItems(searchableItems, findPathQuery);
    if (best) {
      onFindPath(selectedNodeId, best.id);
    }
  };

  return (
    <div className="dependency-controls">
      <div className="dependency-controls-group">
        <button type="button" onClick={onBack} disabled={!canGoBack} title="Back">
          ← Back
        </button>
        <button type="button" onClick={onForward} disabled={!canGoForward} title="Forward">
          Forward →
        </button>
      </div>

      <div className="dependency-controls-group">
        <span className="dependency-controls-label">Show:</span>
        <select
          value={direction}
          onChange={(event) => onDirectionChange(event.target.value as TraversalDirection)}
          disabled={!selectedNodeId}
          aria-label="Dependency direction"
        >
          <option value="incoming">Incoming</option>
          <option value="outgoing">Outgoing</option>
          <option value="both">Both</option>
        </select>
        <span className="dependency-controls-label">Depth:</span>
        {DEPTH_OPTIONS.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            disabled={!selectedNodeId}
            className={depth === option.value ? 'dependency-depth-button--active' : undefined}
            onClick={() => onDepthChange(option.value)}
          >
            {option.label}
          </button>
        ))}
        {isFocused && (
          <button type="button" onClick={onClearFocus} title="Show the whole graph again">
            Reset
          </button>
        )}
      </div>

      <div className="dependency-controls-group">
        <label className="filter-option">
          <input
            type="checkbox"
            checked={connectedOnly}
            disabled={!selectedNodeId}
            onChange={onToggleConnectedOnly}
          />
          <span>Connected component only</span>
        </label>
        <label className="filter-option">
          <input
            type="checkbox"
            checked={cyclesOnly}
            disabled={!hasCycles}
            onChange={onToggleCyclesOnly}
          />
          <span>Show cycles only{hasCycles ? '' : ' (none found)'}</span>
        </label>
      </div>

      <div className="dependency-controls-group">
        <span className="dependency-controls-label">Find path to:</span>
        <input
          type="text"
          value={findPathQuery}
          onChange={(event) => setFindPathQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') handleFindPath();
          }}
          placeholder="target file…"
          disabled={!selectedNodeId}
          aria-label="Find dependency path to"
        />
        <button
          type="button"
          onClick={handleFindPath}
          disabled={!selectedNodeId || !findPathQuery.trim()}
        >
          Find Path
        </button>
        {findPathResult && (
          <span className="dependency-find-path-result">
            {findPathResult === 'not-found' ? (
              'No dependency path found.'
            ) : (
              <>
                {findPathResult.length} step path found.{' '}
                <button type="button" onClick={onClearFindPath}>
                  Clear
                </button>
              </>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
