/**
 * Выбор груза строками списка, сгруппированными по смыслу для водителя:
 * «Привожу сырьё» и «Забираю продукцию». Цветная метка совпадает с цветом материала на схеме завода.
 */
import type { Direction, MaterialDTO } from '@tz/shared';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { ListButton, ListGroup, SectionTitle } from '../ui';

const GROUPS: ReadonlyArray<{
  direction: Direction;
  title: 'driver.booking.inbound' | 'driver.booking.outbound';
}> = [
  { direction: 'inbound', title: 'driver.booking.inbound' },
  { direction: 'outbound', title: 'driver.booking.outbound' },
];

/** Метка цвета груза — того же размера, что иконка строки (24 px), чтобы заголовки стояли ровно. */
function MaterialDot({ color }: { color: string }) {
  return (
    <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center">
      <span className="size-3.5 rounded-full" style={{ backgroundColor: color }} />
    </span>
  );
}

export function MaterialPicker({ onPick }: { onPick: (material: MaterialDTO) => void }) {
  const t = useT();
  const f = useFormat();
  const { materials } = useBootstrap();
  return (
    <div className="flex flex-col gap-5">
      {GROUPS.map(({ direction, title }) => {
        const items = materials.filter((material) => material.direction === direction);
        if (items.length === 0) return null;
        return (
          <section key={direction}>
            <SectionTitle>{t(title)}</SectionTitle>
            <ListGroup>
              {items.map((material) => (
                <ListButton
                  key={material.id}
                  leading={<MaterialDot color={material.color} />}
                  title={f.text(material.name)}
                  chevron
                  onClick={() => onPick(material)}
                />
              ))}
            </ListGroup>
          </section>
        );
      })}
    </div>
  );
}
