/**
 * «Талон взвешивания» для печати (driver-ux №23): брутто, тара, нетто, вес по накладной и разница,
 * время, весы и подписи. Водителю платят за рейс или тонну — талон нужен ему для споров.
 */
import type { VisitDTO } from '@tz/shared';
import type { ReactNode } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { grossAndTare } from '../weighing';

function Row({ label, children, strong = false }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <tr>
      <th
        scope="row"
        style={{
          textAlign: 'left',
          fontWeight: 400,
          padding: '1.2mm 3mm 1.2mm 0',
          color: '#333333',
          width: '45%',
        }}
      >
        {label}
      </th>
      <td
        style={{ padding: '1.2mm 0', fontWeight: strong ? 800 : 600, fontSize: strong ? '13pt' : undefined }}
      >
        {children}
      </td>
    </tr>
  );
}

export function WeighTicket({ visit, scaleId }: { visit: VisitDTO; scaleId: string }) {
  const t = useT();
  const f = useFormat();
  const { plantName, materialName, scaleName } = useBootstrap();
  const { firstKg, secondKg, netKg, diffKg, diffPct, toleranceKg, verdict } = visit.weights;
  const sides =
    firstKg !== null && secondKg !== null ? grossAndTare(visit.direction, firstKg, secondKg) : null;
  const printedAt = visit.times.weigh2At ?? visit.times.weigh1At ?? visit.times.bookedAt;
  const dash = '—';

  return (
    <article
      style={{
        fontFamily: 'Inter Variable, Arial, sans-serif',
        color: '#000000',
        fontSize: '11pt',
        maxWidth: '150mm',
        margin: '0 auto',
      }}
    >
      <header style={{ borderBottom: '0.6mm solid #000000', paddingBottom: '3mm', marginBottom: '3mm' }}>
        <p style={{ margin: 0, fontSize: '10pt' }}>{plantName()}</p>
        <h1 style={{ margin: '1mm 0 0', fontSize: '18pt', fontWeight: 800 }}>
          {t('scale.ticket.title', { number: visit.number })}
        </h1>
        <p style={{ margin: '1mm 0 0' }}>{`${f.date(printedAt)} ${f.time(printedAt)}`}</p>
      </header>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <Row label={t('scale.ticket.plate')}>
            <span
              style={{ fontFamily: 'ui-monospace, Consolas, monospace', fontSize: '13pt', fontWeight: 800 }}
            >
              {f.plate(visit.plate)}
            </span>
          </Row>
          <Row label={t('scale.ticket.driver')}>{visit.driverName}</Row>
          <Row
            label={t('scale.ticket.material')}
          >{`${materialName(visit.materialId)} · ${t(`scale.direction.${visit.direction}`)}`}</Row>
          <Row label={t('scale.ticket.counterparty')}>{visit.supplierName ?? dash}</Row>
          <Row label={t('scale.ticket.waybill')}>{visit.waybillNumber ?? dash}</Row>
          <Row label={t('scale.ticket.scale')}>{scaleName(visit.weighbridgeId ?? scaleId)}</Row>
          <Row label={t('scale.ticket.first')}>
            {firstKg !== null
              ? `${f.kg(firstKg)} · ${visit.times.weigh1At !== null ? f.time(visit.times.weigh1At) : dash}`
              : dash}
          </Row>
          <Row label={t('scale.ticket.second')}>
            {secondKg !== null
              ? `${f.kg(secondKg)} · ${visit.times.weigh2At !== null ? f.time(visit.times.weigh2At) : dash}`
              : dash}
          </Row>
          <Row label={t('scale.result.gross')}>{sides ? f.kg(sides.grossKg) : dash}</Row>
          <Row label={t('scale.result.tare')}>{sides ? f.kg(sides.tareKg) : dash}</Row>
          <Row label={t('scale.result.net')} strong>
            {netKg !== null ? f.kg(netKg) : dash}
          </Row>
          <Row label={t('scale.result.declared')}>
            {visit.declaredNetKg !== null ? f.kg(visit.declaredNetKg) : dash}
          </Row>
          <Row label={t('scale.ticket.diff')}>
            {diffKg !== null
              ? `${f.kgSigned(diffKg)}${diffPct !== null ? ` (${f.percentSigned(diffPct, 2)})` : ''}`
              : dash}
          </Row>
          <Row label={t('scale.ticket.tolerance')}>
            {toleranceKg !== null ? `± ${f.kg(toleranceKg)}` : dash}
          </Row>
          <Row label={t('scale.ticket.verdict')} strong>
            {t(`scale.verdict.${verdict ?? 'none'}`)}
          </Row>
        </tbody>
      </table>
      <footer
        style={{
          marginTop: '10mm',
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '8mm',
          fontSize: '10pt',
        }}
      >
        <p style={{ margin: 0, borderTop: '0.3mm solid #000000', paddingTop: '1mm' }}>
          {t('scale.ticket.operatorSign')}
        </p>
        <p style={{ margin: 0, borderTop: '0.3mm solid #000000', paddingTop: '1mm' }}>
          {t('scale.ticket.driverSign')}
        </p>
      </footer>
      <p style={{ marginTop: '6mm', fontSize: '8.5pt', color: '#333333' }}>{t('scale.ticket.note')}</p>
    </article>
  );
}
