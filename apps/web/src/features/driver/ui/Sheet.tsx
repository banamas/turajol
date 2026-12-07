/**
 * Шторка снизу для водителя: та же механика, что у общей (фокус, Esc, блокировка прокрутки),
 * но скругление 16 px вместо 24 и кнопки столбиком во всю ширину — в зоне большого пальца.
 */
import type { ReactNode } from 'react';
import { DialogFrame, type DialogBaseProps } from '@/ui/DialogFrame';
import { tidyNode } from '../lib/typography';

export type DriverSheetProps = DialogBaseProps;

export function DriverSheet({ title, description, ...rest }: DriverSheetProps) {
  return (
    <DialogFrame
      {...rest}
      title={tidyNode(title)}
      description={tidyNode(description)}
      handle
      overlayClassName="items-end justify-center pt-12"
      panelClassName="max-h-[92dvh] w-full rounded-t-2xl border-t border-line motion-safe:animate-slide-up sm:mb-4 sm:max-w-lg sm:rounded-2xl sm:border"
    />
  );
}

/** Кнопки шторки столбиком: главная сверху, вторичная под ней. */
export function SheetActions({ children }: { children: ReactNode }) {
  return <div className="flex w-full flex-col gap-2">{children}</div>;
}
