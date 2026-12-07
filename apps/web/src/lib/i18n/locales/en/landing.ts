import type ru from '../ru/landing';

export default {
  hero: {
    title: 'TuraJol — the road without queues',
    lead: 'Window booking, a gate camera, automatic scales and a shift report. Site: {plant}.',
  },
  roles: {
    title: 'Choose a workplace',
    driver: { title: 'Driver', desc: 'Book a window, arrival time, call to the gate' },
    dispatcher: { title: 'Dispatcher', desc: 'Map, queue and AI decisions' },
    gate: { title: 'Gate', desc: 'Who to let in, who is next' },
    scale: { title: 'Weighbridge', desc: 'Who is on the scale, does the weight match the waybill' },
    report: { title: 'Report', desc: 'Is it better, and where do we lose money' },
    demo: { title: 'Demo console', desc: 'Time, scenarios, day reset' },
    split: { title: 'Jury screen', desc: 'Driver phone and a workplace side by side' },
  },
  qr: {
    title: 'Scan to become a driver',
    hint: 'Point your phone camera and open the link. Nothing to install.',
    alt: 'QR code: driver app at {url}',
    address: 'Server address',
  },
  demo: {
    badge: 'Demo mode',
    hint: 'Staff sign in without a PIN',
  },
  author: 'Project author',
} satisfies typeof ru;
