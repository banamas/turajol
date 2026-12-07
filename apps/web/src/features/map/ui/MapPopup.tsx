/**
 * Всплывающая карточка, привязанная к точке карты (popup MapLibre), с содержимым на React:
 * MapLibre держит рамку и «хвостик», а внутрь через портал рисуется обычный компонент.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { LonLat } from '../geo/geodesy';
import type { MapController } from '../engine/MapController';

export interface MapPopupProps {
  readonly controller: MapController;
  readonly at: LonLat;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

export function MapPopup({ controller, at, onClose, children }: MapPopupProps) {
  const [container] = useState(() => document.createElement('div'));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const atRef = useRef(at);
  const popupRef = useRef<ReturnType<MapController['openPopup']> | null>(null);

  useEffect(() => {
    const popup = controller.openPopup(atRef.current, container, () => closeRef.current());
    popupRef.current = popup;
    return () => {
      popup.remove();
      popupRef.current = null;
    };
  }, [controller, container]);

  // Точку меняем без пересоздания карточки.
  useEffect(() => {
    atRef.current = at;
    popupRef.current?.setLngLat(at);
  }, [at]);

  return createPortal(children, container);
}
