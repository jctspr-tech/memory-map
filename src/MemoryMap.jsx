import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { X } from 'lucide-react';
import { Button } from './components/ui/button.jsx';
import { Badge } from './components/ui/badge.jsx';
import { Alert, AlertDescription } from './components/ui/alert.jsx';

const TILE_URL = 'https://tiles.stadiamaps.com/tiles/alidade_smooth_dark/{z}/{x}/{y}{r}.png';

function memoryStarIcon(selected = false) {
  return L.divIcon({
    className: 'memory-marker',
    html: `<span class="memory-star${selected ? ' is-selected' : ''}" aria-hidden="true"><svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg"><ellipse class="memory-star-orbit" cx="32" cy="32" rx="28" ry="14" transform="rotate(-28 32 32)" stroke="currentColor" stroke-width=".8"/><path d="M31 5C32 22 34 28 39 29L59 32L40 35C35 36 34 43 32 60C30 43 29 37 24 35L5 32L24 29C29 27 30 21 31 5Z" fill="currentColor" stroke="#F4F1FA" stroke-width=".65"/><path d="M19 18L25 24M43 19L39 24M45 45L40 40M18 45L24 39" stroke="currentColor" stroke-width="1" stroke-linecap="round" opacity=".65"/><path d="M31 21L34 29L43 32L34 34L32 44L29 34L21 32L29 29Z" fill="#F4F1FA"/><circle cx="32" cy="32" r="2" fill="#FFFFFF"/></svg></span>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

export default function MemoryMap({ places, selectedPlaceId, draftPoint, picking, editing, saving, focusPlace, onPoint, onPlace, onFinishPicking, trail = [], trailColor, filterKey = '' }) {
  const element = useRef(null);
  const map = useRef(null);
  const markers = useRef(null);
  const draftMarker = useRef(null);
  const tileLayer = useRef(null);
  const trailLayer = useRef(null);
  const fittedFilter = useRef('');
  const failedBatch = useRef(false);
  const helpButton = useRef(null);
  const closeHelpButton = useRef(null);
  const focusHelpControl = useRef(false);
  const handlers = useRef({ onPoint, onPlace, onFinishPicking, picking, saving });
  handlers.current = { onPoint, onPlace, onFinishPicking, picking, saving };
  const [tileError, setTileError] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(true);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const modeLabel = picking ? 'Выбор места' : editing ? 'Форма воспоминания открыта' : 'Ваши места на карте';

  useEffect(() => {
    if (focusHelpControl.current) {
      (instructionsOpen ? closeHelpButton : helpButton).current?.focus({ preventScroll: true });
      focusHelpControl.current = false;
    }
  }, [instructionsOpen]);

  function setHelpOpen(open) {
    focusHelpControl.current = true;
    setInstructionsOpen(open);
  }

  useEffect(() => {
    const instance = L.map(element.current, {
      center: [55.7512, 37.6184], zoom: 11, minZoom: 2, maxZoom: 19,
      worldCopyJump: true,
    });
    map.current = instance;
    instance.attributionControl.setPrefix('<a href="https://leafletjs.com" title="A JavaScript library for interactive maps">Leaflet</a>');
    const tiles = L.tileLayer(TILE_URL, {
      maxZoom: 19,
      // Request only the visible view; leave normal HTTP caching to the browser.
      updateWhenIdle: true,
      keepBuffer: 0,
      attribution: '&copy; <a href="https://stadiamaps.com/attribution/">Stadia Maps</a> &copy; <a href="https://openmaptiles.org/">OpenMapTiles</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(instance);
    tileLayer.current = tiles;
    tiles.on('loading', () => {
      failedBatch.current = false;
      setTilesLoading(true);
    });
    tiles.on('load', () => {
      setTilesLoading(false);
      setTileError(failedBatch.current);
    });
    tiles.on('tileerror', () => {
      failedBatch.current = true;
      setTileError(true);
    });
    instance.zoomControl.setPosition('bottomleft');
    instance.zoomControl.getContainer().querySelector('.leaflet-control-zoom-in').setAttribute('aria-label', 'Приблизить карту');
    instance.zoomControl.getContainer().querySelector('.leaflet-control-zoom-out').setAttribute('aria-label', 'Отдалить карту');
    trailLayer.current = L.layerGroup().addTo(instance);
    markers.current = L.layerGroup().addTo(instance);
    instance.on('click', (event) => {
      if (!handlers.current.saving) handlers.current.onPoint(event.latlng.wrap());
    });
    const observer = new ResizeObserver(() => instance.invalidateSize({ pan: true, animate: false }));
    observer.observe(element.current);
    return () => {
      observer.disconnect();
      instance.remove();
      map.current = null;
      draftMarker.current = null;
    };
  }, []);

  useEffect(() => {
    markers.current.clearLayers();
    places.forEach((place) => {
      const canSelect = !editing || picking;
      const marker = L.marker([place.lat, place.lng], {
        icon: memoryStarIcon(place.id === selectedPlaceId),
        keyboard: canSelect, interactive: canSelect,
        title: `${picking ? 'Выбрать место' : editing ? 'Место' : 'Открыть посещения'}: ${place.name}`,
        alt: `Место: ${place.name}`, riseOnHover: true,
      });
      const label = document.createElement('span');
      label.textContent = place.name;
      marker.bindTooltip(label, { direction: 'top', offset: [0, -28] });
      marker.on('click', () => {
        if (!handlers.current.saving) handlers.current.onPlace(place.id);
      });
      marker.addTo(markers.current);
      if (canSelect) marker.getElement()?.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        if (!handlers.current.saving) handlers.current.onPlace(place.id);
      });
    });
  }, [places, selectedPlaceId, editing, picking]);

  useEffect(() => {
    trailLayer.current.clearLayers();
    if (!editing && trail.length > 1 && trailColor) {
      // Follow the nearest wrapped longitude across the date line.
      const points = trail.map(([lat, lng], i) => {
        if (!i) return [lat, lng];
        let longitude = lng;
        while (longitude - trail[0][1] > 180) longitude -= 360;
        while (longitude - trail[0][1] < -180) longitude += 360;
        return [lat, longitude];
      });
      const rgb = trailColor.slice(1).match(/../g).map((part) => parseInt(part, 16));
      const halo = rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 < 110 ? '#F4F1FA' : '#080811';
      L.polyline(points, { color: trailColor, weight: 12, opacity: .35, interactive: false, className: 'memory-trail-glow' }).addTo(trailLayer.current);
      L.polyline(points, { color: halo, weight: 5, opacity: .9, interactive: false }).addTo(trailLayer.current);
      L.polyline(points, { color: trailColor, weight: 2.5, opacity: 1, interactive: false, lineCap: 'round', className: 'memory-trail-core' }).addTo(trailLayer.current);
    }
    if (!editing && filterKey !== fittedFilter.current) {
      fittedFilter.current = filterKey;
      if (trail.length) map.current.fitBounds(L.latLngBounds(trail), { padding: [45, 45], maxZoom: 13, animate: false });
    }
  }, [trail, trailColor, filterKey, editing]);

  useEffect(() => {
    if (draftMarker.current) {
      draftMarker.current.remove();
      draftMarker.current = null;
    }
    if (draftPoint) {
      draftMarker.current = L.marker([draftPoint.lat, draftPoint.lng], {
        icon: memoryStarIcon(true), keyboard: false, interactive: false,
      }).addTo(map.current);
    }
  }, [draftPoint]);

  useEffect(() => {
    if (focusPlace) map.current.setView([focusPlace.lat, focusPlace.lng], Math.max(map.current.getZoom(), 13));
  }, [focusPlace]);

  useEffect(() => {
    if (picking) element.current.focus();
  }, [picking]);

  function useCenter() {
    if (!saving) onPoint(map.current.getCenter().wrap());
  }

  return <section className={`map-region ${picking ? 'is-picking' : ''}`} aria-label="Карта мест">
    <div ref={element} className="map-canvas" role="region" aria-label="Интерактивная карта. Стрелки перемещают карту, плюс и минус меняют масштаб."
      aria-describedby={instructionsOpen ? 'map-mode map-instructions' : 'map-mode'} onKeyDown={(event) => {
        if (event.target === element.current && event.key === 'Enter' && (!editing || picking)) {
          event.preventDefault();
          useCenter();
        }
        if (picking && event.key === 'Escape') {
          event.preventDefault();
          onFinishPicking();
        }
      }} />
    <div className={`map-help ${instructionsOpen ? 'is-open' : ''}`}
      onClick={(event) => event.stopPropagation()} onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
      <div className="map-help-bar">
        <Badge variant="outline" className="map-mode" id="map-mode">{modeLabel}</Badge>
        {instructionsOpen ? <Button ref={closeHelpButton} variant="ghost" type="button" className="map-help-close"
          aria-label="Скрыть подсказку" aria-controls="map-instructions" aria-expanded={true} onClick={() => setHelpOpen(false)}>
          <X aria-hidden="true" />
        </Button> : <Button ref={helpButton} variant="outline" type="button" className="map-help-toggle"
          aria-controls="map-instructions" aria-expanded={false} onClick={() => setHelpOpen(true)}>Подсказка</Button>}
      </div>
      <div className="map-instructions" id="map-instructions" hidden={!instructionsOpen}>
        <span>{picking ? 'Нажмите свободную точку или существующее место. Можно выбрать центр под прицелом.' : editing ? 'Для выбора или изменения точки нажмите соответствующую кнопку в форме. Сейчас нажатия на карту не меняют место.' : 'Нажмите на карту, чтобы добавить место. На звезду, чтобы открыть посещения места.'}</span>
        <span className="keyboard-hint">{editing && !picking ? 'Стрелки и + / − перемещают и масштабируют карту. Выбор места сейчас выключен.' : 'Клавиатура: фокус на карте → стрелки и + / − → Enter для выбора центра.'}</span>
      </div>
    </div>
    {picking && <>
      <div className="map-crosshair" aria-hidden="true">+</div>
      <div className="pick-actions">
        <Button type="button" className="primary" onClick={useCenter} disabled={saving}>Выбрать центр карты</Button>
        <Button variant="outline" type="button" onClick={onFinishPicking}>Вернуться к форме</Button>
      </div>
    </>}
    {tileError ? <Alert className="tile-message" role={undefined}><AlertDescription className="message-copy">
      <p role="status">{tilesLoading ? 'Повторяем загрузку карты…' : 'Не удалось загрузить часть карты. Проверьте интернет. Введенные данные остаются в форме.'}</p>
      <Button variant="outline" type="button" disabled={tilesLoading} onClick={() => tileLayer.current.redraw()}>Повторить загрузку карты</Button>
    </AlertDescription></Alert> :
      tilesLoading && <div className="tile-message" role="status">Загрузка карты…</div>}
  </section>;
}
