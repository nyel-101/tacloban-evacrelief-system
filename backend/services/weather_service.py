import time
from typing import Dict, List
import httpx
from database import now_pht_iso

TACLOBAN_LAT = 11.2447
TACLOBAN_LNG = 125.0038
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"

WMO_WEATHER_LABELS = {
    0: "Clear Sky",
    1: "Mainly Clear",
    2: "Partly Cloudy",
    3: "Overcast",
    45: "Fog",
    48: "Rime Fog",
    51: "Light Drizzle",
    53: "Moderate Drizzle",
    55: "Dense Drizzle",
    61: "Light Rain",
    63: "Moderate Rain",
    65: "Heavy Rain",
    80: "Light Rain Showers",
    81: "Moderate Rain Showers",
    82: "Violent Rain Showers",
    95: "Thunderstorm",
    96: "Thunderstorm with Hail",
    99: "Severe Thunderstorm",
}

DRILL_STATE: Dict[str, object] = {
    "enabled": False,
    "scenario": "normal",
}

_WEATHER_CACHE: Dict[str, object] = {
    "fetched_epoch": 0.0,
    "data": None,
}


def set_drill_mode(enabled: bool, scenario: str = "normal") -> dict:
    DRILL_STATE["enabled"] = bool(enabled)
    DRILL_STATE["scenario"] = scenario if enabled else "normal"
    _WEATHER_CACHE["fetched_epoch"] = 0.0
    return dict(DRILL_STATE)


def evaluate_hazard(rain_mm: float, wind_kmh: float, gusts_kmh: float, weather_code: int) -> dict:
    """Deterministic PAGASA-aligned threshold rules (Non-AI)."""
    reasons = []
    level = "NORMAL"

    if wind_kmh >= 89 or gusts_kmh >= 100 or rain_mm >= 30.0:
        level = "CRITICAL"
    elif wind_kmh >= 62 or gusts_kmh >= 75 or rain_mm >= 15.0 or weather_code in (82, 95, 96, 99):
        level = "WARNING"
    elif wind_kmh >= 39 or rain_mm >= 7.5 or weather_code in (63, 65, 81):
        level = "ADVISORY"

    if rain_mm >= 30.0:
        reasons.append(f"Torrential rainfall ({rain_mm:.1f} mm/h) — Red Rainfall Alert threshold")
    elif rain_mm >= 15.0:
        reasons.append(f"Heavy rainfall ({rain_mm:.1f} mm/h) — Flooding risk in low-lying barangays")
    elif rain_mm >= 7.5:
        reasons.append(f"Moderate rainfall ({rain_mm:.1f} mm/h) — Monitor coastal & creek drainage")

    if wind_kmh >= 89 or gusts_kmh >= 100:
        reasons.append(f"Destructive winds ({wind_kmh:.1f} km/h, gusts {gusts_kmh:.1f} km/h) — TCWS #3 range")
    elif wind_kmh >= 62 or gusts_kmh >= 75:
        reasons.append(f"Gale-force winds ({wind_kmh:.1f} km/h, gusts {gusts_kmh:.1f} km/h) — TCWS #2 range")
    elif wind_kmh >= 39:
        reasons.append(f"Strong winds ({wind_kmh:.1f} km/h) — TCWS #1 range")

    if weather_code in (95, 96, 99):
        reasons.append("Active thunderstorm cell detected")

    if not reasons:
        reasons.append("Weather conditions within normal operational parameters")

    advisories = {
        "NORMAL": "Normal operations. Continue routine evacuation center and inventory readiness monitoring.",
        "ADVISORY": "Weather Advisory: Pre-position relief packs and alert barangay evacuation coordinators.",
        "WARNING": "Severe Hazard Warning: Activate pre-emptive evacuation for coastal and flood-prone barangays.",
        "CRITICAL": "CRITICAL HAZARD ALERT: Immediate life-safety shelter activation required. Avoid coastal exposure.",
    }

    return {
        "hazard_level": level,
        "hazard_reason": "; ".join(reasons),
        "advisory_message": advisories[level],
    }


