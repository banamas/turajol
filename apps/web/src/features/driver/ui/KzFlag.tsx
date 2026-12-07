/** Флаг Казахстана (упрощённый): голубое поле, солнце, степной орёл, орнамент у древка. */
export function KzFlag({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 30 15" aria-hidden="true" className={className}>
      <rect width="30" height="15" rx="1.5" fill="#00AFCA" />
      <rect x="1.2" y="0.8" width="1.4" height="13.4" fill="#FEC50C" opacity="0.9" />
      <circle cx="16.5" cy="6.2" r="3" fill="#FEC50C" />
      <path d="M11 10.3c2.2-.9 3.9-.7 5.5.3 1.6-1 3.3-1.2 5.5-.3-1.7 1.4-3.6 1.8-5.5 1.1-1.9.7-3.8.3-5.5-1.1z" fill="#FEC50C" />
    </svg>
  );
}
