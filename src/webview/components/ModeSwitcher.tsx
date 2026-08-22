export type ViewMode = 'structure' | 'dependencies' | 'architecture';

interface ModeSwitcherProps {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
}

const TABS: { mode: ViewMode; label: string }[] = [
  { mode: 'structure', label: 'Structure' },
  { mode: 'dependencies', label: 'Dependencies' },
  { mode: 'architecture', label: 'Architecture' },
];

export function ModeSwitcher({ mode, onChange }: ModeSwitcherProps): JSX.Element {
  return (
    <div className="mode-switcher" role="tablist" aria-label="Merk view mode">
      {TABS.map((tab) => (
        <button
          key={tab.mode}
          type="button"
          role="tab"
          aria-selected={mode === tab.mode}
          className={
            mode === tab.mode ? 'mode-switcher-tab mode-switcher-tab--active' : 'mode-switcher-tab'
          }
          onClick={() => onChange(tab.mode)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
