import { DialogFrame, type DialogBaseProps } from './DialogFrame';

export interface SheetProps extends DialogBaseProps {
  /**
   * bottom — шторка снизу (телефон водителя: действия в зоне большого пальца;
   * на широком экране — по центру нижнего края);
   * right — боковая панель (подробности визита у диспетчера).
   */
  side?: 'bottom' | 'right';
}

export function Sheet({ side = 'bottom', ...rest }: SheetProps) {
  if (side === 'right') {
    return (
      <DialogFrame
        {...rest}
        overlayClassName="justify-end"
        panelClassName="h-full w-full max-w-md border-l border-line motion-safe:animate-slide-left sm:max-w-lg"
      />
    );
  }
  return (
    <DialogFrame
      {...rest}
      handle
      overlayClassName="items-end justify-center pt-12"
      panelClassName="max-h-[92dvh] w-full rounded-t-3xl motion-safe:animate-slide-up sm:mb-4 sm:max-w-lg sm:rounded-3xl"
    />
  );
}
