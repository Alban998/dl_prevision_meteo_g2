import { useEffect, useMemo, useState } from "react";
import {
  CloudRain,
  Compass,
  Droplets,
  LocateFixed,
  Map as MapIcon,
  Menu,
  Search,
  Sparkles,
  Sun,
  Wind,
  X,
} from "lucide-react";
import {
  CircleMarker,
  GeoJSON,
  LayersControl,
  MapContainer,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { featureCollection, polygon } from "@turf/helpers";
import intersect from "@turf/intersect";

const DEFAULT_LOCATION = { name: "Rabat-Salé", latitude: 34.02, longitude: -6.83, country: "Maroc" };
const API_BASE = import.meta.env.VITE_API_URL || "";

function formatTemperature(value) {
  return Number.isFinite(Number(value)) ? `${Math.round(Number(value))}°` : "—";
}

function formatDay(value, index) {
  if (index === 0) return "Aujourd'hui";
  return new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric" }).format(new Date(`${value}T12:00:00`));
}

function weatherIcon(code) {
  if ([51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(Number(code))) return "🌧️";
  if ([1, 2].includes(Number(code))) return "⛅";
  if ([3, 45, 48].includes(Number(code))) return "☁️";
  return "☀️";
}

function MapViewport({ location }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo([location.latitude, location.longitude], 9, { duration: 0.8 });
  }, [location, map]);
  return null;
}

function MapClick({ onSelect }) {
  useMapEvents({ click: (event) => onSelect({ name: "Point sélectionné", latitude: event.latlng.lat, longitude: event.latlng.lng }) });
  return null;
}

function temperatureColor(value) {
  const min = 8;
  const max = 32;
  const ratio = Math.max(0, Math.min(1, (Number(value) - min) / (max - min)));
  const hue = 220 - ratio * 205;
  return `hsl(${hue}, 82%, 48%)`;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [xi, yi] = ring[index];
    const [xj, yj] = ring[previous];
    const intersects = ((yi > lat) !== (yj > lat)) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

function pointInGeometry(lon, lat, geometry) {
  if (!geometry) return false;
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  return polygons.some((polygon) => pointInRing(lon, lat, polygon[0]) && !polygon.slice(1).some((hole) => pointInRing(lon, lat, hole)));
}

function ForecastLayer({ points, boundary }) {
  if (!boundary?.features?.length || !points?.length) {
    return boundary?.features?.length > 0 ? <GeoJSON data={boundary} style={{ color: "#135a91", weight: 2, fillColor: "#3b9be826", fillOpacity: 0.14, dashArray: "6 5" }} /> : null;
  }
  const coordinatePairs = [];
  const collectCoordinates = (value) => {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === "number" && typeof value[1] === "number") coordinatePairs.push(value);
    else value.forEach(collectCoordinates);
  };
  collectCoordinates(boundary?.features?.[0]?.geometry?.coordinates || []);
  const longitudes = coordinatePairs.map((coordinate) => coordinate[0]);
  const latitudes = coordinatePairs.map((coordinate) => coordinate[1]);
  const west = Math.min(...longitudes);
  const east = Math.max(...longitudes);
  const south = Math.min(...latitudes);
  const north = Math.max(...latitudes);
  const rows = 18;
  const cols = 24;
  const interpolate = (lat, lon) => {
    let weighted = 0;
    let weights = 0;
    points.forEach((point) => {
      const distance = Math.max(0.02, Math.hypot((point.lat - lat) * 1.15, point.lon - lon));
      const weight = 1 / (distance * distance);
      weighted += Number(point.temperature || 0) * weight;
      weights += weight;
    });
    return weights ? weighted / weights : 0;
  };
  const cells = [];
  const boundaryFeature = boundary.features[0];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const lat1 = south + ((north - south) * row) / rows;
      const lat2 = south + ((north - south) * (row + 1)) / rows;
      const lon1 = west + ((east - west) * col) / cols;
      const lon2 = west + ((east - west) * (col + 1)) / cols;
      const centerLat = (lat1 + lat2) / 2;
      const centerLon = (lon1 + lon2) / 2;
      if (pointInGeometry(centerLon, centerLat, boundaryFeature.geometry)) {
        const cellFeature = polygon([[[lon1, lat1], [lon2, lat1], [lon2, lat2], [lon1, lat2], [lon1, lat1]]]);
        const clipped = intersect(featureCollection([cellFeature, boundaryFeature]));
        if (clipped) cells.push({ lat: centerLat, lon: centerLon, temperature: interpolate(centerLat, centerLon), geometry: clipped });
      }
    }
  }
  return <>
    {boundary?.features?.length > 0 && <GeoJSON data={boundary} style={{ color: "#135a91", weight: 2, fillColor: "#3b9be826", fillOpacity: 0.14, dashArray: "6 5" }} />}
    {cells.map((cell) => <GeoJSON key={`${cell.lat}-${cell.lon}`} data={cell.geometry} style={{ color: temperatureColor(cell.temperature), fillColor: temperatureColor(cell.temperature), fillOpacity: 0.34, weight: 0 }}><Popup><strong>{formatTemperature(cell.temperature)}C</strong><br />Interpolation spatiale de la température</Popup></GeoJSON>)}
  </>;
}

