import { cn } from './cn';
import { DialogFrame, type DialogBaseProps } from './DialogFrame';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

const WIDTH: Readonly<Record<ModalSize, string>> = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export interface ModalProps extends DialogBaseProps {
  size?: ModalSize;
}

/** Окно по центру экрана: подтверждения, формы диспетчера, подробности визита. */
export function Modal({ size = 'md', ...rest }: ModalProps) {
  return (
    <DialogFrame
      {...rest}
      overlayClassName="items-center justify-center p-4"
      panelClassName={cn('w-full rounded-2xl motion-safe:animate-pop-in', WIDTH[size])}
    />
  );
}
