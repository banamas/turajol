/**
 * Поиск машины по номеру: вводят как удобно («245kza», «245 KZA 02»), список подсказок —
 * номер, что за рейс и где он. Выбор — карта перелетает к машине и открывает карточку.
 */
import { normalizePlate } from '@tz/shared';
import { Search, X } from 'lucide-react';
import { useId, useMemo, useState, type KeyboardEvent } from 'react';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { cn } from '@/ui';

export interface SearchItem {
  readonly id: string;
  readonly plate: string;
  /** Кратко: статус и груз («На стоянке · Известняк»). */
  readonly hint: string;
  /** Машина есть на карте (иначе — только карточка). */
  readonly onMap: boolean;
}

const MAX_RESULTS = 8;

export interface MapSearchProps {
  readonly items: readonly SearchItem[];
  readonly onPick: (id: string) => void;
  /** Ширина поля (по умолчанию — 16–18rem). */
  readonly className?: string;
  /** Сенсорный экран: поле и строки подсказок 44 px. */
  readonly touch?: boolean;
}

export function MapSearch({ items, onPick, className = 'w-64 2xl:w-72', touch = false }: MapSearchProps) {
  const t = useT();
  const f = useFormat();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const needle = normalizePlate(query);

  const results = useMemo(() => {
    if (needle.length < 2) return [];
    return items.filter((item) => normalizePlate(item.plate).includes(needle)).slice(0, MAX_RESULTS);
  }, [items, needle]);

  const pick = (item: SearchItem | undefined) => {
    if (!item) return;
    onPick(item.id);
    setQuery('');
    setActive(0);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') setActive((i) => Math.min(results.length - 1, i + 1));
    else if (event.key === 'ArrowUp') setActive((i) => Math.max(0, i - 1));
    else if (event.key === 'Enter') pick(results[active]);
    else if (event.key === 'Escape') setQuery('');
    else return;
    event.preventDefault();
  };

  return (
    <div className={cn('relative', className)}>
      <label className={cn('flex items-center gap-2 rounded-xl border border-line bg-surface px-3 shadow-card focus-within:border-primary', touch ? 'h-11' : 'h-10')}>
        <Search aria-hidden="true" className="size-4 shrink-0 text-ink-subtle" />
        <span className="sr-only">{t('map.search.label')}</span>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder={t('map.search.placeholder')}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          className="min-w-0 flex-1 bg-transparent font-mono text-base uppercase outline-none placeholder:font-sans placeholder:normal-case placeholder:text-ink-subtle sm:text-sm"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} className={cn('grid place-items-center text-ink-subtle hover:text-ink', touch && 'size-9')} aria-label={t('map.search.clear')}>
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </label>
      {needle.length >= 2 && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-11 z-20 overflow-hidden rounded-xl border border-line bg-surface shadow-raised">
          {results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-ink-muted">{t('map.search.empty')}</li>
          ) : (
            results.map((item, index) => (
              <li key={item.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => pick(item)}
                  className={cn('flex w-full flex-col items-start px-3 text-left', touch ? 'min-h-11 py-2' : 'py-1.5', index === active && 'bg-primary-soft')}
                >
                  <span className="font-mono text-sm font-bold">{f.plate(item.plate)}</span>
                  <span className="text-xs text-ink-muted">
                    {item.hint}
                    {!item.onMap && ` · ${t('map.search.notOnMap')}`}
                  </span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
