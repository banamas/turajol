import { useNavigate, useSearchParams } from 'react-router';
import { useT } from '@/lib/i18n';
import { useFormat } from '@/lib/useFormat';
import { toast } from '@/ui';
import { ScreenLayout } from '../components/ScreenLayout';
import { useVehicleForm, VehicleForm, VehicleSubmit } from '../components/VehicleForm';
import { driverPaths } from '../routes';

/** «Добавить машину» из профиля или из записи (?next=book — после добавления сразу к записи на этой машине). */
export function AddVehicleScreen() {
  const t = useT();
  const f = useFormat();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toBooking = params.get('next') === 'book';
  const form = useVehicleForm((vehicle) => {
    toast.success(t('driver.onboarding.vehicle.added', { plate: f.plate(vehicle.plate) }));
    navigate(toBooking ? driverPaths.book(vehicle.plate) : driverPaths.profile, { replace: true });
  });

  return (
    <ScreenLayout
      kind="sub"
      largeTitle
      title={t('driver.onboarding.vehicle.title')}
      backTo={toBooking ? driverPaths.home : driverPaths.profile}
      footer={<VehicleSubmit form={form} />}
    >
      <p className="-mt-2 text-ink-muted">{t('driver.onboarding.vehicle.lead')}</p>
      <VehicleForm form={form} />
    </ScreenLayout>
  );
}
