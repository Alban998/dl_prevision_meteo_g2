import json
from pathlib import Path


notebook = Path(__file__).parents[1] / "notebooks" / "01_weather_forecasting.ipynb"
data = json.loads(notebook.read_text(encoding="utf-8"))
namespace = {}
code_cells = [cell for cell in data["cells"] if cell["cell_type"] == "code"]
print(f"code_cells={len(code_cells)}", flush=True)

for number, cell in enumerate(code_cells, start=1):
    print(f"running_cell={number}", flush=True)
    exec("".join(cell.get("source", [])), namespace)

print("EXECUTION_OK", flush=True)
