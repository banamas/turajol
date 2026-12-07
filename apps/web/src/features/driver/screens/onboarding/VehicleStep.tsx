import { useT } from '@/lib/i18n';
import { useVehicleForm, VehicleForm, VehicleSubmit } from '../../components/VehicleForm';
import { prefsActions } from '../../storage/prefs';
import { ONBOARDING_STEPS, OnboardingLayout } from './OnboardingLayout';

/**
 * Первая машина: номер вводится один раз — дальше камера на КПП узнаёт машину сама.
 * Подсказки «Машина добавлена» нет: переход на следующий шаг и так это подтверждает, а подсказка
 * легла бы на заголовок следующего шага.
 */
export function VehicleStep() {
  const t = useT();
  const form = useVehicleForm((vehicle) => {
    prefsActions.rememberPlate(vehicle.plate);
  });
  return (
    <OnboardingLayout
      title={t('driver.onboarding.vehicle.title')}
      lead={t('driver.onboarding.vehicle.lead')}
      step={{ current: 4, total: ONBOARDING_STEPS }}
      footer={<VehicleSubmit form={form} />}
    >
      <VehicleForm form={form} />
    </OnboardingLayout>
  );
}
