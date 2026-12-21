"""Téléchargement et préparation des données Open-Meteo."""

import pandas as pd
import requests


FEATURES = [
    "temperature",
    "precipitation_sum",
    "surface_pressure_mean",
    "wind_speed_10m_max",
    "relative_humidity_2m_mean",
]


def fetch_weather_data(
    latitude=34.02,
    longitude=-6.83,
    start_date="2023-01-01",
    end_date="2025-12-31",
):
    """Télécharge les données journalières et renvoie un DataFrame nettoyé."""

    response = requests.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": latitude,
            "longitude": longitude,
            "start_date": start_date,
            "end_date": end_date,
            "daily": [
                "temperature_2m_mean",
                "precipitation_sum",
                "surface_pressure_mean",
                "wind_speed_10m_max",
                "relative_humidity_2m_mean",
            ],
            "timezone": "Africa/Casablanca",
        },
        timeout=60,
    )
    response.raise_for_status()
    payload = response.json()
    if "daily" not in payload:
        raise ValueError("La réponse Open-Meteo ne contient pas de données daily.")

    df = pd.DataFrame(payload["daily"]).rename(
        columns={"time": "timestamp", "temperature_2m_mean": "temperature"}
    )
    df["timestamp"] = pd.to_datetime(df["timestamp"])
    df = df.dropna().reset_index(drop=True)
    df["id"] = "station_1"
    return df
