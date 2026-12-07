import { Navigate, useSearchParams } from 'react-router';
import { useT } from '@/lib/i18n';
import { BookingProgress } from '../../components/BookingProgress';
import { MaterialPicker } from '../../components/MaterialPicker';
import { ScreenLayout } from '../../components/ScreenLayout';
import { useMaterialNavigation } from '../../hooks/useCargo';
import { driverPaths } from '../../routes';

/** Запись: выбор груза вручную (когда накладной нет или она на другой груз). */
export function BookingMaterialScreen() {
  const t = useT();
  const [params] = useSearchParams();
  const pickMaterial = useMaterialNavigation();
  const plate = params.get('plate');
  if (!plate) return <Navigate to={driverPaths.book()} replace />;

  return (
    <ScreenLayout
      kind="sub"
      largeTitle
      title={t('driver.booking.stepMaterial')}
      backTo={driverPaths.book(plate)}
      above={<BookingProgress step={1} />}
    >
      <MaterialPicker onPick={(material) => pickMaterial(plate, material)} />
    </ScreenLayout>
  );
}
