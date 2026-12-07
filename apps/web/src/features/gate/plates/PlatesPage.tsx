/**
 * /gate/plates — печатные таблички номеров для живого демо: машины, которых ждём сегодня,
 * карточка номера для жюри и пара номеров «без записи». A4 альбомно, две таблички на лист,
 * номер на всю ширину листа (DEMO.md, «Подготовка»).
 */
import { formatPlate, isValidPlate, normalizePlate, type VisitDTO } from '@tz/shared';
import { ArrowLeft, Plus, Printer } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { Button, ButtonLink, Card, Segmented, TextField } from '@/ui';
import { useGateState } from '../useGate';
import { PrintablePlate } from './PrintablePlate';

/** Ширина таблички на листе A4 альбомной ориентации (297 мм − поля). */
const PRINT_WIDTH_MM = 265;
const PLATES_PER_PAGE = 2;

type DemoPlateKind = 'jury' | 'walkIn';

/**
 * Номера для демо. В карточке жюри нет букв O, I, B, S, Z, G, Q, D — их OCR путает с цифрами
 * (DEMO.md). Номера «без записи» — для показа машины, которой нет в очереди.
 */
const DEMO_PLATES: ReadonlyArray<{ plate: string; kind: DemoPlateKind }> = [
  { plate: '347KTX02', kind: 'jury' },
  { plate: '512KMH09', kind: 'walkIn' },
  { plate: '718HPX14', kind: 'walkIn' },
];

interface PlateItem {
  plate: string;
  caption: string;
}

function visitCaption(
  visit: VisitDTO,
  materialName: (id: string) => string,
  window: (a: number, b: number) => string,
): string {
  const slot =
    visit.slotStart !== null && visit.slotEnd !== null ? window(visit.slotStart, visit.slotEnd) : null;
  return [materialName(visit.materialId), visit.supplierName, slot].filter(Boolean).join(' · ');
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

function usePlateItems(gateId: string, extra: readonly string[]): PlateItem[] {
  const t = useT();
  const f = useFormat();
  const { materialName } = useBootstrap();
  const { data } = useGateState(gateId);
  return useMemo(() => {
    const items = new Map<string, PlateItem>();
    for (const { plate, kind } of DEMO_PLATES)
      items.set(plate, { plate, caption: t(`gate.plates.demo.${kind}`) });
    for (const visit of data?.expected ?? []) {
      const plate = normalizePlate(visit.plate);
      items.set(plate, { plate, caption: visitCaption(visit, materialName, f.window) });
    }
    for (const plate of extra)
      if (!items.has(plate)) items.set(plate, { plate, caption: t('gate.plates.custom') });
    return [...items.values()];
  }, [data?.expected, extra, t, f, materialName]);
}

export function PlatesPage({ gateId }: { gateId: string }) {
  const t = useT();
  const [extra, setExtra] = useState<string[]>([]);
  // По умолчанию печатаем только номера сценария демо: 64 таблички «всех ожидаемых» — это 32 листа.
  const [included, setIncluded] = useState<ReadonlySet<string>>(
    () => new Set(DEMO_PLATES.map((item) => item.plate)),
  );
  const [copies, setCopies] = useState<'1' | '2'>('2');
  const [draft, setDraft] = useState('');
  const items = usePlateItems(gateId, extra);
  const selected = items.filter((item) => included.has(item.plate));
  const printed = selected.flatMap((item) => Array.from({ length: Number(copies) }, () => item));

  const toggle = (plate: string) =>
    setIncluded((current) => {
      const next = new Set(current);
      if (next.has(plate)) next.delete(plate);
      else next.add(plate);
      return next;
    });

  const addPlate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const plate = normalizePlate(draft);
    if (!isValidPlate(plate)) return;
    setExtra((list) => (list.includes(plate) ? list : [...list, plate]));
    setIncluded((current) => new Set(current).add(plate));
    setDraft('');
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 print:max-w-none print:p-0">
      {/* Лист A4 альбомно — только пока открыта эта страница. */}
      <style>{'@page { size: A4 landscape; margin: 12mm 16mm; }'}</style>

      <Card className="no-print flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold">{t('gate.plates.title')}</h1>
            <p className="mt-1 max-w-3xl text-ink-muted">{t('gate.plates.description')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink to=".." relative="path" variant="secondary" icon={<ArrowLeft aria-hidden="true" />}>
              {t('gate.plates.back')}
            </ButtonLink>
            <Button
              icon={<Printer aria-hidden="true" />}
              disabled={printed.length === 0}
              onClick={() => window.print()}
            >
              {t('gate.plates.print', { count: printed.length })}
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <Segmented
            label={t('gate.plates.copies')}
            value={copies}
            onChange={setCopies}
            options={[
              { value: '1', label: t('gate.plates.copiesOne') },
              { value: '2', label: t('gate.plates.copiesTwo') },
            ]}
          />
          <form onSubmit={addPlate} className="flex items-end gap-2">
            <TextField
              label={t('gate.plates.add')}
              value={draft}
              onChange={(event) => setDraft(event.target.value.toUpperCase())}
              placeholder="347 KTX 02"
              autoComplete="off"
              maxLength={16}
            />
            <Button
              type="submit"
              variant="secondary"
              icon={<Plus aria-hidden="true" />}
              disabled={!isValidPlate(normalizePlate(draft))}
            >
              {t('gate.plates.addButton')}
            </Button>
          </form>
        </div>
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <li key={item.plate}>
              <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-line px-3 py-2 hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={included.has(item.plate)}
                  onChange={() => toggle(item.plate)}
                  className="size-5 accent-primary"
                />
                <span className="shrink-0 whitespace-nowrap font-mono font-bold">
                  {formatPlate(item.plate)}
                </span>
                <span className="min-w-0 truncate text-sm text-ink-muted">{item.caption}</span>
              </label>
            </li>
          ))}
        </ul>
        <p className="text-sm text-ink-subtle">{t('gate.plates.printHint')}</p>
      </Card>

      <div className="flex flex-col gap-8 overflow-x-auto print:gap-0 print:overflow-visible">
        {chunk(printed, PLATES_PER_PAGE).map((page, pageIndex) => (
          <section
            key={pageIndex}
            className="flex flex-col items-center gap-10 rounded-xl bg-white p-6 shadow-card print:break-after-page print:rounded-none print:p-0 print:shadow-none"
          >
            {page.map((item, index) => (
              <figure key={`${item.plate}-${index}`} className="flex flex-col items-center gap-2">
                <PrintablePlate plate={item.plate} widthMm={PRINT_WIDTH_MM} />
                <figcaption className="text-sm text-[#333333]">{item.caption}</figcaption>
              </figure>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
