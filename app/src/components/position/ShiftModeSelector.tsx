'use client';

import { shiftModeLabel, shiftModeColor } from '@/lib/shift-mode';

interface ShiftModeSelectorProps {
  currentMode: number;
  onSelect: (mode: number) => void;
  disabled?: boolean;
}

const modes = [0, 1, 2, 3];

export function ShiftModeSelector({
  currentMode,
  onSelect,
  disabled = false,
}: ShiftModeSelectorProps) {
  return (
    <div className="flex gap-1">
      {modes.map((mode) => (
        <button
          key={mode}
          onClick={() => onSelect(mode)}
          disabled={disabled}
          className={`flex-1 px-2 py-1.5 rounded-lg text-xs font-medium transition-all
            ${
              currentMode === mode
                ? 'bg-accent text-black'
                : 'bg-white/5 text-white/60 hover:bg-white/10'
            }
            ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
          `}
        >
          <span className={currentMode === mode ? '' : shiftModeColor(mode)}>
            {shiftModeLabel(mode)}
          </span>
        </button>
      ))}
    </div>
  );
}
