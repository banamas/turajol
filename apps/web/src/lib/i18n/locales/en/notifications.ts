import type ru from '../ru/notifications';

/** «notifications» namespace — messages to the driver. title is short; body carries the parameters. */
export default {
  title: 'Notifications',

  booked: {
    title: 'You’re booked',
    body: 'Window {window}, trip {number}.',
  },
  reminder: {
    title: 'Your window is coming up',
    body: 'Window {window}. Leave on time and you won’t wait at the gate.',
  },
  moved_later: {
    title: 'Window moved — your place is kept',
    body: 'New window {toWindow}. {reasonText}',
    bodyStandby: 'No free windows right now — we’ll take you at the next free time. {reasonText}',
  },
  offer_earlier: {
    title: 'You can come in earlier',
    body: 'Window {toWindow} is free. Answer by {expiresAt} — or keep yours.',
  },
  called: {
    title: 'Go to the gate',
    body: 'You’re expected at {gate}, “Booked” lane.',
  },
  call_reminder: {
    title: 'The gate is waiting for you',
    body: 'Please come to the gate. Can’t make it? Call the dispatcher.',
    bodyExpired: 'The call has expired. You’re back in line — wait for a new call.',
  },
  call_cancelled: {
    title: 'Call cancelled',
    body: 'The dispatcher cancelled your call to the gate. Wait at the parking — your place in line is kept.',
  },
  gate_passed: {
    title: 'Through the gate',
    body: 'Plate {plate} recognised — drive onto the scale.',
  },
  weighed: {
    title: 'Weighed',
    body: 'First weighing: {kg}.',
    bodyNet: 'Net cargo: {netKg}. The receipt is in your trip.',
    bodyControl: 'Control weighing: {kg}. Receipt updated.',
  },
  completed: {
    title: 'Trip complete',
    body: '{minutesOnSite} at the plant. Thank you, safe travels.',
  },
  cancelled: {
    title: 'Booking cancelled',
    body: 'You can book again in the app — it’s free.',
  },
  no_show: {
    title: 'Window missed',
    body: 'You didn’t arrive for window {window}. Book again — it’s free.',
  },
  breakdown_ack: {
    title: 'Your priority is kept',
    body: 'Your window went to others during the repair. Your priority is kept until {priorityUntil}.',
  },
  delay_ack: {
    title: 'Delay noted',
    body: 'New window {window}. Your booking is safe.',
    bodyKept: 'Window {window} is still yours. If it needs to move, we’ll tell you right away.',
  },
  hold: {
    title: 'Check',
    body: 'Please wait here — the dispatcher will sort it out and tell you what’s next.',
  },
  confirm_request: {
    title: 'Confirm “Coming”',
    body: 'Window {window}. Confirm with one tap to keep your place.',
  },
  leave_now: {
    title: 'Time to leave',
    body: 'Leave now to make {slotStart} without waiting at the gate.',
  },
  stop_check: {
    title: 'Your truck is stopped. All OK?',
    body: 'Stopped for {stoppedMin}. Answer: “Driving on”, “Breakdown” or “Resting”.',
  },
  offer_expired: {
    title: 'Offer expired',
    body: 'Your window stays yours.',
  },
  reweigh_scheduled: {
    title: 'Control weighing requested',
    body: 'We’ll reweigh on {scale}. The result goes to your receipt.',
  },
  platform_beam: {
    title: 'Stand fully on the scale',
    body: 'A wheel is on the scale edge. Move a little forward.',
    bodyBack: 'A wheel is past the scale edge. Back up a little.',
  },
  scale_changed: {
    title: 'Drive to another scale',
    body: '{previousScale} is out of service. Drive to {scale}.',
  },
} satisfies typeof ru;
