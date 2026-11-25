import math
import time
import httpx

OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving"
NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
USER_AGENT = "TaclobanEvacReliefSystem/2.0 (LeyteNormalUniversity-DRRM-IAS-Project)"


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lng = math.radians(lng2 - lng1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(d_lng / 2) ** 2
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


async def compute_driving_route(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
) -> dict:
    url = f"{OSRM_BASE_URL}/{origin_lng},{origin_lat};{dest_lng},{dest_lat}"
    params = {"overview": "full", "geometries": "geojson"}
    t0 = time.perf_counter()

    try:
        async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()

        latency_ms = int((time.perf_counter() - t0) * 1000)
        routes = data.get("routes", [])
        if not routes:
            raise ValueError("No route returned by OSRM")

        best = routes[0]
        coords = [[pt[1], pt[0]] for pt in best["geometry"]["coordinates"]]
        distance_km = round(float(best["distance"]) / 1000.0, 2)
        duration_min = max(1, round(float(best["duration"]) / 60.0))

        return {
            "source_api": "OSRM OpenStreetMap Routing API",
            "api_status": "CONNECTED",
            "latency_ms": latency_ms,
            "distance_km": distance_km,
            "duration_min": duration_min,
            "geometry": coords,
            "google_maps_url": f"https://www.google.com/maps/dir/?api=1&origin={origin_lat},{origin_lng}&destination={dest_lat},{dest_lng}&travelmode=driving",
        }
    except Exception as exc:
        straight_km = haversine_km(origin_lat, origin_lng, dest_lat, dest_lng)
        est_road_km = round(straight_km * 1.28, 2)
        est_min = max(1, round((est_road_km / 30.0) * 60.0))
        return {
            "source_api": "OSRM OpenStreetMap Routing API (Geodesic Fallback)",
            "api_status": f"FALLBACK ({type(exc).__name__})",
            "latency_ms": int((time.perf_counter() - t0) * 1000),
            "distance_km": est_road_km,
            "duration_min": est_min,
            "geometry": [[origin_lat, origin_lng], [dest_lat, dest_lng]],
            "google_maps_url": f"https://www.google.com/maps/dir/?api=1&origin={origin_lat},{origin_lng}&destination={dest_lat},{dest_lng}&travelmode=driving",
        }


async def reverse_geocode(lat: float, lng: float) -> dict:
    params = {"lat": lat, "lon": lng, "format": "jsonv2", "addressdetails": 1}
    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": USER_AGENT}) as client:
            resp = await client.get(NOMINATIM_REVERSE_URL, params=params)
            resp.raise_for_status()
            data = resp.json()

        latency_ms = int((time.perf_counter() - t0) * 1000)
        addr = data.get("address", {})
        barangay = (
            addr.get("quarter")
            or addr.get("suburb")
            or addr.get("neighbourhood")
            or addr.get("village")
            or "Tacloban City Proper"
        )
        display = data.get("display_name", f"{lat:.5f}, {lng:.5f}")
        return {
            "source_api": "OpenStreetMap Nominatim Geocoding API",
            "api_status": "CONNECTED",
            "latency_ms": latency_ms,
            "latitude": round(lat, 6),
            "longitude": round(lng, 6),
            "barangay": barangay,
            "address": display,
        }
    except Exception as exc:
        return {
            "source_api": "OpenStreetMap Nominatim Geocoding API (Fallback)",
            "api_status": f"FALLBACK ({type(exc).__name__})",
            "latency_ms": int((time.perf_counter() - t0) * 1000),
            "latitude": round(lat, 6),
            "longitude": round(lng, 6),
            "barangay": "Tacloban City (Verify Barangay)",
            "address": f"Coordinates ({lat:.5f}, {lng:.5f}), Tacloban City, Leyte",
        }
