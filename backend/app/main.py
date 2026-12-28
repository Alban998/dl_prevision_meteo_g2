from __future__ import annotations

import asyncio
import json
import os
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import httpx
import numpy as np
import torch
import torch.nn as nn
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


OPEN_METEO_FORECAST = "https://api.open-meteo.com/v1/forecast"
OPEN_METEO_GEOCODING = "https://geocoding-api.open-meteo.com/v1/search"
ROOT = Path(__file__).resolve().parents[2]

app = FastAPI(
    title="Météo Atlas API",
    version="0.1.0",
    description="API météo géospatiale pour la prévision à court terme.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("CORS_ORIGINS", "*").split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class Location(BaseModel):
    name: str
    latitude: float
    longitude: float
    country: str | None = None
    admin1: str | None = None


class SearchResponse(BaseModel):
    results: list[Location]


class GRUPredictRequest(BaseModel):
    rows: list[list[float]]
    forecast_date: str | None = None
    latitude: float = 34.02
    longitude: float = -6.83


class WeatherGRU(nn.Module):
    def __init__(self, input_size: int, hidden_size: int = 64):
        super().__init__()
        self.gru = nn.GRU(input_size, hidden_size, batch_first=True)
        self.fc = nn.Linear(hidden_size, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        output, _ = self.gru(x)
        return self.fc(output[:, -1, :]).squeeze(-1)


def _weather_code_label(code: int | None) -> str:
    labels = {
        0: "Ciel dégagé",
        1: "Principalement dégagé",
        2: "Partiellement nuageux",
        3: "Couvert",
        45: "Brouillard",
        48: "Brouillard givrant",
        51: "Bruine légère",
        53: "Bruine modérée",
        55: "Bruine dense",
        61: "Pluie faible",
        63: "Pluie modérée",
        65: "Pluie forte",
        71: "Neige faible",
        73: "Neige modérée",
        75: "Neige forte",
        80: "Averses faibles",
        81: "Averses modérées",
        82: "Averses fortes",
        95: "Orage",
        96: "Orage avec grêle",
        99: "Orage intense",
    }
    return labels.get(code or 0, "Conditions variables")


CACHE_TTL = 900  # secondes
_cache: dict[str, tuple[float, Any]] = {}
_lock = asyncio.Lock()


async def _get_json(url: str, params: dict[str, Any]) -> Any:
    key = url + json.dumps(params, sort_keys=True)
    # Le verrou évite que des visiteurs simultanés répètent le même appel.
    async with _lock:
        hit = _cache.get(key)
        if hit and time.monotonic() - hit[0] < CACHE_TTL:
            return hit[1]
        try:
            async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
                response = await client.get(url, params=params)
                response.raise_for_status()
                data = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            if hit:  # mieux vaut une donnée un peu ancienne qu'une erreur
                return hit[1]
            raise HTTPException(status_code=503, detail="Service météo indisponible") from exc
        if len(_cache) >= 200:
            _cache.clear()
        _cache[key] = (time.monotonic(), data)
        return data


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "meteo-atlas-api"}


@app.get("/api/geocode", response_model=SearchResponse)
async def geocode(q: str = Query(min_length=2, max_length=80)) -> SearchResponse:
    payload = await _get_json(
        OPEN_METEO_GEOCODING,
        {"name": q, "count": 6, "language": "fr", "format": "json"},
    )
    results = [
        Location(
            name=item["name"],
            latitude=item["latitude"],
            longitude=item["longitude"],
            country=item.get("country"),
            admin1=item.get("admin1"),
        )
        for item in payload.get("results", [])
    ]
    return SearchResponse(results=results)


@app.get("/api/weather")
async def weather(
    lat: float = Query(33.5731, ge=-90, le=90),
    lon: float = Query(-7.5898, ge=-180, le=180),
) -> dict[str, Any]:
    payload = await _get_json(
        OPEN_METEO_FORECAST,
        {
            "latitude": round(lat, 2),
            "longitude": round(lon, 2),
            "timezone": "auto",
            "forecast_days": 7,
            "current": [
                "temperature_2m",
                "relative_humidity_2m",
                "apparent_temperature",
                "is_day",
                "precipitation",
                "weather_code",
                "wind_speed_10m",
            ],
            "hourly": ["temperature_2m", "precipitation_probability", "weather_code"],
            "daily": [
                "weather_code",
                "temperature_2m_mean",
                "temperature_2m_max",
                "temperature_2m_min",
                "apparent_temperature_max",
                "precipitation_probability_max",
                "sunrise",
                "sunset",
            ],
        },
    )

    current = payload.get("current", {})
    current["weather_label"] = _weather_code_label(current.get("weather_code"))
    daily = payload.get("daily", {})
    daily["weather_labels"] = [_weather_code_label(code) for code in daily.get("weather_code", [])]
    return {
        "location": {"latitude": lat, "longitude": lon, "timezone": payload.get("timezone")},
        "current": current,
        "daily": daily,
        "hourly": payload.get("hourly", {}),
        "units": {"temperature": "°C", "wind": "km/h", "precipitation": "mm"},
        "source": "Open-Meteo / ERA5",
    }


def _geometry_bounds(value: Any) -> list[float]:
    if isinstance(value, list) and value and isinstance(value[0], (int, float)):
        return [float(value[0]), float(value[1]), float(value[0]), float(value[1])]
    bounds = [float("inf"), float("inf"), float("-inf"), float("-inf")]
    for item in value or []:
        child = _geometry_bounds(item)
        bounds[0] = min(bounds[0], child[0]); bounds[1] = min(bounds[1], child[1])
        bounds[2] = max(bounds[2], child[2]); bounds[3] = max(bounds[3], child[3])
    return bounds


def _study_bounds() -> list[float]:
    boundary_path = ROOT / "data" / "rabat-sale-kenitra.geojson"
    if boundary_path.exists():
        boundary = json.loads(boundary_path.read_text(encoding="utf-8"))
        geometries = [feature.get("geometry", {}).get("coordinates", []) for feature in boundary.get("features", [])]
        return _geometry_bounds(geometries)
    return [-7.32, 33.66, -5.52, 34.92]


def _grid_coordinates(rows: int = 8, cols: int = 9) -> list[tuple[float, float]]:
    west, south, east, north = _study_bounds()
    return [
        (round(south + (north - south) * row / (rows - 1), 4), round(west + (east - west) * col / (cols - 1), 4))
        for row in range(rows)
        for col in range(cols)
    ]


@app.get("/api/grid")
async def weather_grid(
    lat: float = Query(34.02, ge=-90, le=90),
    lon: float = Query(-6.83, ge=-180, le=180),
) -> dict[str, Any]:
    """Return a temperature field suitable for a Leaflet thematic layer."""
    coordinates = _grid_coordinates()
    payload = await _get_json(
        OPEN_METEO_FORECAST,
        {
            "latitude": ",".join(str(value) for value, _ in coordinates),
            "longitude": ",".join(str(value) for _, value in coordinates),
            "timezone": "auto",
            "forecast_days": 1,
            "current": ["temperature_2m", "weather_code", "wind_speed_10m"],
        },
    )
    items = payload if isinstance(payload, list) else [payload]
    points = []
    for (grid_lat, grid_lon), item in zip(coordinates, items):
        current = item.get("current", {})
        points.append({
            "lat": grid_lat,
            "lon": grid_lon,
            "temperature": current.get("temperature_2m"),
            "weather_code": current.get("weather_code"),
            "weather_label": _weather_code_label(current.get("weather_code")),
            "wind_speed": current.get("wind_speed_10m"),
        })
    return {"center": {"lat": lat, "lon": lon}, "points": points, "source": "Open-Meteo / ERA5"}


@app.get("/api/boundary")
async def boundary() -> dict[str, Any]:
    boundary_path = ROOT / "data" / "rabat-sale-kenitra.geojson"
    if not boundary_path.exists():
        return {"type": "FeatureCollection", "features": []}
    try:
        return json.loads(boundary_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=500, detail="La couche géographique est invalide.") from exc


@app.get("/api/model-info")
async def model_info() -> dict[str, Any]:
    checkpoint = ROOT / "models" / "gru_meteo.pth"
    scaler = ROOT / "models" / "scaler_params.npz"
    return {
        "name": "GRU météo local",
        "available": checkpoint.exists() and scaler.exists(),
        "scope": "Rabat-Salé",
        "horizon": "J+1",
        "context_days": 7,
        "note": "La prévision GRU est une estimation locale et ne remplace pas une prévision opérationnelle multi-sites.",
    }


def _run_gru(rows: list[list[float]]) -> float:
    checkpoint = ROOT / "models" / "gru_meteo.pth"
    scaler_path = ROOT / "models" / "scaler_params.npz"
    if not checkpoint.exists() or not scaler_path.exists():
        raise HTTPException(status_code=503, detail="Les poids du modèle GRU sont indisponibles.")
    values = np.asarray(rows, dtype=np.float32)
    if values.shape != (7, 5) or not np.isfinite(values).all():
        raise HTTPException(status_code=422, detail="Le GRU attend une séquence de 7 jours et 5 variables.")
    scaler = np.load(scaler_path)
    means = scaler["means"].astype(np.float32)
    stds = scaler["stds"].astype(np.float32)
    scaled = (values - means) / np.where(stds == 0, 1, stds)
    model = WeatherGRU(input_size=5)
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
    model.eval()
    with torch.no_grad():
        prediction_scaled = model(torch.tensor(scaled[None, :, :], dtype=torch.float32)).item()
    return float(prediction_scaled * stds[0] + means[0])


@app.get("/api/gru-forecast")
async def gru_forecast(
    lat: float = Query(34.02, ge=-90, le=90),
    lon: float = Query(-6.83, ge=-180, le=180),
) -> dict[str, Any]:
    """Run the trained local GRU on the latest seven daily weather records."""
    checkpoint = ROOT / "models" / "gru_meteo.pth"
    scaler_path = ROOT / "models" / "scaler_params.npz"
    if not checkpoint.exists() or not scaler_path.exists():
        raise HTTPException(status_code=503, detail="Les poids du modèle GRU sont indisponibles.")

    payload = await _get_json(
        OPEN_METEO_FORECAST,
        {
            "latitude": round(lat, 2),
            "longitude": round(lon, 2),
            "timezone": "Africa/Casablanca",
            "past_days": 7,
            "forecast_days": 1,
            "daily": [
                "temperature_2m_mean",
                "precipitation_sum",
                "surface_pressure_mean",
                "wind_speed_10m_max",
                "relative_humidity_2m_mean",
            ],
        },
    )
    daily = payload.get("daily", {})
    feature_names = [
        "temperature_2m_mean",
        "precipitation_sum",
        "surface_pressure_mean",
        "wind_speed_10m_max",
        "relative_humidity_2m_mean",
    ]
    rows = np.array([[daily.get(name, [])[index] for name in feature_names] for index in range(len(daily.get("time", [])))], dtype=np.float32)
    if len(rows) < 7 or not np.isfinite(rows[-7:]).all():
        raise HTTPException(status_code=503, detail="Données insuffisantes pour la prévision GRU.")

    scaler = np.load(scaler_path)
    means = scaler["means"].astype(np.float32)
    stds = scaler["stds"].astype(np.float32)
    scaled = (rows[-7:] - means) / np.where(stds == 0, 1, stds)
    model = WeatherGRU(input_size=5)
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
    model.eval()
    with torch.no_grad():
        prediction_scaled = model(torch.tensor(scaled[None, :, :], dtype=torch.float32)).item()
    prediction = float(prediction_scaled * stds[0] + means[0])
    last_observed_date = daily.get("time", [None])[-1]
    forecast_date = (date.fromisoformat(last_observed_date) + timedelta(days=1)).isoformat() if last_observed_date else None
    return {
        "model": "GRU météo local",
        "prediction": round(prediction, 2),
        "date": forecast_date,
        "latitude": lat,
        "longitude": lon,
        "context_days": 7,
        "source": "Open-Meteo + modèle GRU entraîné localement",
    }


@app.post("/api/gru-predict")
async def gru_predict(request: GRUPredictRequest) -> dict[str, Any]:
    """Run the GRU on a seven-day context fetched by the visitor's browser."""
    prediction = _run_gru(request.rows)
    return {
        "model": "GRU météo local",
        "prediction": round(prediction, 2),
        "date": request.forecast_date,
        "latitude": request.latitude,
        "longitude": request.longitude,
        "context_days": 7,
        "source": "Open-Meteo côté navigateur + modèle GRU entraîné localement",
    }

