export type ViewMode = 'structure' | 'dependencies';

interface ModeSwitcherProps {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
}

export function ModeSwitcher({ mode, onChange }: ModeSwitcherProps): JSX.Element {
  return (
    <div className="mode-switcher" role="tablist" aria-label="Merk view mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'structure'}
        className={
          mode === 'structure' ? 'mode-switcher-tab mode-switcher-tab--active' : 'mode-switcher-tab'
        }
        onClick={() => onChange('structure')}
      >
        Structure
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'dependencies'}
        className={
          mode === 'dependencies'
            ? 'mode-switcher-tab mode-switcher-tab--active'
            : 'mode-switcher-tab'
        }
        onClick={() => onChange('dependencies')}
      >
        Dependencies
      </button>
    </div>
  );
}
