/**
 * Панель камер КПП: «Камеры КПП» (промышленные ANPR-камеры; в демо — реальные фото с номером визита)
 * или «Веб-камера» ноутбука (жюри подносит напечатанный номер). Итог чтения — в главном ответе поста
 * (GateAnswerCard), здесь — изображение. Выбор запоминается на этом компьютере.
 */
import type { PlateReadDTO, VisitDTO } from '@tz/shared';
import { Cctv, Webcam } from 'lucide-react';
import { useState } from 'react';
import { useT } from '@/lib/i18n';
import { readStorage, writeStorage } from '@/lib/storage';
import { Card, Tabs } from '@/ui';
import type { AcceptedPlate } from '../webcam/useWebcamReader';
import { WebcamView } from '../webcam/WebcamView';
import { CctvView } from './CctvView';
import { PhotoCredits } from './PhotoCredits';

type CameraMode = 'cctv' | 'webcam';

const STORAGE_KEY = 'tz.gate.cameraMode';

function readMode(): CameraMode {
  return readStorage(STORAGE_KEY) === 'webcam' ? 'webcam' : 'cctv';
}

export interface CameraPanelProps {
  read: PlateReadDTO | null;
  present: boolean;
  /** Машина чтения уже проехала (датчики полосы): кадр — стоп-кадр. */
  passed: boolean;
  approaching: VisitDTO | null;
  localSnapshot: string | null;
  onWebcamPlate: (plate: AcceptedPlate) => void;
  onWebcamPass: (passCode: string) => void;
}

export function CameraPanel({ onWebcamPlate, onWebcamPass, ...view }: CameraPanelProps) {
  const t = useT();
  const [mode, setMode] = useState<CameraMode>(readMode);
  const changeMode = (next: CameraMode) => {
    setMode(next);
    writeStorage(STORAGE_KEY, next);
  };
  return (
    <Card as="section" aria-label={t('gate.camera.title')} padding="sm" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <Tabs
          label={t('gate.camera.tabsLabel')}
          value={mode}
          onChange={changeMode}
          items={[
            { value: 'cctv', label: t('gate.camera.cctv'), icon: <Cctv aria-hidden="true" /> },
            { value: 'webcam', label: t('gate.camera.webcam'), icon: <Webcam aria-hidden="true" /> },
          ]}
        />
        {mode === 'cctv' && <PhotoCredits />}
      </div>
      {mode === 'cctv' ? (
        <CctvView {...view} />
      ) : (
        <WebcamView onPlate={onWebcamPlate} onPass={onWebcamPass} />
      )}
    </Card>
  );
}
