import { cn } from './cn';

/** Заглушка на время загрузки. Размер задаётся className (h-…, w-…). */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('block rounded-lg bg-surface-3 motion-safe:animate-pulse', className)} />;
}

/** Несколько строк «текста»; последняя короче — так заглушка похожа на абзац. */
export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, index) => (
        <Skeleton key={index} className={cn('h-3.5', index === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </span>
  );
}
