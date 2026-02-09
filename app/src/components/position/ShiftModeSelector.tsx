'use client';

interface ShiftModeSelectorProps {
  currentMode: number;
  onSelect: (mode: number) => void;
  disabled?: boolean;
}

const modes = [0, 1, 2, 3];

const modeIcons: Record<number, string> = {
  0: '●',
  1: '→',
  2: '←',
  3: '↔',
};

const modeShortLabel: Record<number, string> = {
  0: 'Static',
  1: 'Right',
  2: 'Left',
  3: 'Both',
};

export function ShiftModeSelector({
  currentMode,
  onSelect,
  disabled = false,
}: ShiftModeSelectorProps) {
  return (
    <div className="inline-flex rounded-full bg-m-surface-raised p-1 w-full">
      {modes.map((mode) => (
        <button
          key={mode}
          onClick={() => onSelect(mode)}
          disabled={disabled}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-full text-xs font-medium transition-all duration-200 ease-snap
            ${
              currentMode === mode
                ? 'bg-m-accent text-m-void shadow-sm'
                : 'text-m-text-secondary hover:text-m-text-primary'
            }
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          `}
        >
          <span className="text-sm">{modeIcons[mode]}</span>
          <span>{modeShortLabel[mode]}</span>
        </button>
      ))}
    </div>
  );
}
