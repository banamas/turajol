import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';
import { nextRovingIndex } from './rovingFocus';

export interface TabItem<V extends string> {
  value: V;
  label: string;
  icon?: ReactNode;
  /** Счётчик справа от подписи (например, число открытых тревог). */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<V extends string> {
  items: readonly TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  /** Подпись группы для экранного диктора. */
  label: string;
  /** Общий префикс id вкладок и панелей — передайте тот же в <TabPanel>. */
  idBase?: string;
  size?: 'md' | 'lg';
  className?: string;
}

export const tabId = (idBase: string, value: string) => `${idBase}-tab-${value}`;
export const tabPanelId = (idBase: string, value: string) => `${idBase}-panel-${value}`;

/** Вкладки (только переключатель). Содержимое — в <TabPanel idBase value> рядом. */
export function Tabs<V extends string>({ items, value, onChange, label, idBase, size = 'md', className }: TabsProps<V>) {
  const autoId = useId();
  const base = idBase ?? autoId;
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const currentIndex = Math.max(
    0,
    items.findIndex((item) => item.value === value),
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = nextRovingIndex(event, currentIndex, (index) => items[index]?.disabled === true, items.length);
    const item = next === null ? undefined : items[next];
    if (next === null || !item) return;
    event.preventDefault();
    onChange(item.value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn(
        'flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {items.map((item, index) => {
        const selected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={tabId(base, item.value)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={tabPanelId(base, item.value)}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.value)}
            className={cn(
              '-mb-px inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-[3px] font-semibold transition-colors [&_svg]:size-4',
              size === 'lg' ? 'h-14 px-5 text-lg' : 'h-11 px-3.5 text-sm',
              selected ? 'border-primary text-ink' : 'border-transparent text-ink-muted hover:text-ink',
              'disabled:opacity-40',
            )}
          >
            {item.icon}
            {item.label}
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps {
  idBase: string;
  value: string;
  active: boolean;
  children: ReactNode;
  className?: string;
}

export function TabPanel({ idBase, value, active, children, className }: TabPanelProps) {
  return (
    <div
      role="tabpanel"
      id={tabPanelId(idBase, value)}
      aria-labelledby={tabId(idBase, value)}
      hidden={!active}
      tabIndex={0}
      className={className}
    >
      {active && children}
    </div>
  );
}
