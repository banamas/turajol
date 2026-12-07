import { useBootstrap } from '@/lib/bootstrap';
import { cn } from '@/ui';

/** Цвет материала (из справочника) — кружок рядом с номером или названием. */
export function MaterialDot({ materialId, className }: { materialId: string; className?: string }) {
  const { material } = useBootstrap();
  const color = material(materialId)?.color ?? 'var(--color-ink-subtle)';
  return (
    <span
      aria-hidden="true"
      className={cn('inline-block size-2.5 shrink-0 rounded-full ring-1 ring-black/10', className)}
      style={{ backgroundColor: color }}
    />
  );
}
