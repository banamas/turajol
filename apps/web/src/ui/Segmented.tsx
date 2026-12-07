import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';
import { nextRovingIndex } from './rovingFocus';

export interface SegmentedOption<V extends string> {
  value: V;
  label: ReactNode;
  icon?: ReactNode;
  /** Подпись для диктора, если label — не текст. */
  ariaLabel?: string;
  /** Язык подписи (для названий языков в переключателе). */
  lang?: string;
  disabled?: boolean;
}

export type SegmentedSize = 'sm' | 'md' | 'lg';

const SIZE: Readonly<Record<SegmentedSize, string>> = {
  sm: 'h-8 px-2.5 text-xs [&_svg]:size-3.5',
  md: 'h-10 px-3.5 text-sm [&_svg]:size-4',
  lg: 'min-h-14 px-5 text-lg [&_svg]:size-5',
};

export interface SegmentedProps<V extends string> {
  options: readonly SegmentedOption<V>[];
  value: V;
  onChange: (value: V) => void;
  /** Подпись группы для диктора. */
  label: string;
  size?: SegmentedSize;
  /** Растянуть на всю ширину (сегменты делят её поровну). */
  block?: boolean;
  /** onDark — на тёмно-синей шапке. */
  tone?: 'default' | 'onDark';
  className?: string;
}

/** Выбор одного из нескольких вариантов (радиогруппа): период отчёта, язык, режим ИИ. */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
  label,
  size = 'md',
  block = false,
  tone = 'default',
  className,
}: SegmentedProps<V>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextRovingIndex(event, currentIndex, (index) => options[index]?.disabled === true, options.length);
    const option = next === null ? undefined : options[next];
    if (next === null || !option) return;
    event.preventDefault();
    onChange(option.value);
    refs.current[next]?.focus();
  };

  const onDark = tone === 'onDark';
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn(
        'inline-flex gap-0.5 rounded-xl p-1',
        onDark ? 'bg-white/10' : 'bg-surface-2',
        block && 'flex w-full',
        className,
      )}
    >
      {options.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={option.ariaLabel}
            lang={option.lang}
            tabIndex={checked ? 0 : -1}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors',
              'disabled:pointer-events-none disabled:opacity-40',
              SIZE[size],
              block && 'flex-1',
              checked
                ? onDark
                  ? 'bg-white text-navy shadow-sm'
                  : 'bg-surface text-ink shadow-sm'
                : onDark
                  ? 'text-white/75 hover:text-white'
                  : 'text-ink-muted hover:text-ink',
            )}
          >
            {option.icon}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
