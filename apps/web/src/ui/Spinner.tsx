import { cn } from './cn';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE: Readonly<Record<SpinnerSize, string>> = {
  xs: 'size-3.5',
  sm: 'size-4',
  md: 'size-6',
  lg: 'size-9',
  xl: 'size-14',
};

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Текст для экранного диктора. Без него спиннер считается декоративным. */
  label?: string;
  className?: string;
}

export function Spinner({ size = 'md', label, className }: SpinnerProps) {
  return (
    <span role={label ? 'status' : undefined} className={cn('inline-flex shrink-0', className)}>
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={cn(SIZE[size], 'animate-spin')}>
        <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <path d="M21.5 12a9.5 9.5 0 0 0-9.5-9.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
