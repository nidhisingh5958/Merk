export interface FilterOption {
  key: string;
  label: string;
  count: number;
}

interface GraphFilterPanelProps {
  title: string;
  options: readonly FilterOption[];
  /** null means "no filter active" (everything shown/checked) — see
   * graph/navigation/graphFilters.ts's filterByKey for why that
   * convention is shared with the filtering logic itself. */
  selected: ReadonlySet<string> | null;
  onChange: (next: ReadonlySet<string> | null) => void;
}

/**
 * One generic checkbox filter group, reused for structure node-type,
 * dependency language, and extension filtering (both modes) — one
 * component instead of three near-identical ones, per the task's own
 * "avoid scattering" guidance extended to the UI layer.
 */
export function GraphFilterPanel({
  title,
  options,
  selected,
  onChange,
}: GraphFilterPanelProps): JSX.Element | null {
  if (options.length === 0) {
    return null;
  }

  const isChecked = (key: string): boolean => selected === null || selected.has(key);

  const toggle = (key: string): void => {
    const current = selected ?? new Set(options.map((option) => option.key));
    const next = new Set(current);
    if (next.has(key)) {
      next.delete(key);
    } else {
      next.add(key);
    }
    // Collapse back to "no filter" once every option is checked again,
    // so the filter state stays clean instead of accumulating a
    // full-but-explicit set that behaves identically to null anyway.
    onChange(next.size === options.length ? null : next);
  };

  return (
    <fieldset className="filter-group">
      <legend className="filter-group-title">{title}</legend>
      {options.map((option) => (
        <label key={option.key} className="filter-option">
          <input
            type="checkbox"
            checked={isChecked(option.key)}
            onChange={() => toggle(option.key)}
          />
          <span>{option.label}</span>
          <span className="filter-count">{option.count}</span>
        </label>
      ))}
    </fieldset>
  );
}
