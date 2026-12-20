import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, LocateFixed, RotateCcw, RotateCw } from 'lucide-react';
import {
  formatClockTime,
  type GameBoundary,
  type LatLng,
  type PlayerRole,
  type PublicPingMarker,
  type TeamLocationMarker,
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
  // Active match role controls the viewer's own marker color and teammate visibility:
  // Normal = green (own + Normal teammates), Impostor = red (own only).
  viewerRole?: PlayerRole | null;
  allyLocations?: TeamLocationMarker[];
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
  viewerRole = null,
  allyLocations = [],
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
  const allyLayerRef = useRef<L.LayerGroup | null>(null);
  const pingLayerRef = useRef<L.LayerGroup | null>(null);
  const selfLayerRef = useRef<L.LayerGroup | null>(null);
  const ownMarkerColor =
    viewerRole === 'IMPOSTOR' ? '#EF4444' : viewerRole === 'NORMAL' ? '#10B981' : '#38BDF8';
  const hasCenteredOnceRef = useRef(false);
  const hadOwnLocationRef = useRef(false);
  const followSelfRef = useRef(true);
  const lastFollowedRef = useRef<{ lat: number; lng: number } | null>(null);
  const applyProviderRef = useRef<((index: number) => void) | null>(null);
  const [tileMode, setTileMode] = useState<'osm' | 'osm-de' | 'esri' | 'offline'>('osm');

  const boundaryRef = useRef(boundary);
  boundaryRef.current = boundary;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const onChangeRef = useRef(onChangeBoundary);
  onChangeRef.current = onChangeBoundary;

  // Initialize Leaflet map once with automatic tile-provider fallback & ResizeObserver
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

    type TileMode = 'osm' | 'osm-de' | 'esri' | 'offline';
    // CARTO's basemaps now require an API key and return watermarked tiles
    // ("API KEY REQUIRED") instead of failing, so they cannot be used as a
    // silent fallback anymore. OpenStreetMap tiles are keyless; we darken them
    // with CSS to match the app theme. Mirror + satellite are extra fallbacks.
    const tileProviders: Array<{
      mode: TileMode;
      url: string;
      options: L.TileLayerOptions;
      darkClass?: boolean;
    }> = [
      {
        mode: 'osm',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        options: {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        },
        darkClass: true,
      },
      {
        mode: 'osm-de',
        url: 'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
        options: {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        },
        darkClass: true,
      },
      {
        mode: 'esri',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        options: {
          attribution:
            'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community',
          maxZoom: 19,
        },
      },
    ];

    let activeLayer: L.TileLayer | null = null;
    let watchdog: number | null = null;

    const clearWatchdog = () => {
      if (watchdog !== null) {
        window.clearTimeout(watchdog);
        watchdog = null;
      }
    };

    const applyProvider = (index: number) => {
      clearWatchdog();
      const pane = map.getPane('tilePane');
      if (activeLayer) {
        map.removeLayer(activeLayer);
        activeLayer = null;
      }
      if (pane) pane.classList.remove('map-tiles-osm-dark');

      if (index >= tileProviders.length) {
        setTileMode('offline');
        return;
      }

      const provider = tileProviders[index];
      setTileMode(provider.mode);
      if (provider.darkClass && pane) pane.classList.add('map-tiles-osm-dark');

      let loaded = 0;
      let errors = 0;
      const layer = L.tileLayer(provider.url, provider.options);
      layer.on('tileload', () => {
        if (layer !== activeLayer) return;
        loaded += 1;
        if (loaded === 1) clearWatchdog();
      });
      layer.on('tileerror', () => {
        if (layer !== activeLayer) return;
        errors += 1;
        if (errors >= 3 || (loaded === 0 && errors >= 1)) {
          applyProvider(index + 1);
        }
      });
      layer.addTo(map);
      activeLayer = layer;

      // Watchdog: slow/hanging tile requests never fire tileerror, so switch to
      // the next provider if nothing has loaded after a short wait.
      watchdog = window.setTimeout(() => {
        if (layer === activeLayer && loaded === 0) {
          applyProvider(index + 1);
        }
      }, 6500);
    };

    applyProviderRef.current = applyProvider;
    applyProvider(0);

    boundaryLayerRef.current = L.layerGroup().addTo(map);
    allyLayerRef.current = L.layerGroup().addTo(map);
    pingLayerRef.current = L.layerGroup().addTo(map);
    selfLayerRef.current = L.layerGroup().addTo(map);

    // Manual panning disables auto-follow until the user taps the locate button.
    map.on('dragstart', () => {
      followSelfRef.current = false;
    });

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
      clearWatchdog();
      applyProviderRef.current = null;
      resizeTimers.forEach((id) => window.clearTimeout(id));
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      boundaryLayerRef.current = null;
      allyLayerRef.current = null;
      pingLayerRef.current = null;
      selfLayerRef.current = null;
      hasCenteredOnceRef.current = false;
      hadOwnLocationRef.current = false;
      followSelfRef.current = true;
      lastFollowedRef.current = null;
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
    followSelfRef.current = true;
    lastFollowedRef.current = { lat: focusTarget.lat, lng: focusTarget.lng };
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

  // Render own live GPS dot + accuracy ring and keep the camera on it
  useEffect(() => {
    const layer = selfLayerRef.current;
    const map = mapRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!ownLocation) {
      hadOwnLocationRef.current = false;
      return;
    }

    const isFirstFix = !hadOwnLocationRef.current;
    hadOwnLocationRef.current = true;

    if (map && ownLocation.source !== 'manual') {
      if (isFirstFix) {
        followSelfRef.current = true;
        lastFollowedRef.current = { lat: ownLocation.lat, lng: ownLocation.lng };
        map.setView(
          [ownLocation.lat, ownLocation.lng],
          Math.max(map.getZoom(), 17),
          { animate: false }
        );
      } else if (followSelfRef.current) {
        const last = lastFollowedRef.current;
        if (
          !last ||
          Math.abs(last.lat - ownLocation.lat) > 8e-6 ||
          Math.abs(last.lng - ownLocation.lng) > 8e-6
        ) {
          lastFollowedRef.current = { lat: ownLocation.lat, lng: ownLocation.lng };
          map.panTo([ownLocation.lat, ownLocation.lng], { animate: true, duration: 0.4 });
        }
      }
    }

    L.circle([ownLocation.lat, ownLocation.lng], {
      radius: Math.max(5, Math.min(100, ownLocation.accuracy)),
      color: ownMarkerColor,
      weight: 1.5,
      fillColor: ownMarkerColor,
      fillOpacity: 0.18,
      interactive: false,
    }).addTo(layer);

    // Halo ring for clear outdoor visibility
    L.circleMarker([ownLocation.lat, ownLocation.lng], {
      radius: 12,
      color: ownMarkerColor,
      weight: 1.5,
      opacity: 0.55,
      fillOpacity: 0,
      interactive: false,
    }).addTo(layer);

    const selfMarker = L.circleMarker([ownLocation.lat, ownLocation.lng], {
      radius: 7,
      color: '#0B0E11',
      weight: 2.5,
      fillColor: ownMarkerColor,
      fillOpacity: 1,
    });
    const sourceLabel = ownLocation.source === 'manual' ? 'Pinned' : 'Live';
    const roleLabel =
      viewerRole === 'IMPOSTOR' ? 'Impostor' : viewerRole === 'NORMAL' ? 'Normal' : null;
    const selfTooltip = roleLabel
      ? `${sourceLabel} You · ${roleLabel} (±${Math.round(ownLocation.accuracy)}m)`
      : `${sourceLabel} You (±${Math.round(ownLocation.accuracy)}m)`;
    selfMarker.bindTooltip(selfTooltip, {
      permanent: roleLabel !== null,
      direction: 'top',
      offset: [0, -10],
      className:
        viewerRole === 'IMPOSTOR'
          ? 'sector-tooltip sector-tooltip-impostor'
          : viewerRole === 'NORMAL'
          ? 'sector-tooltip sector-tooltip-normal'
          : 'sector-tooltip',
    });
    selfMarker.addTo(layer);
  }, [ownLocation, ownMarkerColor, viewerRole]);

  // Render live Normal teammates (green) continuously — strictly Normal viewers only.
  useEffect(() => {
    const layer = allyLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (viewerRole !== 'NORMAL') return;

    for (const mate of allyLocations) {
      const acc = Math.max(5, Math.min(100, Number.isFinite(mate.accuracy) ? mate.accuracy : 15));
      L.circle([mate.lat, mate.lng], {
        radius: acc,
        color: '#10B981',
        weight: 1.5,
        fillColor: '#10B981',
        fillOpacity: 0.1,
        interactive: false,
      }).addTo(layer);

      L.circleMarker([mate.lat, mate.lng], {
        radius: 11,
        color: '#10B981',
        weight: 1.5,
        opacity: 0.45,
        fillOpacity: 0,
        interactive: false,
      }).addTo(layer);

      const dot = L.circleMarker([mate.lat, mate.lng], {
        radius: 6.5,
        color: '#0B0E11',
        weight: 2.5,
        fillColor: '#10B981',
        fillOpacity: 1,
      });
      const timeStr = formatClockTime(mate.timestamp);
      const safeName = escapeHtml(mate.playerName);
      dot.bindPopup(
        `<div style="font-family:'DM Sans',sans-serif;color:#0B0E11;font-size:12px;line-height:1.4;">
          <strong>${safeName}</strong><br/>
          Normal Player · live teammate<br/>
          Lat/Lng: ${mate.lat.toFixed(5)}, ${mate.lng.toFixed(5)}<br/>
          Updated: ${escapeHtml(timeStr)}
        </div>`
      );
      dot.bindTooltip(`${mate.playerName} · Normal · ±${Math.round(acc)}m`, {
        permanent: true,
        direction: 'top',
        offset: [0, -8],
        className: 'sector-tooltip sector-tooltip-normal',
      });
      dot.addTo(layer);
    }
  }, [allyLocations, viewerRole]);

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
      followSelfRef.current = true;
      lastFollowedRef.current = { lat: ownLocation.lat, lng: ownLocation.lng };
      map.invalidateSize({ animate: false });
      map.flyTo([ownLocation.lat, ownLocation.lng], 18, { duration: 0.5 });
    } else if (onRequestGps) {
      onRequestGps();
    }
  };

  return (
    <div
      className={`relative isolate w-full overflow-hidden rounded-2xl border border-white/10 bg-[#0d1218] ${className}`}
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
      <div className="pointer-events-none absolute top-3 left-14 z-[400] max-w-[calc(100%-7rem)] truncate rounded-xl border border-white/12 bg-[#0B0E11]/88 px-3 py-1.5 font-mono-tabular text-[11px] text-[#E6EDF3] backdrop-blur-md">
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

      {tileMode === 'offline' && (
        <div className="absolute top-14 left-1/2 z-[401] flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#0B0E11]/92 px-3 py-1.5 text-center text-[11px] text-[#FDE68A] backdrop-blur-md">
          <span>Map tiles didn&apos;t load</span>
          <button
            type="button"
            onClick={() => applyProviderRef.current?.(0)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-[#F59E0B]/15 px-2 font-medium text-[#FDE68A] hover:bg-[#F59E0B]/25"
          >
            <RotateCw className="h-3 w-3" />
            Retry map
          </button>
        </div>
      )}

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
          className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-[#11161D]/92 backdrop-blur-md transition hover:bg-[#1E2732] active:scale-95"
          style={{ color: ownMarkerColor }}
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
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-white/10 bg-[#0B0E11]/88 px-3 py-1.5 text-[11px] text-[#E6EDF3]/85 backdrop-blur-md">
          <span>
            <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full border border-[#10B981] align-middle" />
            Boundary
          </span>
          {ownLocation && (
            <span>
              <span
                className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
                style={{ backgroundColor: ownMarkerColor }}
              />
              {viewerRole === 'IMPOSTOR'
                ? 'You · Impostor'
                : viewerRole === 'NORMAL'
                ? 'You · Normal'
                : ownLocation.source === 'manual'
                ? 'Pinned'
                : 'Live'}
            </span>
          )}
          {viewerRole === 'NORMAL' && allyLocations.length > 0 && (
            <span>
              <span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-[#10B981] align-middle" />
              {allyLocations.length} Normal teammate{allyLocations.length === 1 ? '' : 's'}
            </span>
          )}
          {pings.length > 0 && (
            <span>
              <span
                className="mr-1.5 inline-block h-2 w-2 rounded-full align-middle"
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
