/**
 * Поток веб-камеры (getUserMedia) с понятными причинами отказа.
 * Браузер даёт камеру только на localhost или по HTTPS — на демо КПП открываем через localhost.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraErrorReason = 'insecure' | 'unsupported' | 'denied' | 'not_found' | 'busy' | 'unknown';

export type CameraState =
  | { status: 'starting' }
  | { status: 'live'; width: number; height: number }
  | { status: 'error'; reason: CameraErrorReason };

export interface CameraDevice {
  deviceId: string;
  label: string;
}

export interface CameraStream {
  state: CameraState;
  /** Повесить на <video>: поток подключится сам. */
  videoRef: (element: HTMLVideoElement | null) => void;
  /** Текущий элемент <video> — для захвата кадров. */
  getVideo: () => HTMLVideoElement | null;
  devices: readonly CameraDevice[];
  /** Выбранная камера; null — камера по умолчанию. */
  deviceId: string | null;
  selectDevice: (deviceId: string | null) => void;
  restart: () => void;
}

function errorReason(error: unknown): CameraErrorReason {
  if (!(error instanceof DOMException)) return 'unknown';
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'not_found';
    case 'NotReadableError':
    case 'AbortError':
      return 'busy';
    default:
      return 'unknown';
  }
}

function initialState(): CameraState {
  if (!window.isSecureContext) return { status: 'error', reason: 'insecure' };
  if (!navigator.mediaDevices?.getUserMedia) return { status: 'error', reason: 'unsupported' };
  return { status: 'starting' };
}

async function listCameras(): Promise<CameraDevice[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices
    .filter((device) => device.kind === 'videoinput')
    .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `#${index + 1}` }));
}

/** 1280×720 — компромисс между чёткостью символов и скоростью распознавания (research §5.1). */
function constraints(deviceId: string | null): MediaStreamConstraints {
  return {
    audio: false,
    video: {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'environment' }),
    },
  };
}

export function useCameraStream(): CameraStream {
  const [state, setState] = useState<CameraState>(initialState);
  const [devices, setDevices] = useState<readonly CameraDevice[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const videoElement = useRef<HTMLVideoElement | null>(null);
  const stream = useRef<MediaStream | null>(null);

  const attach = useCallback((video: HTMLVideoElement | null, media: MediaStream | null) => {
    if (!video || !media || video.srcObject === media) return;
    video.srcObject = media;
    void video.play().catch(() => undefined);
  }, []);

  const videoRef = useCallback(
    (element: HTMLVideoElement | null) => {
      videoElement.current = element;
      attach(element, stream.current);
    },
    [attach],
  );

  useEffect(() => {
    if (initialState().status === 'error') return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia(constraints(deviceId))
      .then(async (media) => {
        if (cancelled) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }
        stream.current = media;
        attach(videoElement.current, media);
        const settings = media.getVideoTracks()[0]?.getSettings();
        setState({ status: 'live', width: settings?.width ?? 1280, height: settings?.height ?? 720 });
        // Названия камер браузер раскрывает только после разрешения — поэтому список запрашиваем здесь.
        const cameras = await listCameras();
        if (!cancelled) setDevices(cameras);
      })
      .catch((error: unknown) => {
        if (!cancelled) setState({ status: 'error', reason: errorReason(error) });
      });
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      if (videoElement.current) videoElement.current.srcObject = null;
    };
  }, [deviceId, attempt, attach]);

  return {
    state,
    videoRef,
    getVideo: () => videoElement.current,
    devices,
    deviceId,
    selectDevice: (id) => {
      setState(initialState());
      setDeviceId(id);
    },
    restart: () => {
      setState(initialState());
      setAttempt((n) => n + 1);
    },
  };
}
