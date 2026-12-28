import { memo, useEffect, useMemo, useState } from "react";
import { ImageOverlay, MapContainer, Marker, Polygon, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { Maximize2, Minimize2 } from "lucide-react";

const CITIES = [["Rabat", 34.02, -6.83], ["Kénitra", 34.26, -6.58], ["Khémisset", 33.82, -6.07], ["Sidi Kacem", 34.22, -5.71], ["Souk El Arbaa", 34.68, -6.0]];
const STOPS = [[59, 130, 246], [34, 211, 238], [74, 222, 128], [250, 204, 21], [249, 115, 22]];

function color(ratio) {
  const x = Math.max(0, Math.min(1, ratio)) * (STOPS.length - 1);
  const i = Math.min(STOPS.length - 2, Math.floor(x));
  return STOPS[i].map((v, k) => Math.round(v + (STOPS[i + 1][k] - v) * (x - i)));
}

function interpolate(points, lat, lon) {
  let sum = 0, total = 0;
  for (const p of points) {
    const w = 1 / Math.max(0.0004, ((p.lat - lat) * 1.15) ** 2 + (p.lon - lon) ** 2);
    sum += p.temperature * w; total += w;
  }
  return sum / total;
}

// Une seule image découpée selon la zone, au lieu de centaines de polygones.
function buildField(ring, points) {
  const lons = ring.map((c) => c[0]), lats = ring.map((c) => c[1]);
  const west = Math.min(...lons), east = Math.max(...lons), south = Math.min(...lats), north = Math.max(...lats);
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const unmerc = (y) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
  const top = merc(north), bottom = merc(south);
  const temps = points.map((p) => p.temperature);
  const min = Math.min(...temps), max = Math.max(...temps);
  const canvas = document.createElement("canvas");
  canvas.width = 240; canvas.height = 180;
  const ctx = canvas.getContext("2d");
  ctx.beginPath();
  ring.forEach(([lon, lat]) => ctx.lineTo(((lon - west) / (east - west)) * 240, ((top - merc(lat)) / (top - bottom)) * 180));
  ctx.clip();
  for (let y = 0; y < 180; y += 3) {
    const lat = unmerc(top - ((y + 1.5) / 180) * (top - bottom));
    for (let x = 0; x < 240; x += 3) {
      const t = interpolate(points, lat, west + ((x + 1.5) / 240) * (east - west));
      ctx.fillStyle = `rgb(${color((t - min) / (max - min || 1))})`;
      ctx.fillRect(x, y, 3, 3);
    }
  }
  return { url: canvas.toDataURL(), bounds: [[south, west], [north, east]], min, max };
}

function Behaviour({ location, expanded, onSelect }) {
  const map = useMap();
  useMapEvents({ click: (e) => onSelect({ name: "Point sélectionné", latitude: e.latlng.lat, longitude: e.latlng.lng }) });
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  // Sur mobile, la carte réduite laisse défiler la page.
  useEffect(() => {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    map.dragging[touch && !expanded ? "disable" : "enable"]();
    map.scrollWheelZoom[expanded ? "enable" : "disable"]();
  }, [map, expanded]);
  useEffect(() => { map.flyTo([location.latitude, location.longitude], map.getZoom(), { duration: 0.6 }); }, [location, map]);
  return null;
}

const pin = (html, cls) => L.divIcon({ className: "pin", html: `<span class="${cls}">${html}</span>`, iconSize: [0, 0] });

function WeatherMap({ location, points, boundary, onSelect }) {
  const [satellite, setSatellite] = useState(false);
  const [layer, setLayer] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const ring = boundary?.features?.[0]?.geometry?.coordinates?.[0];
  const valid = useMemo(() => points.filter((p) => Number.isFinite(p.temperature)), [points]);
  const field = useMemo(() => (ring && valid.length ? buildField(ring, valid) : null), [ring, valid]);

  useEffect(() => {
    if (!expanded) return;
    const close = (e) => e.key === "Escape" && setExpanded(false);
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", close);
    return () => { document.body.style.overflow = ""; window.removeEventListener("keydown", close); };
  }, [expanded]);

  return (
    <div className={expanded ? "map-frame expanded" : "map-frame"}>
      <MapContainer center={[location.latitude, location.longitude]} zoom={8} className="map">
        <TileLayer key={String(satellite)} className={satellite ? "" : "tiles-dark"} attribution="Tiles &copy; Esri" url={satellite ? "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" : "https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"} />
        {layer && field && <ImageOverlay url={field.url} bounds={field.bounds} opacity={0.55} />}
        {ring && <Polygon positions={ring.map(([lon, lat]) => [lat, lon])} interactive={false} pathOptions={{ color: "#fff", weight: 1.5, fill: false }} />}
        {valid.length > 0 && CITIES.map(([name, lat, lon]) => (
          <Marker key={name} position={[lat, lon]} icon={pin(`${name} <b>${Math.round(interpolate(valid, lat, lon))}°</b>`, "chip")}
            eventHandlers={{ click: () => onSelect({ name, latitude: lat, longitude: lon, country: "Maroc" }) }} />
        ))}
        <Marker position={[location.latitude, location.longitude]} icon={pin("", "dot")} interactive={false} />
        <Behaviour location={location} expanded={expanded} onSelect={onSelect} />
      </MapContainer>
      <div className="map-controls">
        <button aria-pressed={layer} onClick={() => setLayer(!layer)}>Température</button>
        <button aria-pressed={satellite} onClick={() => setSatellite(!satellite)}>{satellite ? "Carte ESRI" : "Satellite"}</button>
        <button onClick={() => setExpanded(!expanded)} aria-label={expanded ? "Réduire la carte" : "Agrandir la carte"}>{expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
      </div>
      {layer && field && <div className="legend">{Math.round(field.min)}°<i />{Math.round(field.max)}°</div>}
    </div>
  );
}

export default memo(WeatherMap);
