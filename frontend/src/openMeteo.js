// Secours : appel direct depuis le navigateur quand l'API Render est limitée.
const URL_BASE = "https://api.open-meteo.com/v1/forecast";
const LABELS = { 0: "Ciel dégagé", 1: "Principalement dégagé", 2: "Partiellement nuageux", 3: "Couvert", 45: "Brouillard", 48: "Brouillard givrant", 51: "Bruine légère", 53: "Bruine modérée", 55: "Bruine dense", 61: "Pluie faible", 63: "Pluie modérée", 65: "Pluie forte", 71: "Neige faible", 73: "Neige modérée", 75: "Neige forte", 80: "Averses faibles", 81: "Averses modérées", 82: "Averses fortes", 95: "Orage", 96: "Orage avec grêle", 99: "Orage intense" };
const label = (code) => LABELS[code] || "Conditions variables";

async function call(params, signal) {
  const response = await fetch(`${URL_BASE}?${new URLSearchParams(params)}`, { signal });
  if (!response.ok) throw new Error(response.status);
  return response.json();
}

export async function directWeather({ latitude, longitude }, signal) {
  const data = await call({
    latitude, longitude, timezone: "auto", forecast_days: 7,
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m",
    hourly: "temperature_2m,precipitation_probability,weather_code",
    daily: "weather_code,temperature_2m_mean,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
  }, signal);
  data.current.weather_label = label(data.current.weather_code);
  data.daily.weather_labels = data.daily.weather_code.map(label);
  return data;
}

export async function directGruContext({ latitude, longitude }, signal) {
  const data = await call({
    latitude, longitude, timezone: "Africa/Casablanca", past_days: 7, forecast_days: 1,
    daily: "temperature_2m_mean,precipitation_sum,surface_pressure_mean,wind_speed_10m_max,relative_humidity_2m_mean",
  }, signal);
  const names = ["temperature_2m_mean", "precipitation_sum", "surface_pressure_mean", "wind_speed_10m_max", "relative_humidity_2m_mean"];
  const values = Array.from({ length: data.daily.time.length }, (_, index) => names.map((name) => data.daily[name][index])).slice(-7);
  const last = data.daily.time[data.daily.time.length - 1];
  const next = new Date(`${last}T12:00:00`);
  next.setDate(next.getDate() + 1);
  return { rows: values, forecast_date: next.toISOString().slice(0, 10), latitude, longitude };
}

export async function directGrid() {
  const coords = [];
  for (let r = 0; r < 8; r++) for (let c = 0; c < 9; c++) coords.push([(33.66 + (1.26 * r) / 7).toFixed(4), (-7.32 + (1.8 * c) / 8).toFixed(4)]);
  const items = await call({ latitude: coords.map((p) => p[0]).join(","), longitude: coords.map((p) => p[1]).join(","), current: "temperature_2m" });
  return { points: items.map((item, i) => ({ lat: +coords[i][0], lon: +coords[i][1], temperature: item.current.temperature_2m })) };
}
