import { cn } from '@/ui';

/** Заглушка на время загрузки — мягкое мерцание в цветах приложения. Размер — className. */
export function DSkeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('drv-skeleton block rounded-lg', className)} />;
}
