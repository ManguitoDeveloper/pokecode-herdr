from pathlib import Path

from catalog import sheet as ets

CATALOG = Path(__file__).resolve().parent / "catalog" / "trees.json"
SOURCES = ets.STATE / "iberia" / "tilesets"
ETS = "ets"
