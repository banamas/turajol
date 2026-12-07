import { useEffect, useRef, useState } from 'react';

const DEFAULT_TTL_MS = 6_000;

/**
 * id, появившиеся после первого показа списка, — «свежие» несколько секунд (подсветка новой тревоги
 * или решения ИИ). Всё, что было на экране при открытии, свежим не считается — иначе вспыхнет весь список.
 */
export function useFreshIds(ids: readonly string[], ttlMs = DEFAULT_TTL_MS): ReadonlySet<string> {
  const seen = useRef<Set<string> | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [fresh, setFresh] = useState<ReadonlySet<string>>(() => new Set());
  const signature = ids.join('|');

  useEffect(() => {
    if (seen.current === null) {
      seen.current = new Set(ids);
      return;
    }
    const known = seen.current;
    const added = ids.filter((id) => !known.has(id));
    if (added.length === 0) return;
    for (const id of added) known.add(id);
    setFresh((current) => new Set([...current, ...added]));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setFresh((current) => {
        const next = new Set(current);
        for (const id of added) next.delete(id);
        return next;
      });
    }, ttlMs);
    timers.current.add(timer);
    // Зависим от signature, а не от массива ids: новый массив приходит на каждом рендере.
  }, [signature, ttlMs]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) clearTimeout(timer);
    };
  }, []);

  return fresh;
}
