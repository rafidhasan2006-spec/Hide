import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, LocateFixed, RotateCcw } from 'lucide-react';
import {
  formatClockTime,
  type GameBoundary,
  type LatLng,
  type PublicPingMarker,
} from '../shared/types.ts';
import type { GpsReading } from '../lib/useDeviceTelemetry.ts';

export interface MapFocusTarget {
  lat: number;
  lng: number;
  zoom?: number;
  key: number;
}

interface TacticalMapProps {
  boundary: GameBoundary;
  ownLocation?: GpsReading | null;
  pings?: PublicPingMarker[];
  editable?: boolean;
  onChangeBoundary?: (next: GameBoundary) => void;
  focusTarget?: MapFocusTarget | null;
  refreshKey?: string | number;
  className?: string;
  showLegend?: boolean;
  onRequestGps?: () => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  boundary,
  ownLocation,
  pings = [],
  editable = false,
  onChangeBoundary,
  focusTarget = null,
  refreshKey,
  className = 'h-[360px]',
  showLegend = true,
  onRequestGps,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const boundaryLayerRef = useRef<L.LayerGroup | null>(null);
  const pingLayerRef = useRef<L.LayerGroup | null>(null);
  const selfLayerRef = useRef<L.LayerGroup | null>(null);
  const hasCenteredOnceRef = useRef(false);
  const [tileMode, setTileMode] = useState<'carto' | 'osm' | 'offline'>('carto');

  const boundaryRef = useRef(boundary);
  boundaryRef.current = boundary;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const onChangeRef = useRef(onChangeBoundary);
  onChangeRef.current = onChangeBoundary;

