import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, MapPin, RotateCcw } from 'lucide-react';

export interface MapMarkerItem {
  id: string;
  title: string;
  subtitle: string;
  priceLabel: string;
  latitude: number;
  longitude: number;
  accent?: 'sale' | 'rental';
}

const AP_CENTER: [number, number] = [16.5062, 80.648];
const AP_DEFAULT_ZOOM = 7;

const AP_QUICK_CITIES: { name: string; lat: number; lng: number; zoom: number }[] = [
  { name: 'Visakhapatnam', lat: 17.6868, lng: 83.2185, zoom: 11 },
  { name: 'Vijayawada', lat: 16.5062, lng: 80.648, zoom: 12 },
  { name: 'Guntur', lat: 16.3067, lng: 80.4365, zoom: 12 },
  { name: 'Tirupati', lat: 13.6288, lng: 79.4192, zoom: 12 },
  { name: 'Nellore', lat: 14.4426, lng: 79.9865, zoom: 12 },
  { name: 'Kurnool', lat: 15.8281, lng: 78.0373, zoom: 12 },
  { name: 'Rajahmundry', lat: 17.0005, lng: 81.804, zoom: 12 },
  { name: 'Kakinada', lat: 16.9891, lng: 82.2475, zoom: 12 },
];

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const r = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return r * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function makePinIcon(color: string, label?: string) {
  return L.divIcon({
    className: 'custom-leaflet-pin',
    html: `<div style="display:flex;flex-direction:column;align-items:center;transform:translate(-50%,-100%);">
      ${
        label
          ? `<div style="background:${color};color:#fff;font-size:10px;font-weight:700;padding:2px 6px;border-radius:999px;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.28);margin-bottom:2px;">${label}</div>`
          : ''
      }
      <div style="width:14px;height:14px;border-radius:999px;background:${color};border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.32);"></div>
    </div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function makeSearchPinIcon() {
  return L.divIcon({
    className: 'custom-leaflet-search-pin',
    html: `<div style="width:18px;height:18px;border-radius:999px;background:#dc2626;border:3px solid #fff;box-shadow:0 0 0 4px rgba(220,38,38,0.25),0 2px 8px rgba(0,0,0,0.3);transform:translate(-50%,-50%);"></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function PropertyMap({
  items,
  accent = 'sale',
  onSelect,
}: {
  items: MapMarkerItem[];
  accent?: 'sale' | 'rental';
  onSelect?: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const searchLayerRef = useRef<L.LayerGroup | null>(null);

  const [selectedCenter, setSelectedCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [radiusKm, setRadiusKm] = useState(25);

  const pinColor = accent === 'rental' ? '#5B1F31' : '#790B13';

  const nearbyItems = useMemo(() => {
    if (!selectedCenter) return [];
    return items
      .map((item) => ({
        item,
        distanceKm: haversineKm(
          selectedCenter.lat,
          selectedCenter.lng,
          item.latitude,
          item.longitude,
        ),
      }))
      .filter((x) => x.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [items, selectedCenter, radiusKm]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: AP_CENTER,
      zoom: AP_DEFAULT_ZOOM,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);

    markersLayerRef.current = L.layerGroup().addTo(map);
    searchLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      setSelectedCenter({
        lat: Number(e.latlng.lat.toFixed(5)),
        lng: Number(e.latlng.lng.toFixed(5)),
      });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      searchLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    items.forEach((item) => {
      const marker = L.marker([item.latitude, item.longitude], {
        icon: makePinIcon(item.accent === 'rental' ? '#5B1F31' : pinColor, item.priceLabel),
      });
      const safeTitle = escapeHtml(item.title);
      const safeSub = escapeHtml(item.subtitle);
      const safePrice = escapeHtml(item.priceLabel);
      const popupEl = document.createElement('div');
      popupEl.style.minWidth = '180px';
      popupEl.innerHTML = `
        <div style="font-weight:700;font-size:13px;color:#261314;line-height:1.3;">${safeTitle}</div>
        <div style="font-size:11px;color:#57534e;margin-top:2px;">${safeSub}</div>
        <div style="font-weight:700;font-size:12px;color:${pinColor};margin-top:6px;">${safePrice}</div>
      `;
      if (onSelect) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = 'View Details';
        btn.style.cssText = `margin-top:8px;width:100%;background:${pinColor};color:#fff;border:0;border-radius:8px;padding:6px 10px;font-size:11px;font-weight:600;cursor:pointer;`;
        btn.onclick = () => onSelect(item.id);
        popupEl.appendChild(btn);
      }
      marker.bindPopup(popupEl);
      marker.addTo(layer);
    });
  }, [items, pinColor, onSelect]);

  useEffect(() => {
    const layer = searchLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedCenter) return;

    L.circle([selectedCenter.lat, selectedCenter.lng], {
      radius: radiusKm * 1000,
      color: '#dc2626',
      fillColor: '#dc2626',
      fillOpacity: 0.08,
      weight: 1.5,
    }).addTo(layer);

    L.marker([selectedCenter.lat, selectedCenter.lng], {
      icon: makeSearchPinIcon(),
    })
      .bindTooltip('Selected location', { direction: 'top', offset: [0, -10] })
      .addTo(layer);
  }, [selectedCenter, radiusKm]);

  const jumpTo = (lat: number, lng: number, zoom: number) => {
    mapRef.current?.setView([lat, lng], zoom, { animate: true });
  };

  const fitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    if (items.length === 0) {
      map.setView(AP_CENTER, AP_DEFAULT_ZOOM);
      return;
    }
    const bounds = L.latLngBounds(items.map((i) => [i.latitude, i.longitude] as [number, number]));
    map.fitBounds(bounds, { padding: [40, 40], maxZoom: 14 });
  };

  return (
    <div className="card overflow-hidden">
      {/* Toolbar */}
      <div className="p-3 sm:p-4 border-b border-[#E6D3B8] space-y-2.5 bg-stone-50/70">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-stone-700">
            <MapPin size={14} style={{ color: pinColor }} />
            <span>
              Showing {items.length} mapped listing{items.length === 1 ? '' : 's'} — click anywhere
              on the map to explore nearby
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <label className="inline-flex items-center gap-1.5 text-xs text-stone-600">
              Radius:
              <select
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="border border-stone-300 rounded-lg px-2 py-1 text-xs bg-white"
              >
                <option value={5}>5 km</option>
                <option value={15}>15 km</option>
                <option value={25}>25 km</option>
                <option value={50}>50 km</option>
                <option value={100}>100 km</option>
              </select>
            </label>
            <button
              type="button"
              onClick={fitAll}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <Crosshair size={12} /> Fit Pins
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedCenter(null);
                jumpTo(AP_CENTER[0], AP_CENTER[1], AP_DEFAULT_ZOOM);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-100 cursor-pointer"
            >
              <RotateCcw size={12} /> Andhra Pradesh
            </button>
          </div>
        </div>

        {/* AP City quick jumps */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-400 shrink-0 mr-1">
            Jump to AP City:
          </span>
          {AP_QUICK_CITIES.map((c) => (
            <button
              key={c.name}
              type="button"
              onClick={() => {
                jumpTo(c.lat, c.lng, c.zoom);
                setSelectedCenter({ lat: c.lat, lng: c.lng });
              }}
              className="shrink-0 rounded-full bg-white border border-[#E6D3B8] px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:border-stone-400 cursor-pointer"
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Map canvas */}
      <div ref={containerRef} className="w-full h-[380px] sm:h-[480px] z-0" />

      {/* Selected location nearby panel */}
      {selectedCenter && (
        <div className="p-3 sm:p-4 border-t border-[#E6D3B8] bg-white space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <p className="font-semibold text-[#261314]">
              Selected point:{' '}
              <span className="font-mono text-stone-600">
                {selectedCenter.lat}, {selectedCenter.lng}
              </span>{' '}
              — {nearbyItems.length} listing{nearbyItems.length === 1 ? '' : 's'} within {radiusKm}{' '}
              km
            </p>
            <button
              type="button"
              onClick={() => setSelectedCenter(null)}
              className="text-xs font-semibold text-stone-500 hover:text-stone-800 cursor-pointer"
            >
              Clear pin
            </button>
          </div>
          {nearbyItems.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {nearbyItems.slice(0, 6).map(({ item, distanceKm }) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    jumpTo(item.latitude, item.longitude, 14);
                    onSelect?.(item.id);
                  }}
                  className="text-left rounded-xl border border-[#E6D3B8] hover:border-stone-400 p-2.5 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold truncate" style={{ color: pinColor }}>
                      {item.priceLabel}
                    </span>
                    <span className="text-[10px] font-semibold text-stone-500 shrink-0">
                      {distanceKm.toFixed(1)} km away
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#261314] truncate mt-0.5">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-stone-500 truncate">{item.subtitle}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
