import { ChevronDown } from 'lucide-react';
import { useId, type ComponentPropsWithRef } from 'react';
import { cn } from '@/ui';

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectFieldProps extends Omit<ComponentPropsWithRef<'select'>, 'children'> {
  label: string;
  options: readonly SelectOption[];
}

/** Выпадающий список в стиле TextField (в наборе UI его нет, а диспетчеру нужен выбор материала и поставщика). */
export function SelectField({ label, options, className, id, ...rest }: SelectFieldProps) {
  const autoId = useId();
  const selectId = id ?? autoId;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={selectId} className="text-sm font-semibold text-ink">
        {label}
      </label>
      <div className="relative">
        <select
          id={selectId}
          className="h-11 w-full appearance-none rounded-xl border border-line-strong bg-surface pl-3.5 pr-10 text-base text-ink transition-colors focus:border-primary"
          {...rest}
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-5 -translate-y-1/2 text-ink-muted" />
      </div>
    </div>
  );
}
