import type ru from '../ru/alerts';
import { plural } from '../../plural';

/** Alerts. Numbers in parameters arrive already formatted (kg, %, ₸, time). */
export default {
  title: 'Alerts',
  severity: {
    info: 'Info',
    warning: 'Attention',
    critical: 'Critical',
  },
  status: {
    open: 'New',
    ack: 'Acknowledged',
    resolved: 'Resolved',
  },
  trips: plural({ one: '{count} trip', other: '{count} trips' }),
  trucks: plural({ one: '{count} truck', other: '{count} trucks' }),
  actions: {
    scale: 'Weighbridge',
  },

  weight_discrepancy: {
    title: 'Weight does not match the waybill',
    text: 'Delivered {net} — {diff} less than the waybill ({declared}); tolerance {tolerance}.',
    textOver: 'Delivered {net} — {diff} more than the waybill ({declared}); tolerance {tolerance}.',
    loss: 'Overpayment ≈{kzt}.',
    plain: 'The net weight does not match the waybill — check the trip.',
  },
  tare_anomaly: {
    title: 'Unusual truck tare',
    text: 'Tare {tare}, usually {median} for this truck: deviation {delta}.',
    plain: "The truck's tare differs noticeably from its usual tare.",
  },
  supplier_bias: {
    title: 'Systematic weight inflation',
    text: '{supplier} keeps delivering less than the waybill says: {shift} on average over {trips}.',
    loss: 'Loss ≈{tonnes}, ≈{kzt}.',
    plain: 'The supplier keeps inflating waybill weights slightly.',
  },
  late_risk: {
    title: 'Risk of delay',
    text: 'Arrives {eta}, window {window}: risk of delay {risk}.',
    plain: 'The truck will probably miss its window.',
  },
  breakdown: {
    title: 'Breakdown on the road',
    text: "The driver reported a breakdown. The window was released, the driver's priority is kept.",
    plain: "The driver reported a breakdown. The window was released, the driver's priority is kept.",
  },
  stopped_vehicle: {
    title: 'Truck stopped for a long time',
    text: 'Stopped for {duration}, {distance} from the plant. The driver was asked "Is everything OK?".',
    plain: 'The truck has been stopped on the road for a long time. The driver was asked "Is everything OK?".',
  },
  unknown_plate: {
    title: 'Plate not found in bookings',
    text: 'The camera read {plate}, but no booked truck has this plate.',
    plain: 'A truck without a booking is at the gate — register it or deny entry.',
  },
  low_confidence_read: {
    title: 'Camera unsure about the plate',
    text: 'Read "{raw}" with {confidence} confidence — the guard confirms manually.',
    plain: 'The camera cannot see the plate well — the guard confirms manually.',
  },
  stock_low: {
    title: 'Raw material running low',
    text: '{material}: minimum in ≈{hours}, {stock} in stock. Trucks with this material get priority.',
    textMaterial: '{material}: stock is close to the minimum. Trucks with this material get priority.',
    plain: 'A raw material is running low. Trucks bringing it get priority.',
  },
  silo_full: {
    title: 'Product storage filling up',
    text: '{material}: full in ≈{hours}. Trucks are needed for shipment.',
    textMaterial: '{material}: storage is almost full. Trucks are needed for shipment.',
    plain: 'Product storage is almost full. Trucks are needed for shipment.',
  },
  no_show: {
    title: 'Truck did not arrive',
    text: 'Window {window} has passed, the truck is not here and the driver does not answer. The window went to other trucks.',
    plain: 'The truck did not arrive for its window. The window went to other trucks.',
  },
  call_expired: {
    title: 'Called truck did not come',
    text: 'Called to the gate at {time}, but the truck did not come. Calling the next one.',
    plain: 'The truck was called to the gate but did not come. Calling the next one.',
  },
  overstay: {
    title: 'On site too long',
    text: 'The truck has been on site for {duration}.',
    plain: 'The truck has been on site too long — check what happened.',
  },
  overload: {
    title: 'Overload',
    text: 'Gross {gross} with limit {limit}: {over} over. The driver was warned about road fines.',
    plain: 'Gross weight is above the legal limit. The driver was warned about road fines.',
  },
  manual_weight: {
    title: 'Weight entered manually',
    text: 'The operator entered {kg} manually — check the reason.',
    plain: 'The weight was entered manually — check the reason.',
  },
  reweigh_request: {
    title: 'Driver disputes the weight',
    text: 'The driver disagrees with the weight — a control re-weighing is scheduled.',
    plain: 'The driver disagrees with the weight — a control re-weighing is scheduled.',
  },
  platform_beam: {
    title: 'Wheel on the scale edge',
    text: '{scale}: the truck is not fully on the platform — the weight is not recorded, it would be too low. The driver was told: “{hint}”. If that does not help, use the loudspeaker.',
    textNoDriver:
      '{scale}: the truck is not fully on the platform — the weight is not recorded, it would be too low. The system does not know whose truck it is — tell the driver over the loudspeaker: “{hint}”.',
    plain: 'The truck is not fully on the scale — the weight is not recorded, it would be too low. Ask the driver to stand fully on the platform.',
    forward: 'move a little forward',
    back: 'back up a little',
  },
  scale_offline: {
    title: 'Scale offline',
    text: '{scale}: no link to the terminal — weights cannot be recorded. {trucks} from the queue sent to {target}, drivers notified. Check the terminal power and cable.',
    textEmpty: '{scale}: no link to the terminal — weights cannot be recorded. New trucks go to {target}. Check the terminal power and cable.',
    textNoTarget: '{scale}: no link to the terminal — weights cannot be recorded, and no other scale is working. Check the terminal power and cable.',
    onPlatform: 'Truck {plate} on the platform will be weighed when the link is back — or enter the weight manually.',
    plain: 'The scale has no link to its terminal — weights cannot be recorded there. The queue was sent to the other scale. Check the terminal power and cable.',
  },
} satisfies typeof ru;
