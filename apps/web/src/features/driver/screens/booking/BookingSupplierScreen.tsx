import { CircleHelp, Factory } from 'lucide-react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useBootstrap } from '@/lib/bootstrap';
import { useT } from '@/lib/i18n';
import { BookingProgress } from '../../components/BookingProgress';
import { ScreenLayout } from '../../components/ScreenLayout';
import { suppliersFor } from '../../hooks/useCargo';
import { driverPaths } from '../../routes';
import { ListButton, ListGroup, SectionTitle } from '../../ui';

/** Запись: откуда груз (сырьё) или куда (продукция). От этого зависит «Выезжайте в …». */
export function BookingSupplierScreen() {
  const t = useT();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { suppliers, materialName, material } = useBootstrap();
  const plate = params.get('plate');
  const materialId = params.get('material');
  if (!plate || !materialId) return <Navigate to={driverPaths.book()} replace />;

  const go = (supplierId: string | null) =>
    navigate(driverPaths.bookDay({ plate, materialId, supplierId, waybillId: null }));

  return (
    <ScreenLayout
      kind="sub"
      largeTitle
      title={t(
        material(materialId)?.direction === 'outbound'
          ? 'driver.booking.stepSupplierOut'
          : 'driver.booking.stepSupplierIn',
      )}
      backTo={driverPaths.bookMaterial(plate)}
      above={<BookingProgress step={1} />}
    >
      <section>
        <SectionTitle>{materialName(materialId)}</SectionTitle>
        <ListGroup>
          {suppliersFor(suppliers, materialId).map((supplier) => (
            <ListButton
              key={supplier.id}
              icon={Factory}
              title={supplier.name}
              subtitle={
                supplier.distanceKm === null ? undefined : (
                  <span className="d-num">{t('driver.booking.distance', { km: supplier.distanceKm })}</span>
                )
              }
              chevron
              onClick={() => go(supplier.id)}
            />
          ))}
          <ListButton icon={CircleHelp} title={t('driver.booking.supplierAny')} chevron onClick={() => go(null)} />
        </ListGroup>
      </section>
    </ScreenLayout>
  );
}
