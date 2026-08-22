interface ToolbarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  matchCount: number;
  onFitView: () => void;
  /** Structure-mode only — omit both to hide the expand/collapse buttons
   * entirely (e.g. the dependency graph has no notion of a collapsible
   * directory), rather than duplicating this component per mode. */
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
}

export function Toolbar({
  searchTerm,
  onSearchChange,
  searchPlaceholder = 'Search files and folders…',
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
          placeholder={searchPlaceholder}
          aria-label="Search the graph"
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
        {onExpandAll && (
          <button type="button" onClick={onExpandAll}>
            Expand All
          </button>
        )}
        {onCollapseAll && (
          <button type="button" onClick={onCollapseAll}>
            Collapse All
          </button>
        )}
      </div>
    </div>
  );
}
