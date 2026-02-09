export function shiftModeLabel(mode: number): string {
  switch (mode) {
    case 0: return 'Static';
    case 1: return 'Right →';
    case 2: return '← Left';
    case 3: return '↔ Both';
    default: return 'Unknown';
  }
}

export function shiftModeColor(mode: number): string {
  switch (mode) {
    case 0: return 'text-m-text-secondary';
    case 1: return 'text-m-accent-hot';
    case 2: return 'text-m-accent-danger';
    case 3: return 'text-m-accent';
    default: return 'text-m-text-tertiary';
  }
}

export function shiftModeBadgeVariant(
  mode: number
): 'default' | 'success' | 'error' | 'info' {
  switch (mode) {
    case 1: return 'success';
    case 2: return 'error';
    case 3: return 'info';
    default: return 'default';
  }
}

export function shiftModeDescription(mode: number): string {
  switch (mode) {
    case 0: return 'Liquidity stays in place';
    case 1: return 'Follows price increases';
    case 2: return 'Follows price decreases';
    case 3: return 'Shifts in both directions';
    default: return 'Unknown shift mode';
  }
}