def _build_drill_response(centers: List[dict]) -> dict:
    scenario = str(DRILL_STATE.get("scenario", "typhoon_signal_3"))
    ts = now_pht_iso()

    if scenario == "typhoon_signal_3":
        base_temp, base_rain, base_wind, base_gust, code, prob = 25.4, 34.8, 96.0, 118.0, 95, 95
    elif scenario == "heavy_monsoon":
        base_temp, base_rain, base_wind, base_gust, code, prob = 26.8, 19.5, 48.0, 64.0, 82, 88
    else:
        base_temp, base_rain, base_wind, base_gust, code, prob = 29.2, 0.0, 14.0, 22.0, 2, 15

    city_eval = evaluate_hazard(base_rain, base_wind, base_gust, code)
    center_weather = []

    for c in centers:
        is_coastal = ("San Jose" in c["barangay"] or "Sagkahan" in c["barangay"] or c["longitude"] > 125.002)
        c_rain = round(base_rain * (1.15 if is_coastal else 0.85), 1)
        c_wind = round(base_wind * (1.12 if is_coastal else 0.88), 1)
        c_gust = round(base_gust * (1.12 if is_coastal else 0.88), 1)
        ev = evaluate_hazard(c_rain, c_wind, c_gust, code)
        center_weather.append({
            "center_id": c["id"],
            "center_name": c["name"],
            "barangay": c["barangay"],
            "latitude": c["latitude"],
            "longitude": c["longitude"],
            "temperature_c": base_temp,
            "rain_mm": c_rain,
            "wind_speed_kmh": c_wind,
            "wind_gusts_kmh": c_gust,
            "weather_label": WMO_WEATHER_LABELS.get(code, "Severe Weather"),
            "hazard_level": ev["hazard_level"],
            "hazard_reason": ev["hazard_reason"],
        })

    return {
        "mode": "DRILL_SIMULATION",
        "drill_scenario": scenario,
        "source_api": "Open-Meteo Real-Time Forecast API (Drill Override Active)",
        "api_endpoint": OPEN_METEO_URL,
        "api_status": "SIMULATED_DRILL",
        "latency_ms": 2,
        "fetched_at": ts,
        "city": {
            "location": "Tacloban City, Leyte",
            "latitude": TACLOBAN_LAT,
            "longitude": TACLOBAN_LNG,
            "temperature_c": base_temp,
            "humidity_pct": 91 if scenario != "normal" else 74,
            "rain_mm": base_rain,
            "precipitation_prob": prob,
            "wind_speed_kmh": base_wind,
            "wind_gusts_kmh": base_gust,
            "weather_code": code,
            "weather_label": WMO_WEATHER_LABELS.get(code, "Weather Event"),
            **city_eval,
        },
        "centers": center_weather,
    }


