'use client';

interface BadgeProps {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'info';
  size?: 'sm' | 'md';
  dot?: boolean;
  children: React.ReactNode;
  className?: string;
}

const variantStyles = {
  default: 'bg-white/[0.05] text-m-text-secondary border border-white/[0.08]',
  success: 'bg-m-accent-hot/10 text-m-accent-hot border border-m-accent-hot/15',
  warning: 'bg-m-accent-warn/10 text-m-accent-warn border border-m-accent-warn/15',
  error: 'bg-m-accent-danger/10 text-m-accent-danger border border-m-accent-danger/15',
  info: 'bg-m-accent/10 text-m-accent border border-m-accent/15',
};

const dotColors = {
  default: 'bg-m-text-tertiary',
  success: 'bg-m-accent-hot',
  warning: 'bg-m-accent-warn',
  error: 'bg-m-accent-danger',
  info: 'bg-m-accent',
};

const sizeStyles = {
  sm: 'px-2 py-0.5 text-[10px]',
  md: 'px-2.5 py-0.5 text-xs',
};

export function Badge({
  variant = 'default',
  size = 'md',
  dot = false,
  className = '',
  children,
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full ${dotColors[variant]} animate-pulse`}
        />
      )}
      {children}
    </span>
  );
}
