/**
 * Вкладка «Рейс» — приложение вокруг карты, как Яндекс Про: карта на весь экран (где я, куда ехать,
 * сколько осталось), сверху плашка статуса и кнопки «Диспетчер» / «Моё место», снизу шторка этапа.
 * Карта создаётся один раз: смена этапа, GPS и шторка передают ей только новую сцену.
 * Экран живёт всё время работы приложения (оболочка рисует его вне маршрутов): на других вкладках
 * он скрыт (active = false), и при возвращении карта уже на месте — без пустого экрана.
 */
import { useBootstrap } from '@/lib/bootstrap';
import { useCurrentVisit } from '../hooks/useCurrentVisit';
import { useNotifications } from '../hooks/useNotifications';
import { ActiveTripSheet } from '../trip/stage/ActiveTripSheet';
import { ErrorSheet, LoadingSheet, NoTripSheet } from '../trip/stage/NoTripSheet';
import { TripMapLayout } from '../trip/TripMapLayout';
import { useMapLabels } from '../trip/useMapLabels';
import { useTripGeo, useTripScene } from '../trip/useTripScene';

export function HomeScreen({ active }: { active: boolean }) {
  const current = useCurrentVisit();
  const { notifications } = useNotifications();
  const { materials } = useBootstrap();
  const visit = current.data?.visit ?? null;
  const upcoming = current.data?.upcoming ?? [];
  const geo = useTripGeo();
  const scene = useTripScene(geo, visit);
  const labels = useMapLabels(visit, scene);

  let sheet;
  if (current.data === undefined) sheet = current.isError ? <ErrorSheet /> : <LoadingSheet />;
  else if (visit === null) sheet = <NoTripSheet />;
  else sheet = <ActiveTripSheet visit={visit} upcoming={upcoming} notifications={notifications} dataAt={current.dataUpdatedAt} />;

  return (
    <TripMapLayout
      geo={geo}
      scene={scene}
      labels={labels}
      plate={visit?.plate ?? null}
      vehicleType={visit?.vehicleType ?? null}
      materials={materials}
      active={active}
    >
      {sheet}
    </TripMapLayout>
  );
}