async def fetch_live_weather(centers: List[dict], force_refresh: bool = False) -> dict:
    if DRILL_STATE.get("enabled"):
        return _build_drill_response(centers)

    now_epoch = time.time()
    if (
        not force_refresh
        and _WEATHER_CACHE["data"] is not None
        and (now_epoch - float(_WEATHER_CACHE["fetched_epoch"])) < 90
        and len(_WEATHER_CACHE["data"].get("centers", [])) == len(centers)
    ):
        return _WEATHER_CACHE["data"]

    lats = [str(TACLOBAN_LAT)] + [str(c["latitude"]) for c in centers]
    lngs = [str(TACLOBAN_LNG)] + [str(c["longitude"]) for c in centers]

    params = {
        "latitude": ",".join(lats),
        "longitude": ",".join(lngs),
        "current": "temperature_2m,relative_humidity_2m,rain,weather_code,wind_speed_10m,wind_gusts_10m",
        "hourly": "precipitation_probability",
        "forecast_days": 1,
        "timezone": "Asia/Manila",
    }

    t0 = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(OPEN_METEO_URL, params=params)
            resp.raise_for_status()
            payload = resp.json()
        latency_ms = int((time.perf_counter() - t0) * 1000)

        items = payload if isinstance(payload, list) else [payload]
        city_raw = items[0]
        city_cur = city_raw.get("current", {})
        hourly_probs = city_raw.get("hourly", {}).get("precipitation_probability", [0])
        precip_prob = int(hourly_probs[0]) if hourly_probs else 0

        city_rain = float(city_cur.get("rain", 0.0) or 0.0)
        city_wind = float(city_cur.get("wind_speed_10m", 0.0) or 0.0)
        city_gust = float(city_cur.get("wind_gusts_10m", 0.0) or 0.0)
        city_code = int(city_cur.get("weather_code", 0) or 0)
        city_eval = evaluate_hazard(city_rain, city_wind, city_gust, city_code)

        center_weather = []
        for idx, c in enumerate(centers):
            raw = items[idx + 1] if (idx + 1) < len(items) else city_raw
            cur = raw.get("current", city_cur)
            c_rain = float(cur.get("rain", 0.0) or 0.0)
            c_wind = float(cur.get("wind_speed_10m", 0.0) or 0.0)
            c_gust = float(cur.get("wind_gusts_10m", 0.0) or 0.0)
            c_code = int(cur.get("weather_code", 0) or 0)
            ev = evaluate_hazard(c_rain, c_wind, c_gust, c_code)
            center_weather.append({
                "center_id": c["id"],
                "center_name": c["name"],
                "barangay": c["barangay"],
                "latitude": c["latitude"],
                "longitude": c["longitude"],
                "temperature_c": float(cur.get("temperature_2m", 29.0) or 29.0),
                "rain_mm": c_rain,
                "wind_speed_kmh": c_wind,
                "wind_gusts_kmh": c_gust,
                "weather_label": WMO_WEATHER_LABELS.get(c_code, f"Code {c_code}"),
                "hazard_level": ev["hazard_level"],
                "hazard_reason": ev["hazard_reason"],
            })

        result = {
            "mode": "LIVE",
            "drill_scenario": None,
            "source_api": "Open-Meteo Real-Time Forecast API",
            "api_endpoint": OPEN_METEO_URL,
            "api_status": "CONNECTED",
            "latency_ms": latency_ms,
            "fetched_at": now_pht_iso(),
            "city": {
                "location": "Tacloban City, Leyte",
                "latitude": TACLOBAN_LAT,
                "longitude": TACLOBAN_LNG,
                "temperature_c": float(city_cur.get("temperature_2m", 29.0) or 29.0),
                "humidity_pct": int(city_cur.get("relative_humidity_2m", 75) or 75),
                "rain_mm": city_rain,
                "precipitation_prob": precip_prob,
                "wind_speed_kmh": city_wind,
                "wind_gusts_kmh": city_gust,
                "weather_code": city_code,
                "weather_label": WMO_WEATHER_LABELS.get(city_code, "Observed Conditions"),
                **city_eval,
            },
            "centers": center_weather,
        }
        _WEATHER_CACHE["fetched_epoch"] = now_epoch
        _WEATHER_CACHE["data"] = result
        return result

    except Exception as exc:
        fallback_eval = evaluate_hazard(0.0, 12.0, 18.0, 2)
        return {
            "mode": "OFFLINE_FALLBACK",
            "drill_scenario": None,
            "source_api": "Open-Meteo Real-Time Forecast API",
            "api_endpoint": OPEN_METEO_URL,
            "api_status": f"DEGRADED ({type(exc).__name__})",
            "latency_ms": int((time.perf_counter() - t0) * 1000),
            "fetched_at": now_pht_iso(),
            "city": {
                "location": "Tacloban City, Leyte",
                "latitude": TACLOBAN_LAT,
                "longitude": TACLOBAN_LNG,
                "temperature_c": 29.0,
                "humidity_pct": 78,
                "rain_mm": 0.0,
                "precipitation_prob": 20,
                "wind_speed_kmh": 12.0,
                "wind_gusts_kmh": 18.0,
                "weather_code": 2,
                "weather_label": "Cached Baseline (Network Unavailable)",
                **fallback_eval,
            },
            "centers": [
                {
                    "center_id": c["id"],
                    "center_name": c["name"],
                    "barangay": c["barangay"],
                    "latitude": c["latitude"],
                    "longitude": c["longitude"],
                    "temperature_c": 29.0,
                    "rain_mm": 0.0,
                    "wind_speed_kmh": 12.0,
                    "wind_gusts_kmh": 18.0,
                    "weather_label": "Cached Baseline",
                    "hazard_level": "NORMAL",
                    "hazard_reason": "Awaiting live Open-Meteo network telemetry",
                }
                for c in centers
            ],
        }
