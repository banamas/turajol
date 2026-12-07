/** Операционные экраны: КПП (номера, подтверждение, QR, шлагбаум) и весовая (очередь, назначение, фиксация). */
import type { Services } from '../../services';
import type { EndpointHandlers } from '../route';

/** Камера браузера (OCR на экране КПП) и ручной ввод не имеют id устройства. */
const BROWSER_CAMERA_ID = 'browser';

export function operationsHandlers(s: Services) {
  return {
    gateState: ({ params }) => s.gate.overview(params.id),
    gatePlateRead: ({ params, body }) =>
      s.gate.handleRead({
        gateId: params.id,
        cameraId: body.cameraId ?? BROWSER_CAMERA_ID,
        raw: body.raw,
        confidence: body.confidence,
        source: body.source,
        recognitionMs: null,
      }),
    gateConfirm: ({ params, body, actor }) => s.gate.confirm(params.id, body.readId, body.visitId, body.action, actor),
    gatePass: ({ params, body }) => s.gate.pass(params.id, body.passCode),
    gateBarrier: ({ params, body }) => s.gate.barrier(params.id, body.action),
    scaleState: ({ params }) => s.weighing.overview(params.id),
    scaleAssign: ({ params, body, actor }) => s.weighing.assign(params.id, body.visitId, actor),
    scaleCapture: ({ params, body, actor }) => {
      const row = s.weighing.capture(params.id, body.visitId, body.manualKg ?? null, actor);
      return s.visits.dto(row.id);
    },
  } satisfies Partial<EndpointHandlers>;
}
