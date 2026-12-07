/**
 * Быстрые ссылки ведущего (открыть любой экран с телефона-пульта) и QR приложения водителя для жюри.
 * Ссылка ведущего на приложение водителя — в режиме показа (?demo=1, раздел «Для показа»); QR — обычный /driver.
 */
import {
  ChartColumn,
  LayoutDashboard,
  MonitorSmartphone,
  Printer,
  Scale,
  ScanLine,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Link } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT, type TKey } from '@/lib/i18n';
import { Card, CardHeader } from '@/ui';
import { driverAppUrl, PRESENTER_DRIVER_PATH } from './driverUrl';

const LINKS: ReadonlyArray<{ to: string; label: TKey; icon: LucideIcon; reloadDocument?: boolean }> = [
  { to: '/split', label: 'demo.links.split', icon: MonitorSmartphone },
  { to: '/dispatcher', label: 'demo.links.dispatcher', icon: LayoutDashboard },
  { to: '/gate', label: 'demo.links.gate', icon: ScanLine },
  { to: '/gate/plates', label: 'demo.links.plates', icon: Printer },
  { to: '/scale', label: 'demo.links.scale', icon: Scale },
  { to: '/report', label: 'demo.links.report', icon: ChartColumn },
  // Ведущему — режим показа (?demo=1). Полная загрузка: флаг читается при старте приложения водителя,
  // а если оно уже открывалось в этой вкладке без флага, переход внутри страницы его бы не включил.
  { to: PRESENTER_DRIVER_PATH, label: 'demo.links.driver', icon: Truck, reloadDocument: true },
];

export function LinksCard() {
  const t = useT();
  return (
    <Card as="section" aria-labelledby="demo-links-title">
      <CardHeader title={<span id="demo-links-title">{t('demo.links.title')}</span>} />
      <div>
        <nav aria-label={t('demo.links.title')} className="grid grid-cols-2 gap-2">
          {LINKS.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              reloadDocument={link.reloadDocument}
              className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 font-semibold text-ink hover:border-primary hover:bg-primary-soft"
            >
              <link.icon aria-hidden="true" className="size-5 shrink-0 text-ink-muted" />
              {t(link.label)}
            </Link>
          ))}
        </nav>
      </div>
    </Card>
  );
}

/** QR приложения водителя — показать жюри, чтобы они записались сами (шаг «Живые участники»). */
export function JoinQr() {
  const t = useT();
  const { lanUrls } = useBootstrap();
  const url = driverAppUrl(lanUrls, window.location);
  return (
    <figure className="flex items-center gap-3 rounded-2xl border border-line bg-white p-3 text-navy shadow-card">
      <QRCodeSVG
        value={url}
        size={112}
        level="M"
        marginSize={1}
        bgColor="#FFFFFF"
        fgColor="#0B1B2E"
        title={t('demo.links.qr')}
      />
      <figcaption className="flex min-w-0 flex-col gap-1">
        <span className="font-bold">{t('demo.links.qr')}</span>
        <span className="break-all font-mono text-xs">{url}</span>
      </figcaption>
    </figure>
  );
}
