import { cn } from './cn';

/**
 * Фирменный блок TuraJol. Название и дескриптор — часть логотипа (как на фирменном знаке),
 * поэтому не переводятся: «TuraJol» латиницей на всех языках, дескриптор — по-английски.
 */
export const BRAND_NAME = 'TuraJol';
export const BRAND_TAGLINE = 'AI-powered freight flow control for industrial plants';
/** Оранжевый акцент знака (параллелограмм над «J»). */
const BRAND_ORANGE = '#F7941D';

const MARK_SRC = '/brand/mark-128.png';
const MARK_SRCSET = '/brand/mark-128.png 128w, /brand/mark-256.png 256w, /brand/mark-512.png 512w';

export interface LogoMarkProps {
  /** Сторона знака в px. */
  size?: number;
  className?: string;
  /** Подпись для диктора; без неё знак декоративный (рядом есть надпись). */
  title?: string;
}

/**
 * Фирменный знак: буквы «TJ» с дорогой на чёрной плитке — та же картинка, что у иконки приложения.
 * Плитка, а не прозрачный знак: серебро и синяя подсветка нарисованы под чёрный фон и одинаково
 * читаются на светлых экранах водителя и на тёмной шапке диспетчерской.
 */
export function LogoMark({ size = 32, className, title }: LogoMarkProps) {
  return (
    <img
      src={MARK_SRC}
      srcSet={MARK_SRCSET}
      sizes={`${size}px`}
      width={size}
      height={size}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      decoding="async"
      draggable={false}
      className={cn('shrink-0 select-none rounded-[22%] bg-black object-cover ring-1 ring-white/10', className)}
    />
  );
}

/** Надпись «TuraJol» одним словом: «Tura» плотнее, «Jol» легче — как на фирменном знаке. Цвет — от родителя. */
export function Wordmark({ className }: { className?: string }) {
  return (
    <span aria-label={BRAND_NAME} className={cn('inline-flex items-baseline font-display leading-none tracking-[0.02em]', className)}>
      <span aria-hidden="true" className="font-bold">Tura</span>
      <span aria-hidden="true" className="font-medium opacity-75">Jol</span>
    </span>
  );
}

export interface BrandLockupProps {
  /** Сторона знака в px. */
  markSize?: number;
  /** Кегль надписи (класс Tailwind). */
  wordmarkClassName?: string;
  /** Показывать дескриптор под надписью. */
  tagline?: boolean;
  className?: string;
}

/** Полный фирменный блок: знак │ надпись, под ней дескриптор и линия с оранжевым акцентом. */
export function BrandLockup({ markSize = 56, wordmarkClassName = 'text-2xl', tagline = true, className }: BrandLockupProps) {
  return (
    <div className={cn('flex items-center gap-4', className)}>
      <LogoMark size={markSize} />
      <span aria-hidden="true" className="w-px self-stretch bg-current opacity-30" />
      <div className="flex min-w-0 flex-col items-start gap-2 text-left">
        <Wordmark className={wordmarkClassName} />
        {tagline && (
          <>
            <span className="text-[0.6rem] font-medium uppercase leading-snug tracking-[0.2em] opacity-70">
              {BRAND_TAGLINE}
            </span>
            <span aria-hidden="true" className="flex w-full items-center gap-1.5">
              <span className="h-px flex-1 bg-current opacity-25" />
              <span className="h-[3px] w-7 rounded-full" style={{ backgroundColor: BRAND_ORANGE }} />
              <span className="h-px w-10 bg-current opacity-25" />
            </span>
          </>
        )}
      </div>
    </div>
  );
}
