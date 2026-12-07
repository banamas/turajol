/**
 * Запись, шаг 1 — «Что везёте?». Если на машину есть накладные — одно касание по накладной,
 * и груз с поставщиком заполнены. Если нет — сразу список грузов на этом же экране.
 */
import { PackageSearch } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { BookingProgress } from '../../components/BookingProgress';
import { MaterialPicker } from '../../components/MaterialPicker';
import { ScreenLayout } from '../../components/ScreenLayout';
import { VehiclePicker } from '../../components/VehiclePicker';
import { WaybillRow } from '../../components/WaybillCard';
import { useWaybills } from '../../hooks/useBooking';
import { useChosenPlate, useMaterialNavigation } from '../../hooks/useCargo';
import { useVehicles } from '../../hooks/useVehicles';
import { driverPaths } from '../../routes';
import { DSkeleton, ListButton, ListGroup, Note, SectionTitle } from '../../ui';

/** Накладные, по которым груз ещё не сдан. */
const OPEN_WAYBILL_STATUSES = new Set(['issued', 'in_transit']);

function CargoChoice({ plate }: { plate: string }) {
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const pickMaterial = useMaterialNavigation();
  const waybills = useWaybills(plate);
  const open = (waybills.data ?? []).filter((waybill) => OPEN_WAYBILL_STATUSES.has(waybill.status));

  if (waybills.isPending) {
    return (
      <div aria-hidden="true" className="flex flex-col gap-2">
        <DSkeleton className="h-20 rounded-2xl" />
        <DSkeleton className="h-14 rounded-2xl" />
      </div>
    );
  }

  if (open.length === 0) {
    return (
      <>
        <Note className="px-1">{t('driver.booking.noWaybills')}</Note>
        <MaterialPicker onPick={(material) => pickMaterial(plate, material)} />
      </>
    );
  }

  return (
    <section>
      <SectionTitle>{t('driver.booking.waybills')}</SectionTitle>
      <ListGroup>
        {open.map((waybill) => (
          <WaybillRow
            key={waybill.id}
            waybill={waybill}
            onPick={() =>
              navigate(
                driverPaths.bookDay({
                  plate,
                  materialId: waybill.materialId,
                  supplierId: waybill.supplierId,
                  waybillId: waybill.id,
                }),
              )
            }
          />
        ))}
        <ListButton
          icon={PackageSearch}
          title={t('driver.booking.otherCargo')}
          chevron
          onClick={() => navigate(driverPaths.bookMaterial(plate))}
        />
      </ListGroup>
      <Note className="mt-2 px-1">{t('driver.booking.waybillsHint', { plate: f.plate(plate) })}</Note>
    </section>
  );
}

export function BookingCargoScreen() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const vehicles = useVehicles();
  const plate = useChosenPlate(vehicles.data, params.get('plate'));

  if (vehicles.data !== undefined && plate === null) {
    return <Navigate to={`${driverPaths.addVehicle}?next=book`} replace />;
  }

  return (
    <ScreenLayout kind="sub" largeTitle title={t('driver.booking.stepCargo')} above={<BookingProgress step={1} />}>
      {plate === null || vehicles.data === undefined ? (
        <DSkeleton className="h-20 rounded-2xl" />
      ) : (
        <>
          <VehiclePicker
            vehicles={vehicles.data}
            plate={plate}
            onPick={(next) => setParams({ plate: next }, { replace: true })}
            addHref={`${driverPaths.addVehicle}?next=book`}
          />
          <CargoChoice plate={plate} />
        </>
      )}
    </ScreenLayout>
  );
}
