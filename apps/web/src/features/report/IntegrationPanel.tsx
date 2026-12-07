/**
 * Выгрузки и интеграции (PRODUCT.md R-03): CSV отчёта, взвешивания для 1С (JSON / XML) и состояние
 * внешних каналов — интернет, SMS (провайдер или GSM-модем), очередь 1С, пробки, камеры и весы.
 * Без интернета очередь 1С копится и уходит сама, когда связь вернётся — это видно здесь.
 */
import { endpoints, type IntegrationStatus } from '@tz/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  Cable,
  Camera,
  CloudOff,
  Database,
  FileJson,
  FileSpreadsheet,
  FileCode,
  Globe,
  MessageSquare,
  Scale,
  TrafficCone,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { useT } from '@/lib/i18n';
import { useApiQuery } from '@/lib/query';
import { qk } from '@/lib/queryKeys';
import { useClock } from '@/lib/store';
import { toast } from '@/lib/toast';
import { useFormat } from '@/lib/useFormat';
import { Button, Card, CardHeader, Skeleton, StatusPill } from '@/ui';
import { downloadFile, type DownloadRequest } from './download';

type ExportKind = 'csv' | 'onecJson' | 'onecXml';

/** Источники пробок, которые сервер называет своим кодом (adapter.kind); любой другой — «онлайн-сервис». */
const TRAFFIC_PROVIDERS = ['sim', '2gis', 'none'] as const;
export type TrafficProvider = (typeof TRAFFIC_PROVIDERS)[number] | 'other';

/** «sim» → «симулятор (демо)»: внутренний код адаптера руководителю ничего не говорит. */
export function trafficProvider(kind: string): TrafficProvider {
  return TRAFFIC_PROVIDERS.find((known) => known === kind) ?? 'other';
}

function StatusRow({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 py-2">
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-ink-muted" />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-ink">{label}</span>
        <span className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">{children}</span>
      </div>
    </li>
  );
}

function Health({ ok, okLabel, badLabel }: { ok: boolean; okLabel: string; badLabel: string }) {
  return ok ? (
    <StatusPill tone="success" icon={Globe} label={okLabel} size="sm" />
  ) : (
    <StatusPill tone="warning" icon={CloudOff} label={badLabel} size="sm" />
  );
}

function DeviceSummary({ devices }: { devices: IntegrationStatus['cameras'] }) {
  const t = useT();
  const online = devices.filter((device) => device.online).length;
  return (
    <StatusPill
      tone={online === devices.length ? 'success' : 'danger'}
      icon={Cable}
      label={t('report.integration.devices', { online, total: devices.length })}
      size="sm"
    />
  );
}

function IntegrationStatusList({ status }: { status: IntegrationStatus }) {
  const t = useT();
  const f = useFormat();
  return (
    <ul className="divide-y divide-line">
      <StatusRow icon={Globe} label={t('report.integration.internet')}>
        <Health
          ok={status.online}
          okLabel={t('report.integration.online')}
          badLabel={t('report.integration.offline')}
        />
      </StatusRow>
      <StatusRow icon={MessageSquare} label={t('report.integration.sms')}>
        <span>{t(`report.integration.smsChannel.${status.sms.channel}`)}</span>
        <span className="font-mono">
          {t('report.integration.queue', { queued: status.sms.queued, sent: status.sms.sent })}
        </span>
      </StatusRow>
      <StatusRow icon={Database} label={t('report.integration.onec')}>
        <span>{t(`report.integration.onecMode.${status.onec.mode}`)}</span>
        <span className="font-mono">
          {t('report.integration.queue', { queued: status.onec.queued, sent: status.onec.sent })}
        </span>
        <span>
          {status.onec.lastSyncAt !== null
            ? t('report.integration.lastSync', { time: f.time(status.onec.lastSyncAt) })
            : t('report.integration.neverSynced')}
        </span>
      </StatusRow>
      <StatusRow icon={TrafficCone} label={t('report.integration.traffic')}>
        <span>{t(`report.integration.trafficProvider.${trafficProvider(status.traffic.provider)}`)}</span>
        <Health
          ok={status.traffic.available}
          okLabel={t('report.integration.available')}
          badLabel={t('report.integration.trafficOff')}
        />
      </StatusRow>
      <StatusRow icon={Camera} label={t('report.integration.cameras')}>
        <DeviceSummary devices={status.cameras} />
      </StatusRow>
      <StatusRow icon={Scale} label={t('report.integration.scales')}>
        <DeviceSummary devices={status.scales} />
      </StatusRow>
    </ul>
  );
}

