import { useEffect, useMemo, useState } from "react";
import { CloudRain, Droplets, LocateFixed, Search, Thermometer, Wind, Sunrise, Sunset, X } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import WeatherMap from "./WeatherMap";
import { directGrid, directGruContext, directWeather } from "./openMeteo";

const DEFAULT_LOCATION = { name: "Rabat-Salé", latitude: 34.02, longitude: -6.83, country: "Maroc" };
const API_BASE = import.meta.env.VITE_API_URL || "";

function formatTemperature(value) {
  return value != null && Number.isFinite(Number(value)) ? `${Math.round(Number(value))}°` : "—";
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

function Stat({ icon: Icon, label, value }) {
  return <div className="card stat"><span><Icon size={15} />{label}</span><strong>{value}</strong></div>;
}

const getJson = async (path, signal) => {
  const response = await fetch(`${API_BASE}${path}`, { signal });
  if (!response.ok) throw new Error(response.status);
  return response.json();
};

const postJson = async (path, body, signal) => {
  const response = await fetch(`${API_BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  if (!response.ok) throw new Error(response.status);
  return response.json();
};

export default function App() {
  const [location, setLocation] = useState(DEFAULT_LOCATION);
  const [weather, setWeather] = useState(null);
  const [modelInfo, setModelInfo] = useState(null);
  const [gruForecast, setGruForecast] = useState(null);
  const [points, setPoints] = useState([]);
  const [boundary, setBoundary] = useState(null);
  const [selectedDay, setSelectedDay] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Données fixes : chargées une seule fois.
  useEffect(() => {
    getJson("/api/boundary").then(setBoundary).catch(() => {});
    getJson("/api/grid").catch(() => directGrid()).then((d) => setPoints(d.points || [])).catch(() => {});
    getJson("/api/model-info").then(setModelInfo).catch(() => {});
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getJson(`/api/weather?lat=${location.latitude}&lon=${location.longitude}`, controller.signal)
      .catch((e) => { if (e.name === "AbortError") throw e; return directWeather(location, controller.signal); })
      .then((data) => { setWeather(data); setSelectedDay(0); setError(""); setLoading(false); })
      .catch((e) => { if (e.name !== "AbortError") { setWeather(null); setError("Le service météo est momentanément indisponible."); setLoading(false); } });
    getJson(`/api/gru-forecast?lat=${location.latitude}&lon=${location.longitude}`)
      .catch(async (error) => {
        if (error.name === "AbortError") throw error;
        const context = await directGruContext(location, controller.signal);
        return postJson("/api/gru-predict", context, controller.signal);
      })
      .then(setGruForecast)
      .catch((error) => { if (error.name !== "AbortError") setGruForecast(null); });
    return () => controller.abort();
  }, [location]);

  const current = weather?.current || {};
  const daily = weather?.daily || {};
  const hours = useMemo(() => {
    const h = weather?.hourly;
    if (!h?.time) return [];
    const now = weather.current?.time?.slice(0, 13);
    const start = selectedDay === 0 ? Math.max(0, h.time.findIndex((t) => t.startsWith(now))) : selectedDay * 24;
    return h.time.slice(start, start + 24).map((t, i) => ({ time: `${t.slice(11, 13)} h`, temperature: h.temperature_2m[start + i], rain: h.precipitation_probability[start + i] }));
  }, [weather, selectedDay]);

  const wet = [51, 53, 55, 61, 63, 65, 80, 81, 82, 95, 96, 99].includes(current.weather_code);
  const sky = current.is_day === 0 ? "night" : wet || current.weather_code >= 3 ? "grey" : "clear";
  const clock = (value) => value?.slice(11, 16) || "—";
  const openMeteoNextMean = daily.temperature_2m_mean?.[1];
  const gruDifference = gruForecast?.prediction != null && openMeteoNextMean != null
    ? gruForecast.prediction - openMeteoNextMean
    : null;

  return (
    <div className={`app ${sky}`}>
      <header>
        <strong className="brand">Météo Atlas</strong>
        <SearchBox onSelect={setLocation} />
        <button className="ghost" onClick={() => setLocation({ ...DEFAULT_LOCATION })}><LocateFixed size={16} /><span>Rabat-Salé</span></button>
      </header>
      <main aria-busy={loading}>
        {error && <p className="card error" role="alert">{error}</p>}
        <section className="top">
          <div className="card now">
            <h1>{location.name}</h1>
            <small>{loading ? "Actualisation…" : `${location.country || "Point sur la carte"} · mesure de ${clock(current.time)}`}</small>
            <div className="temp"><i>{current.is_day === 0 && current.weather_code <= 2 ? "🌙" : weatherIcon(current.weather_code)}</i><span>{formatTemperature(current.temperature_2m)}</span></div>
            <strong>{current.weather_label}</strong>
          </div>
          <div className="stats">
            <Stat icon={Thermometer} label="Ressenti" value={formatTemperature(current.apparent_temperature)} />
            <Stat icon={Wind} label="Vent" value={current.wind_speed_10m == null ? "—" : `${Math.round(current.wind_speed_10m)} km/h`} />
            <Stat icon={Droplets} label="Humidité" value={`${current.relative_humidity_2m ?? "—"} %`} />
            <Stat icon={CloudRain} label="Précipitations" value={current.precipitation == null ? "—" : `${current.precipitation} mm`} />
            <Stat icon={Sunrise} label="Lever" value={clock(daily.sunrise?.[selectedDay])} />
            <Stat icon={Sunset} label="Coucher" value={clock(daily.sunset?.[selectedDay])} />
          </div>
        </section>
        <section className="days">
          {(daily.time || []).map((day, i) => (
            <button key={day} className="card day" aria-pressed={i === selectedDay} onClick={() => setSelectedDay(i)}>
              <span>{formatDay(day, i)}</span><i>{weatherIcon(daily.weather_code[i])}</i>
              <span><b>{formatTemperature(daily.temperature_2m_max[i])}</b> {formatTemperature(daily.temperature_2m_min[i])}</span>
              <small><Droplets size={11} /> {daily.precipitation_probability_max[i] ?? 0} %</small>
            </button>
          ))}
        </section>
        <section className="card">
          <h2>Heure par heure</h2>
          <ResponsiveContainer width="100%" height={220}>
            <AreaChart data={hours}>
              <defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffc857" stopOpacity={0.55} /><stop offset="1" stopColor="#ffc857" stopOpacity={0} /></linearGradient></defs>
              <XAxis dataKey="time" tickLine={false} axisLine={false} minTickGap={24} stroke="#c3d0ea" />
              <YAxis width={30} tickLine={false} axisLine={false} domain={["dataMin - 2", "dataMax + 2"]} stroke="#c3d0ea" tickFormatter={Math.round} />
              <Tooltip contentStyle={{ background: "#14213d", border: 0, borderRadius: 12 }} formatter={(v) => [`${v} °C`, "Température"]} />
              <Area type="monotone" dataKey="temperature" stroke="#ffc857" strokeWidth={3} fill="url(#t)" />
            </AreaChart>
          </ResponsiveContainer>
          <div className="rain">{hours.filter((_, i) => i % 3 === 0).map((h) => <span key={h.time}>{h.time}<b>{h.rain} %</b></span>)}</div>
        </section>
        <section className="card">
          <h2>Carte des températures actuelles</h2>
          <WeatherMap location={location} points={points} boundary={boundary} onSelect={setLocation} />
        </section>
        <section className="card">
          <h2>Prévision locale GRU</h2>
          <p>Modèle entraîné sur l’historique de {modelInfo?.scope || "Rabat-Salé"}, avec {modelInfo?.context_days || 7} jours de contexte. {modelInfo?.note}</p>
          <div className="gru-comparison">
            <div><span>GRU — Demain</span><strong>{formatTemperature(gruForecast?.prediction)}</strong></div>
            <div><span>Open-Meteo — Demain</span><strong>{formatTemperature(openMeteoNextMean)}</strong></div>
            <div><span>Écart GRU / référence</span><strong>{gruDifference == null ? "—" : `${gruDifference >= 0 ? "+" : ""}${gruDifference.toFixed(1)}°`}</strong></div>
          </div>
          <small className="comparison-note">La comparaison porte sur la température moyenne journalière de demain (J+1). Open-Meteo reste la référence opérationnelle affichée par la carte.</small>
          <a className="github-link" href="https://github.com/Alban998/dl_prevision_meteo_g2" target="_blank" rel="noreferrer">Voir le projet sur GitHub ↗</a>
        </section>
      </main>
      <footer><span>© 2026 Alban Komla HENOVI</span><span>Projet Deep Learning · MSCM</span><span>Supervision : Mme Ayah LYACOUBI</span></footer>
    </div>
  );
}
