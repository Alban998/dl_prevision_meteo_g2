"""Prepare the study-area boundary from the Moroccan communes GeoPackage."""

from pathlib import Path

import geopandas as gpd


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "communes_maroc2.gpkg"
TARGET = ROOT / "data" / "rabat-sale-kenitra.geojson"

# Broad administrative envelope around Rabat-Salé-Kénitra.
MIN_LON, MIN_LAT, MAX_LON, MAX_LAT = -7.45, 33.0, -5.2, 35.2

communes = gpd.read_file(SOURCE).to_crs(4326)
selected = communes.cx[MIN_LON:MAX_LON, MIN_LAT:MAX_LAT].copy()
if selected.empty:
    raise RuntimeError("Aucune commune trouvée dans l'emprise de la zone d'étude.")

boundary = selected.geometry.union_all()
result = gpd.GeoDataFrame(
    [{"name": "Rabat-Salé-Kénitra", "source": "communes_maroc2.gpkg"}],
    geometry=[boundary],
    crs="EPSG:4326",
)
result.to_file(TARGET, driver="GeoJSON")
print(f"{len(selected)} communes sélectionnées -> {TARGET}")