export interface IntegrationPanelProps {
  date: string;
  shiftId: string | null;
}

export function IntegrationPanel({ date, shiftId }: IntegrationPanelProps) {
  const t = useT();
  const { token } = useAuth();
  const queryClient = useQueryClient();
  const clock = useClock();
  const internetOnline = clock?.dto.online;
  const [downloading, setDownloading] = useState<ExportKind | null>(null);
  const status = useApiQuery(qk.integration, (api, signal) => api(endpoints.integrationStatus, { signal }), {
    refetchInterval: 5_000,
  });

  // Интернет включили или выключили на пульте — статус каналов меняется сразу, не ждём опроса.
  useEffect(() => {
    if (internetOnline !== undefined) void queryClient.invalidateQueries({ queryKey: qk.integration });
  }, [internetOnline, queryClient]);

  const period = shiftId ?? 'day';
  const requests: Readonly<Record<ExportKind, Omit<DownloadRequest, 'token'>>> = {
    csv: {
      path: '/api/reports/shift.csv',
      query: { date, shiftId: shiftId ?? undefined },
      fallbackName: `tura-zhol-${date}-${period}.csv`,
    },
    onecJson: {
      path: '/api/integration/1c/weighings',
      query: { date, shiftId: shiftId ?? undefined, format: 'json' },
      fallbackName: `tura-zhol-1c-${date}-${period}.json`,
    },
    onecXml: {
      path: '/api/integration/1c/weighings',
      query: { date, shiftId: shiftId ?? undefined, format: 'xml' },
      fallbackName: `tura-zhol-1c-${date}-${period}.xml`,
    },
  };

  const download = async (kind: ExportKind) => {
    setDownloading(kind);
    try {
      await downloadFile({ ...requests[kind], token });
      toast.success(t('report.export.done'));
      if (kind !== 'csv') void queryClient.invalidateQueries({ queryKey: qk.integration });
    } catch (error) {
      console.error('[report] выгрузка не удалась', error);
      toast.error(t('report.export.failed'));
    } finally {
      setDownloading(null);
    }
  };

  const exportButton = (kind: ExportKind, icon: ReactNode) => (
    <Button
      variant="secondary"
      icon={icon}
      loading={downloading === kind}
      disabled={downloading !== null}
      onClick={() => void download(kind)}
    >
      {t(`report.export.${kind}`)}
    </Button>
  );

  return (
    <Card as="section" aria-labelledby="report-integration-title" className="no-print">
      <CardHeader
        title={<span id="report-integration-title">{t('report.integration.title')}</span>}
        subtitle={t('report.integration.subtitle')}
      />
      <div className="flex flex-wrap gap-2">
        {exportButton('csv', <FileSpreadsheet aria-hidden="true" />)}
        {exportButton('onecJson', <FileJson aria-hidden="true" />)}
        {exportButton('onecXml', <FileCode aria-hidden="true" />)}
      </div>
      <div className="mt-4">
        {status.data ? (
          <IntegrationStatusList status={status.data} />
        ) : status.isError ? (
          <p className="text-sm text-danger-ink">{t('report.integration.loadError')}</p>
        ) : (
          <Skeleton className="h-40 w-full" />
        )}
      </div>
    </Card>
  );
}