  // Initialize Leaflet map once with automatic OSM fallback & ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [boundaryRef.current.center.lat, boundaryRef.current.center.lng],
      zoom: 17,
      zoomControl: true,
      attributionControl: true,
      maxZoom: 20,
      minZoom: 3,
    });

    const cartoLayer = L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
      {
        attribution: '&copy; OpenStreetMap &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 20,
      }
    );

    let cartoErrors = 0;
    let switchedToOsm = false;
    let osmErrors = 0;

    cartoLayer.on('tileerror', () => {
      cartoErrors += 1;
      if (!switchedToOsm && cartoErrors >= 3) {
        switchedToOsm = true;
        map.removeLayer(cartoLayer);
        const tilePane = map.getPane('tilePane');
        if (tilePane) tilePane.classList.add('map-tiles-osm-dark');
        setTileMode('osm');

        const osmLayer = L.tileLayer(
          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          {
            attribution: '&copy; OpenStreetMap',
            maxZoom: 19,
          }
        );
        osmLayer.on('tileerror', () => {
          osmErrors += 1;
          if (osmErrors >= 4) {
            setTileMode('offline');
          }
        });
        osmLayer.addTo(map);
      }
    });

    cartoLayer.addTo(map);

    boundaryLayerRef.current = L.layerGroup().addTo(map);
    pingLayerRef.current = L.layerGroup().addTo(map);
    selfLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (!editableRef.current || !onChangeRef.current) return;
      const current = boundaryRef.current;
      const clicked: LatLng = { lat: e.latlng.lat, lng: e.latlng.lng };
      if (current.shape === 'CIRCLE') {
        onChangeRef.current({
          ...current,
          center: clicked,
        });
      } else {
        onChangeRef.current({
          ...current,
          polygon: [...current.polygon, clicked],
        });
      }
    });

    mapRef.current = map;

    const resizeTimers = [
      window.setTimeout(() => map.invalidateSize({ animate: false }), 60),
      window.setTimeout(() => map.invalidateSize({ animate: false }), 280),
    ];

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({ animate: false });
          })
        : null;
    resizeObserver?.observe(el);

    return () => {
      resizeTimers.forEach((id) => window.clearTimeout(id));
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      boundaryLayerRef.current = null;
      pingLayerRef.current = null;
      selfLayerRef.current = null;
      hasCenteredOnceRef.current = false;
    };
  }, []);

  // Re-measure Leaflet dimensions when parent tab or view switches
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t = window.setTimeout(() => map.invalidateSize({ animate: false }), 80);
    return () => window.clearTimeout(t);
  }, [refreshKey]);

  // Programmatic smooth pan/zoom when user clicks "Add Live Location" or "Use My GPS"
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    hasCenteredOnceRef.current = true;
    map.invalidateSize({ animate: false });
    map.flyTo([focusTarget.lat, focusTarget.lng], focusTarget.zoom ?? 18, {
      duration: 0.6,
    });
  }, [focusTarget?.key]);

  // Re-render boundary overlay when shape, center, radius, or vertices change
  useEffect(() => {
    const map = mapRef.current;
    const layer = boundaryLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    if (boundary.shape === 'POLYGON' && boundary.polygon.length >= 1) {
      const latlngs: L.LatLngExpression[] = boundary.polygon.map((p) => [p.lat, p.lng]);

      if (boundary.polygon.length >= 3) {
        L.polygon(latlngs, {
          color: '#10B981',
          weight: 2.5,
          dashArray: '8 5',
          fillColor: '#10B981',
          fillOpacity: 0.12,
        }).addTo(layer);
      } else if (boundary.polygon.length === 2) {
        L.polyline(latlngs, {
          color: '#10B981',
          weight: 2.5,
          dashArray: '6 5',
        }).addTo(layer);
      }

      if (editable) {
        boundary.polygon.forEach((pt, idx) => {
          const marker = L.circleMarker([pt.lat, pt.lng], {
            radius: 6,
            color: '#0B0E11',
            weight: 2,
            fillColor: '#10B981',
            fillOpacity: 1,
          });
          marker.bindTooltip(`${idx + 1}`, {
            permanent: true,
            direction: 'top',
            offset: [0, -6],
            className: 'sector-tooltip',
          });
          marker.addTo(layer);
        });
      }
    } else {
      L.circle([boundary.center.lat, boundary.center.lng], {
        radius: boundary.radiusMeters,
        color: '#10B981',
        weight: 2.5,
        dashArray: '8 5',
        fillColor: '#10B981',
        fillOpacity: 0.12,
      }).addTo(layer);

      if (editable) {
        L.circleMarker([boundary.center.lat, boundary.center.lng], {
          radius: 5,
          color: '#0B0E11',
          weight: 2,
          fillColor: '#E6EDF3',
          fillOpacity: 1,
        }).addTo(layer);
      }
    }

    if (!hasCenteredOnceRef.current) {
      hasCenteredOnceRef.current = true;
      if (boundary.shape === 'POLYGON' && boundary.polygon.length >= 3) {
        map.fitBounds(
          L.latLngBounds(boundary.polygon.map((p) => [p.lat, p.lng] as L.LatLngExpression)),
          { padding: [36, 36], maxZoom: 18 }
        );
      } else {
        const circleBounds = L.latLng(
          boundary.center.lat,
          boundary.center.lng
        ).toBounds(boundary.radiusMeters * 2);
        map.fitBounds(circleBounds, { padding: [36, 36], maxZoom: 18 });
      }
    }
  }, [boundary, editable]);

  // Render own live GPS dot + accuracy ring (only player's own device reading)
  useEffect(() => {
    const layer = selfLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!ownLocation) return;

    L.circle([ownLocation.lat, ownLocation.lng], {
      radius: Math.max(5, Math.min(100, ownLocation.accuracy)),
      color: '#38BDF8',
      weight: 1.5,
      fillColor: '#38BDF8',
      fillOpacity: 0.18,
      interactive: false,
    }).addTo(layer);

    // Halo ring for clear outdoor visibility
    L.circleMarker([ownLocation.lat, ownLocation.lng], {
      radius: 12,
      color: '#38BDF8',
      weight: 1.5,
      opacity: 0.55,
      fillOpacity: 0,
      interactive: false,
    }).addTo(layer);

    const selfMarker = L.circleMarker([ownLocation.lat, ownLocation.lng], {
      radius: 7,
      color: '#0B0E11',
      weight: 2.5,
      fillColor: '#38BDF8',
      fillOpacity: 1,
    });
    const sourceLabel = ownLocation.source === 'manual' ? 'Pinned' : 'Live';
    selfMarker.bindTooltip(
      `${sourceLabel} You (±${Math.round(ownLocation.accuracy)}m)`,
      { direction: 'top', offset: [0, -10], className: 'sector-tooltip' }
    );
    selfMarker.addTo(layer);
  }, [ownLocation]);

  // Render strictly scheduled ping snapshots (2-min Impostor pings or 6-min Normal Player pings)
  useEffect(() => {
    const layer = pingLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const ping of pings) {
      const isImpostorPing = ping.roleHint === 'IMPOSTOR';
      const stroke = isImpostorPing ? '#EF4444' : '#F59E0B';

      L.circle([ping.lat, ping.lng], {
        radius: Math.max(12, ping.approximateRadiusMeters),
        color: stroke,
        weight: 2,
        dashArray: '4 4',
        fillColor: stroke,
        fillOpacity: 0.2,
      }).addTo(layer);

      const dot = L.circleMarker([ping.lat, ping.lng], {
        radius: 7,
        color: '#0B0E11',
        weight: 2,
        fillColor: stroke,
        fillOpacity: 1,
      });

      const timeStr = formatClockTime(ping.timestamp);
      const safeName = escapeHtml(ping.playerName);
      dot.bindPopup(
        `<div style="font-family:'DM Sans',sans-serif;color:#0B0E11;font-size:12px;line-height:1.4;">
          <strong>${safeName}</strong><br/>
          Approximate position<br/>
          Lat/Lng: ${ping.lat.toFixed(5)}, ${ping.lng.toFixed(5)}<br/>
          Updated: ${escapeHtml(timeStr)}
        </div>`
      );
      dot.bindTooltip(
        `${ping.playerName} · ${timeStr}`,
        { direction: 'top', offset: [0, -8], className: 'sector-tooltip' }
      );
      dot.addTo(layer);
    }
  }, [pings]);

  const centerOnBoundary = () => {
    const map = mapRef.current;
    if (!map) return;
    map.invalidateSize({ animate: false });
    if (boundary.shape === 'POLYGON' && boundary.polygon.length >= 3) {
      map.fitBounds(
        L.latLngBounds(boundary.polygon.map((p) => [p.lat, p.lng] as L.LatLngExpression)),
        { padding: [36, 36], maxZoom: 18 }
      );
    } else if (boundary.shape === 'POLYGON' && boundary.polygon.length > 0) {
      map.setView([boundary.polygon[0].lat, boundary.polygon[0].lng], 18, { animate: true });
    } else {
      map.fitBounds(
        L.latLng(boundary.center.lat, boundary.center.lng).toBounds(
          boundary.radiusMeters * 2
        ),
        { padding: [36, 36], maxZoom: 18 }
      );
    }
  };

  const centerOnSelf = async () => {
    const map = mapRef.current;
    if (!map) return;
    if (ownLocation) {
      map.invalidateSize({ animate: false });
      map.flyTo([ownLocation.lat, ownLocation.lng], 18, { duration: 0.5 });
    } else if (onRequestGps) {
      onRequestGps();
    }
  };

  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0d1218] ${className}`}
    >
      {/* Offline fallback grid pattern visible when map tiles are unavailable */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.12) 1px, transparent 1px)',
          backgroundSize: '36px 36px',
        }}
      />

      <div ref={containerRef} className="h-full w-full" />

      {/* Top-left live location coordinate readout */}
      <div className="pointer-events-none absolute top-3 left-14 z-[400] max-w-[calc(100%-120px)] truncate rounded-xl border border-white/12 bg-[#0B0E11]/88 px-3 py-1.5 font-mono-tabular text-[11px] text-[#E6EDF3] backdrop-blur-md">
        {ownLocation ? (
          <span>
            {ownLocation.lat.toFixed(5)}, {ownLocation.lng.toFixed(5)} · ±
            {Math.round(ownLocation.accuracy)}m
          </span>
        ) : (
          <span className="text-[#9BA7B4]">
            Zone: {boundary.center.lat.toFixed(4)}, {boundary.center.lng.toFixed(4)}
          </span>
        )}
        {tileMode === 'offline' && (
          <span className="ml-2 text-[#F59E0B]">· Grid view</span>
        )}
      </div>

      {/* Right-side map controls (touch targets >= 40px) */}
      <div className="pointer-events-none absolute top-3 right-3 z-[400] flex flex-col gap-2">
        <button
          type="button"
          onClick={centerOnBoundary}
          title="Focus permitted area"
          aria-label="Focus permitted area"
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#11161D]/92 text-[#E6EDF3] backdrop-blur-md transition hover:bg-[#1E2732] active:scale-95"
        >
          <Crosshair className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={centerOnSelf}
          title="Center on my live location"
          aria-label="Center on my live location"
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#11161D]/92 text-[#38BDF8] backdrop-blur-md transition hover:bg-[#1E2732] active:scale-95"
        >
          <LocateFixed className="h-4 w-4" />
        </button>
        {editable && boundary.shape === 'POLYGON' && boundary.polygon.length > 0 && onChangeBoundary && (
          <button
            type="button"
            onClick={() =>
              onChangeBoundary({
                ...boundary,
                polygon: boundary.polygon.slice(0, -1),
              })
            }
            title="Undo last point"
            aria-label="Undo last boundary point"
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#11161D]/92 text-[#F59E0B] backdrop-blur-md transition hover:bg-[#1E2732] active:scale-95"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Subtle bottom legend */}
      {showLegend && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-[#0B0E11]/88 px-3 py-1.5 text-[11px] text-[#E6EDF3]/85 backdrop-blur-md">
          <span>
            <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#10B981]" />
            Boundary
          </span>
          {ownLocation && (
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#38BDF8]" />
              {ownLocation.source === 'manual' ? 'Pinned' : 'Live'}
            </span>
          )}
          {pings.length > 0 && (
            <span>
              <span
                className="mr-1.5 inline-block h-2 w-2 rounded-full"
                style={{
                  backgroundColor:
                    pings[0]?.roleHint === 'IMPOSTOR' ? '#EF4444' : '#F59E0B',
                }}
              />
              {pings[0]?.roleHint === 'IMPOSTOR' ? 'Impostor ping' : 'Target ping'}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
