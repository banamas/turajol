/** Значок светофора с горящей лампой — как на настоящем (красная сверху, зелёная снизу). */
export function TrafficLightIcon({ lit }: { lit: 'red' | 'green' | 'off' | null }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
      <rect x="7" y="2" width="10" height="20" rx="3" fill="#0B1B2E" />
      <circle cx="12" cy="7.5" r="3" fill={lit === 'red' ? '#EF4444' : '#3F3F46'} />
      <circle cx="12" cy="16.5" r="3" fill={lit === 'green' ? '#22C55E' : '#3F3F46'} />
    </svg>
  );
}
