/**
 * Дизайн-система «Тура Жол». Импортируйте из '@/ui':
 *   import { Button, Card, StatusPill, PlateBadge } from '@/ui';
 * Цвета — только токены из styles.css (bg-surface, text-ink, bg-success-soft…), тоны статусов — Tone.
 */
export { cn } from './cn';
export { TONE_BORDER, TONE_FILL, TONE_SOFT, TONE_SOLID, TONE_TEXT, type Tone } from './tone';

export { Badge, type BadgeProps } from './Badge';
export {
  Button,
  ButtonLink,
  buttonClasses,
  type ButtonLinkProps,
  type ButtonProps,
  type ButtonSize,
  type ButtonVariant,
} from './Button';
export { Card, CardHeader, type CardHeaderProps, type CardPadding, type CardProps } from './Card';
export { DataAge, type DataAgeProps } from './DataAge';
export { EmptyState, type EmptyStateProps } from './EmptyState';
export {
  ErrorBoundary,
  ErrorFallback,
  type ErrorBoundaryProps,
  type ErrorFallbackProps,
} from './ErrorBoundary';
export { IconButton, type IconButtonProps } from './IconButton';
export { KpiTile, type KpiComparison, type KpiTarget, type KpiTileProps } from './KpiTile';
export { LangSelect, LangSwitch, type LangSelectProps, type LangSwitchProps } from './LangSwitch';
export { LOAD_LEVEL_TONE, LoadBar, loadLevel, type LoadBarProps, type LoadLevel } from './LoadBar';
export { BRAND_NAME, BRAND_TAGLINE, BrandLockup, LogoMark, Wordmark } from './Logo';
export { Modal, type ModalProps, type ModalSize } from './Modal';
export { OfflineBanner, type OfflineBannerProps } from './OfflineBanner';
export { PhoneFrame, type PhoneFrameProps } from './PhoneFrame';
export { PlantClock, type PlantClockProps } from './PlantClock';
export { PlateBadge, splitPlate, type PlateBadgeProps, type PlateParts } from './PlateBadge';
export { Segmented, type SegmentedOption, type SegmentedProps } from './Segmented';
export { Sheet, type SheetProps } from './Sheet';
export { Skeleton, SkeletonText } from './Skeleton';
export { Spinner, type SpinnerProps } from './Spinner';
export { Splash, type SplashProps } from './Splash';
export { StatusPill, type StatusPillProps } from './StatusPill';
export { Switch, type SwitchProps } from './Switch';
export { TabPanel, Tabs, type TabItem, type TabPanelProps, type TabsProps } from './Tabs';
export { TextField, type TextFieldProps } from './TextField';
export { toast, ToastProvider, useToast, type ToastApi, type ToastInput } from './Toast';
export { TopBar, type TopBarProps } from './TopBar';
export { useDelayedFlag } from './useDelayedFlag';
export { VISIT_STATUS_META, VisitStatusPill, type VisitStatusMeta } from './VisitStatusPill';
