interface ToolbarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  matchCount: number;
  onFitView: () => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
}

export function Toolbar({
  searchTerm,
  onSearchChange,
  matchCount,
  onFitView,
  onExpandAll,
  onCollapseAll,
}: ToolbarProps): JSX.Element {
  return (
    <div className="toolbar">
      <div className="toolbar-search">
        <input
          type="text"
          value={searchTerm}
          onChange={(event) => onSearchChange(event.target.value)}
          placeholder="Search files and folders…"
          aria-label="Search the project tree"
        />
        {searchTerm && (
          <span className="toolbar-search-count">
            {matchCount} match{matchCount === 1 ? '' : 'es'}
          </span>
        )}
      </div>
      <div className="toolbar-actions">
        <button type="button" onClick={onFitView}>
          Fit View
        </button>
        <button type="button" onClick={onExpandAll}>
          Expand All
        </button>
        <button type="button" onClick={onCollapseAll}>
          Collapse All
        </button>
      </div>
    </div>
  );
}