function SearchBox({ onSelect }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (query.trim().length < 2) return;
    const response = await fetch(`${API_BASE}/api/geocode?q=${encodeURIComponent(query)}`);
    const data = await response.json();
    setResults(data.results || []);
    setOpen(true);
  }

  return (
    <div className="search-wrap">
      <form className="search-box" onSubmit={submit}>
        <Search size={17} aria-hidden="true" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Rechercher une ville ou une région" aria-label="Rechercher une ville" />
        {query && <button type="button" className="icon-button" onClick={() => { setQuery(""); setResults([]); setOpen(false); }} aria-label="Effacer"><X size={16} /></button>}
      </form>
      {open && results.length > 0 && (
        <div className="search-results">
          {results.map((result) => (
            <button key={`${result.latitude}-${result.longitude}`} onClick={() => { onSelect(result); setQuery(result.name); setOpen(false); }}>
              <span>{result.name}</span><small>{[result.admin1, result.country].filter(Boolean).join(", ")}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ icon: Icon, label, value, hint }) {
  return <div className="stat"><div className="stat-icon"><Icon size={16} /></div><div><span>{label}</span><strong>{value}</strong><small>{hint}</small></div></div>;
}

export default function App() {
  const [location, setLocation] = useState(DEFAULT_LOCATION);
  const [weather, setWeather] = useState(null);
  const [modelInfo, setModelInfo] = useState(null);
  const [forecastGrid, setForecastGrid] = useState([]);
  const [boundary, setBoundary] = useState(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    Promise.all([
      fetch(`${API_BASE}/api/weather?lat=${location.latitude}&lon=${location.longitude}`).then((response) => response.json()),
      fetch(`${API_BASE}/api/model-info`).then((response) => response.json()),
      fetch(`${API_BASE}/api/grid?lat=${location.latitude}&lon=${location.longitude}`).then((response) => response.json()),
      fetch(`${API_BASE}/api/boundary`).then((response) => response.json()),
    ])
      .then(([weatherData, modelData, gridData, boundaryData]) => { setWeather(weatherData); setModelInfo(modelData); setForecastGrid(gridData.points || []); setBoundary(boundaryData); setSelectedDay(0); setError(""); })
      .catch(() => setError("Le service météo est momentanément indisponible."))
      .finally(() => setLoading(false));
  }, [location]);

  const chartData = useMemo(() => {
    if (!weather?.hourly?.time) return [];
    const start = selectedDay * 24;
    return weather.hourly.time.slice(start, start + 24).map((time, index) => ({
      time: new Date(time).toLocaleTimeString("fr-FR", { hour: "2-digit" }),
      temperature: weather.hourly.temperature_2m[start + index],
      precipitation: weather.hourly.precipitation_probability[start + index],
    }));
  }, [weather, selectedDay]);

  const daily = weather?.daily?.time || [];
  const current = weather?.current || {};
  const selectLocation = (next) => { setLoading(true); setLocation(next); };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand"><div className="brand-mark"><Sparkles size={18} /></div><div><strong>Météo Atlas</strong><span>Géovisualisation intelligente</span></div></div>
        <nav className={menuOpen ? "nav open" : "nav"}><a className="active" href="#carte">Carte</a><a href="#previsions">Prévisions</a><a href="#analyse">Analyse</a></nav>
        <button className="menu-button" onClick={() => setMenuOpen((value) => !value)} aria-label="Ouvrir le menu"><Menu size={21} /></button>
        <div className="live-pill"><span /> Données en direct</div>
      </header>

      <main>
        <section className="hero"><div><p className="eyebrow"><MapIcon size={14} /> OBSERVATOIRE MÉTÉOROLOGIQUE</p><h1>Comprendre le ciel,<br /><em>anticiper demain.</em></h1><p className="hero-copy">Une lecture claire et précise des conditions météorologiques, enrichie par les données locales et l'apprentissage automatique.</p></div><div className="hero-actions"><button className="secondary-button" onClick={() => selectLocation(DEFAULT_LOCATION)}><LocateFixed size={16} /> Revenir à Rabat-Salé</button></div></section>

        <section className="workspace" id="carte">
          <div className="map-card">
            <div className="map-toolbar"><SearchBox onSelect={selectLocation} /><span className="map-hint">Cliquez sur la carte pour explorer une zone</span></div>
            <div className="map-frame"><MapContainer center={[location.latitude, location.longitude]} zoom={8} scrollWheelZoom className="map"><LayersControl position="topright"><LayersControl.BaseLayer checked name="OpenStreetMap"><TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" /></LayersControl.BaseLayer><LayersControl.BaseLayer name="Esri — carte claire"><TileLayer attribution="Tiles &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}" /></LayersControl.BaseLayer><LayersControl.BaseLayer name="Esri — satellite"><TileLayer attribution="Tiles &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" /></LayersControl.BaseLayer></LayersControl><MapViewport location={location} /><MapClick onSelect={selectLocation} /><ForecastLayer points={forecastGrid} boundary={boundary} /><CircleMarker center={[location.latitude, location.longitude]} radius={13} pathOptions={{ color: "#0b3f70", fillColor: "#55b4ff", fillOpacity: 0.9, weight: 3 }} /></MapContainer><div className="map-label"><span className="pulse" /> Prévision au sol <strong>{forecastGrid.length} points</strong><span className="map-temperature-legend"><i /> frais <i className="warm" /> chaud</span></div></div>
          </div>
          <aside className="current-panel">
            <div className="panel-kicker">SITUATION ACTUELLE <span>•</span> {weather?.location?.timezone || "—"}</div>
            <h2>{location.name}</h2><p className="coordinates">{location.country || "Exploration libre"} · {Number(location.latitude).toFixed(3)}° N, {Math.abs(Number(location.longitude)).toFixed(3)}° O</p>
            {loading ? <div className="loading-state">Actualisation des données…</div> : error ? <div className="error-state">{error}</div> : <><div className="current-temperature"><span>{formatTemperature(current.temperature_2m)}</span><div><strong>{current.weather_label}</strong><small>Ressenti {formatTemperature(current.apparent_temperature)}</small></div></div><div className="stats-grid"><Stat icon={Droplets} label="Humidité" value={`${current.relative_humidity_2m ?? "—"}%`} hint="relative" /><Stat icon={Wind} label="Vent" value={`${Math.round(current.wind_speed_10m ?? 0)} km/h`} hint="à 10 mètres" /><Stat icon={CloudRain} label="Précipitations" value={`${current.precipitation ?? 0} mm`} hint="dernière mesure" /></div></>}
            <div className="data-source"><span>Source</span><strong>Open-Meteo · ERA5</strong><small>Actualisé automatiquement</small></div>
          </aside>
        </section>

        <section className="forecast-section" id="previsions"><div className="section-heading"><div><p className="eyebrow">HORIZON À 7 JOURS</p><h2>La semaine en un regard</h2></div><span className="forecast-note">Sélectionnez un jour pour explorer sa courbe horaire</span></div><div className="forecast-grid">{daily.map((day, index) => <button className={index === selectedDay ? "day-card selected" : "day-card"} key={day} onClick={() => setSelectedDay(index)} aria-pressed={index === selectedDay}><span>{formatDay(day, index)}</span><div className="day-icon">{weatherIcon(weather.daily.weather_code[index])}</div><strong>{formatTemperature(weather.daily.temperature_2m_max[index])}</strong><small>{formatTemperature(weather.daily.temperature_2m_min[index])}</small><p>{weather.daily.weather_labels[index]}</p><div className="rain-prob"><CloudRain size={13} /> {weather.daily.precipitation_probability_max[index] ?? 0}%</div></button>)}</div></section>

        <section className="analysis-section" id="analyse"><div className="chart-card"><div className="section-heading"><div><p className="eyebrow">ÉVOLUTION SUR 24 HEURES</p><h2>Température & précipitations</h2></div><span className="chart-legend"><i /> Température <i className="rain-dot" /> Probabilité de pluie</span></div><div className="chart"><ResponsiveContainer width="100%" height={230}><LineChart data={chartData}><XAxis dataKey="time" tickLine={false} axisLine={false} interval={3} /><YAxis yAxisId="temp" tickLine={false} axisLine={false} width={34} /><YAxis yAxisId="rain" orientation="right" domain={[0, 100]} hide /><Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #dce5ef" }} /><Line yAxisId="temp" type="monotone" dataKey="temperature" stroke="#1687f8" strokeWidth={3} dot={false} /><Line yAxisId="rain" type="monotone" dataKey="precipitation" stroke="#8f79e8" strokeWidth={2} dot={false} strokeDasharray="5 5" /></LineChart></ResponsiveContainer></div></div><div className="model-card"><div className="model-icon"><Sparkles size={18} /></div><p className="eyebrow">INTELLIGENCE LOCALE</p><h3>Prévision GRU</h3><p>Un modèle entraîné sur les données historiques de Rabat-Salé pour une lecture complémentaire à J+1.</p><div className="model-meta"><span>Contexte</span><strong>{modelInfo?.context_days || 7} jours</strong><span>Périmètre</span><strong>{modelInfo?.scope || "Rabat-Salé"}</strong></div><small>{modelInfo?.note || ""}</small></div></section>
      </main>
      <footer><span>© 2026 Alban Komla HENOVI</span><span>Projet Deep Learning · MSCM</span><span>Supervision : Mme Ayah LYACOUBI</span></footer>
    </div>
  );
}

