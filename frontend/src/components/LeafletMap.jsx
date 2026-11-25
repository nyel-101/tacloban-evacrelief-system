import React, { useEffect, useRef } from 'react';
import L from 'leaflet';

function createPinSvg(fillColor, pulse = false) {
  return `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:38px;">
      ${
        pulse
          ? `<span style="position:absolute;top:2px;left:2px;width:26px;height:26px;border-radius:9999px;background:${fillColor};opacity:0.35;"></span>`
          : ''
      }
      <svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(15,23,42,0.35));">
        <path d="M14 1C6.82 1 1 6.82 1 14C1 23.25 14 35 14 35C14 35 27 23.25 27 14C27 6.82 21.18 1 14 1Z" fill="${fillColor}" stroke="#ffffff" stroke-width="2"/>
        <circle cx="14" cy="14" r="4.5" fill="#ffffff"/>
      </svg>
    </div>
  `;
}

function createOriginSvg() {
  return `
    <div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(15,23,42,0.4));">
        <circle cx="12" cy="12" r="10" fill="#1d4ed8" stroke="#ffffff" stroke-width="2.5"/>
        <circle cx="12" cy="12" r="4" fill="#ffffff"/>
      </svg>
    </div>
  `;
}

export default function LeafletMap({
  centers = [],
  centerHazards = {},
  originPoint = null,
  routeCoords = [],
  selectedCenterId = null,
  onSelectCenter = null,
  onMapClick = null,
  pickedLocation = null,
  height = '500px',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const onMapClickRef = useRef(onMapClick);
  const onSelectCenterRef = useRef(onSelectCenter);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
    onSelectCenterRef.current = onSelectCenter;
  }, [onMapClick, onSelectCenter]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [11.233, 125.004],
      zoom: 13,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (e) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    centers.forEach((c) => {
      const hz = centerHazards[c.id];
      const hazardLevel = hz?.hazard_level || 'NORMAL';

      if (hazardLevel !== 'NORMAL') {
        const circleColor =
          hazardLevel === 'CRITICAL' ? '#dc2626' : hazardLevel === 'WARNING' ? '#d97706' : '#0284c7';
        L.circle([c.latitude, c.longitude], {
          radius: hazardLevel === 'CRITICAL' ? 750 : 500,
          color: circleColor,
          fillColor: circleColor,
          fillOpacity: hazardLevel === 'CRITICAL' ? 0.22 : 0.14,
          weight: 1.5,
        }).addTo(group);
      }

      let pinColor = '#059669';
      if (c.occupancy_status === 'Full' || hazardLevel === 'CRITICAL') {
        pinColor = '#dc2626';
      } else if (c.occupancy_status === 'Near Capacity' || hazardLevel === 'WARNING') {
        pinColor = '#d97706';
      } else if (c.status === 'Closed') {
        pinColor = '#64748b';
      }

      const icon = L.divIcon({
        className: '',
        html: createPinSvg(pinColor, c.id === selectedCenterId || hazardLevel === 'CRITICAL'),
        iconSize: [30, 38],
        iconAnchor: [15, 36],
        popupAnchor: [0, -34],
      });

      const marker = L.marker([c.latitude, c.longitude], { icon }).addTo(group);
      const popupHtml = `
        <div style="min-width:210px;font-size:12px;line-height:1.45;">
          <div style="font-weight:700;color:#0f172a;font-size:13px;margin-bottom:2px;">${c.name}</div>
          <div style="color:#475569;margin-bottom:6px;">${c.barangay}</div>
          <div><strong>Occupancy:</strong> ${c.current_occupancy} / ${c.capacity} (${c.occupancy_pct}%)</div>
          <div><strong>Available Slots:</strong> ${c.available_slots}</div>
          <div><strong>Weather Risk:</strong> ${hazardLevel}${hz ? ` (${hz.rain_mm} mm/h, ${hz.wind_speed_kmh} km/h)` : ''}</div>
          <div style="margin-top:6px;">
            <a href="https://www.google.com/maps/search/?api=1&query=${c.latitude},${c.longitude}" target="_blank" rel="noopener noreferrer" style="color:#1d4ed8;font-weight:600;text-decoration:underline;">
              Open in Google Maps
            </a>
          </div>
        </div>
      `;
      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        if (onSelectCenterRef.current) onSelectCenterRef.current(c);
      });
    });

    if (originPoint) {
      const originIcon = L.divIcon({
        className: '',
        html: createOriginSvg(),
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([originPoint.lat, originPoint.lng], { icon: originIcon })
        .bindPopup(`<strong>${originPoint.label || 'Dispatch Origin'}</strong>`)
        .addTo(group);
    }

    if (pickedLocation) {
      const pickIcon = L.divIcon({
        className: '',
        html: createPinSvg('#1d4ed8', true),
        iconSize: [30, 38],
        iconAnchor: [15, 36],
      });
      L.marker([pickedLocation.lat, pickedLocation.lng], { icon: pickIcon })
        .bindPopup('Selected New Center Location')
        .addTo(group);
      map.panTo([pickedLocation.lat, pickedLocation.lng]);
    }

    if (routeCoords && routeCoords.length > 1) {
      const line = L.polyline(routeCoords, {
        color: '#1d4ed8',
        weight: 5,
        opacity: 0.85,
      }).addTo(group);
      map.fitBounds(line.getBounds(), { padding: [45, 45] });
    }
  }, [centers, centerHazards, originPoint, routeCoords, selectedCenterId, pickedLocation]);

  return (
    <div
      ref={containerRef}
      style={{ height, width: '100%' }}
      className="rounded-xl border border-slate-200 overflow-hidden bg-slate-100"
    />
  );
}
