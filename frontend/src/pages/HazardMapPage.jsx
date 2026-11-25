import React, { useMemo, useState } from 'react';
import {
  CloudRain,
  Navigation,
  MapPin,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Wind,
  Droplets,
  Crosshair,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import LeafletMap from '../components/LeafletMap';
import StatusBadge from '../components/StatusBadge';
import { apiRequest } from '../api/client';

const ORIGIN_PRESETS = [
  { label: 'CDRRMO Tacloban Command Hub (City Hall)', lat: 11.2447, lng: 125.0038 },
  { label: 'Leyte Normal University Campus (Paterno St.)', lat: 11.2428, lng: 125.0020 },
  { label: 'Tacloban Airport / San Jose Coastal Zone', lat: 11.2276, lng: 125.0277 },
  { label: 'Abucay Transport Terminal', lat: 11.2478, lng: 124.9835 },
];

export default function HazardMapPage({ centers, weather, user, onRefreshWeather, onNotify }) {
  const [origin, setOrigin] = useState(ORIGIN_PRESETS[0]);
  const [selectedCenter, setSelectedCenter] = useState(null);
  const [routeResult, setRouteResult] = useState(null);
  const [nearestResult, setNearestResult] = useState(null);
  const [familySize, setFamilySize] = useState(4);
  const [loadingRoute, setLoadingRoute] = useState(false);
  const [loadingDrill, setLoadingDrill] = useState(false);

  const centerHazards = useMemo(() => {
    const map = {};
    (weather?.centers || []).forEach((w) => {
      map[w.center_id] = w;
    });
    return map;
  }, [weather]);

  async function handleCalculateRoute(center) {
    setSelectedCenter(center);
    setNearestResult(null);
    setLoadingRoute(true);
    try {
      const data = await apiRequest(
        `/api/integrations/geo/route?origin_lat=${origin.lat}&origin_lng=${origin.lng}&dest_center_id=${center.id}`
      );
      setRouteResult(data);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingRoute(false);
    }
  }

  async function handleFindNearestSafe() {
    setLoadingRoute(true);
    try {
      const data = await apiRequest(
        `/api/integrations/geo/nearest-safe?lat=${origin.lat}&lng=${origin.lng}&family_size=${familySize}`
      );
      setNearestResult(data);
      setSelectedCenter(data.recommended_center);
      setRouteResult(data.route);
      onNotify(`Nearest safe shelter identified: ${data.recommended_center.name}`, 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingRoute(false);
    }
  }

  async function handleMapClick(lat, lng) {
    setOrigin({ label: `Custom Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`, lat, lng });
    setRouteResult(null);
    setNearestResult(null);
    onNotify('Dispatch/evacuee origin pin moved on map. Click "Find Nearest Safe Center" or select a center.', 'info');
  }

  async function handleDrillMode(enabled, scenario) {
    setLoadingDrill(true);
    try {
      await apiRequest('/api/integrations/weather/drill-mode', {
        method: 'POST',
        body: JSON.stringify({ enabled, scenario }),
      });
      await onRefreshWeather(true);
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoadingDrill(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Hazard &amp; Shelter Routing Map</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Live Tacloban weather monitoring (Open-Meteo) with road routing and shelter recommendations (OpenStreetMap / OSRM).
          </p>
        </div>

        <button
          type="button"
          onClick={() => onRefreshWeather(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Live Weather API
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center">
              <CloudRain className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Live Weather Feed (Open-Meteo)</div>
              <div className="text-[11px] text-slate-500">
                Status: <strong>{weather?.api_status || 'Loading...'}</strong> · Mode: {weather?.mode || 'LIVE'} ·{' '}
                {weather?.latency_ms ?? '-'} ms
              </div>
            </div>
          </div>
          {weather?.city && <StatusBadge value={weather.city.hazard_level} />}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Navigation className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-900">Road Routing &amp; Geocoding (OSRM / OSM)</div>
              <div className="text-[11px] text-slate-500">
                {routeResult
                  ? `${routeResult.source_api} (${routeResult.latency_ms} ms)`
                  : 'Ready — select origin & center to compute live road route'}
              </div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3" /> Active
          </span>
        </div>
      </div>

      {user.role === 'admin' && (
        <div className="bg-[#0F2942] text-slate-100 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="text-xs">
              <span className="font-semibold text-white">Emergency Drill Simulator (Admin Only):</span>{' '}
              <span className="text-slate-300">
                Test automated PAGASA hazard zone alerts on the map even during fair weather.
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingDrill}
              onClick={() => handleDrillMode(false, 'normal')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                weather?.mode === 'LIVE' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Live Open-Meteo API
            </button>
            <button
              type="button"
              disabled={loadingDrill}
              onClick={() => handleDrillMode(true, 'heavy_monsoon')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                weather?.drill_scenario === 'heavy_monsoon'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Simulate Heavy Monsoon
            </button>
            <button
              type="button"
              disabled={loadingDrill}
              onClick={() => handleDrillMode(true, 'typhoon_signal_3')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                weather?.drill_scenario === 'typhoon_signal_3'
                  ? 'bg-rose-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Simulate Typhoon Signal #3
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 space-y-3">
          <LeafletMap
            centers={centers}
            centerHazards={centerHazards}
            originPoint={origin}
            routeCoords={routeResult?.geometry || []}
            selectedCenterId={selectedCenter?.id || null}
            onSelectCenter={handleCalculateRoute}
            onMapClick={handleMapClick}
            height="540px"
          />

          <div className="bg-white rounded-xl border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" /> Available Center
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Near Capacity / Warning
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-rose-600 inline-block" /> Full / Critical Hazard
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-blue-700 inline-block" /> Dispatch Origin
              </span>
            </div>
            <span className="text-[11px] text-slate-400">Tip: Click anywhere on the map to set custom origin</span>
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Crosshair className="w-4 h-4 text-blue-600" />
              Automated Safe Shelter &amp; Relief Routing
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Origin Point (Warehouse / Affected Area)
              </label>
              <select
                value={ORIGIN_PRESETS.findIndex((p) => p.lat === origin.lat && p.lng === origin.lng)}
                onChange={(e) => {
                  const idx = Number(e.target.value);
                  if (idx >= 0) {
                    setOrigin(ORIGIN_PRESETS[idx]);
                    setRouteResult(null);
                    setNearestResult(null);
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-600"
              >
                {ORIGIN_PRESETS.map((p, idx) => (
                  <option key={p.label} value={idx}>
                    {p.label}
                  </option>
                ))}
                {ORIGIN_PRESETS.every((p) => p.lat !== origin.lat || p.lng !== origin.lng) && (
                  <option value={-1}>{origin.label}</option>
                )}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Required Capacity (Persons)
              </label>
              <input
                type="number"
                min="1"
                max="200"
                value={familySize}
                onChange={(e) => setFamilySize(Math.max(1, parseInt(e.target.value || '1', 10)))}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="button"
              disabled={loadingRoute}
              onClick={handleFindNearestSafe}
              className="w-full py-2.5 px-3 rounded-lg bg-[#0F2942] hover:bg-[#163A5C] disabled:bg-blue-400 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              {loadingRoute ? 'Computing OSRM Road Route...' : 'Find Nearest Safe Center'}
            </button>

            {routeResult && selectedCenter && (
              <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 space-y-2 text-xs">
                <div className="font-bold text-blue-950 flex items-center justify-between gap-2">
                  <span>{selectedCenter.name}</span>
                  {nearestResult && <StatusBadge value={nearestResult.hazard_level} />}
                </div>
                <div className="grid grid-cols-2 gap-2 tabular-nums">
                  <div className="bg-white rounded p-2 border border-blue-100">
                    <div className="text-[10px] text-slate-500">Road Distance</div>
                    <div className="text-sm font-bold text-slate-900">{routeResult.distance_km} km</div>
                  </div>
                  <div className="bg-white rounded p-2 border border-blue-100">
                    <div className="text-[10px] text-slate-500">Est. Drive Time</div>
                    <div className="text-sm font-bold text-slate-900">{routeResult.duration_min} min</div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-700">
                  Available Slots: <strong>{selectedCenter.available_slots}</strong> / {selectedCenter.capacity}
                </div>
                <a
                  href={routeResult.google_maps_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 underline"
                >
                  Open Turn-by-Turn in Google Maps
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
              Evacuation Centers — Live Weather &amp; Capacity
            </h3>
            <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
              {centers.map((c) => {
                const hz = centerHazards[c.id];
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleCalculateRoute(c)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      selectedCenter?.id === c.id
                        ? 'border-blue-500 bg-blue-50/50'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          {c.name}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{c.barangay}</div>
                      </div>
                      <StatusBadge value={hz?.hazard_level || 'NORMAL'} />
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-600 tabular-nums">
                      <span>
                        Slots: <strong>{c.available_slots}</strong> left ({c.occupancy_pct}%)
                      </span>
                      {hz && (
                        <span className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-0.5">
                            <Droplets className="w-3 h-3 text-blue-500" /> {hz.rain_mm}mm
                          </span>
                          <span className="inline-flex items-center gap-0.5">
                            <Wind className="w-3 h-3 text-slate-500" /> {hz.wind_speed_kmh}km/h
                          </span>
                        </span>
                      )}
                    </div>
                    {hz && hz.hazard_level !== 'NORMAL' && (
                      <div className="mt-1.5 text-[11px] text-rose-700 flex items-start gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        <span>{hz.hazard_reason}</span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
