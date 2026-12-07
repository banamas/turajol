/** Надпись посреди кадра: «Машин на въезде нет», «Кадра нет — номер ввели вручную». */
export function FrameMessage({ title, hint }: { title: string; hint?: string | null }) {
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center p-6 text-center">
      <div className="flex max-w-md flex-col gap-1 rounded-lg bg-black/55 px-4 py-3 text-white backdrop-blur-[2px]">
        <p className="text-base font-semibold">{title}</p>
        {hint && <p className="text-sm text-white/70">{hint}</p>}
      </div>
    </div>
  );
}
