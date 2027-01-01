"""Fetch one pinned CC0 source GLB into local storage, never at game startup."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

catalog = json.loads(Path(__file__).with_name("catalog.json").read_text())
models = {item["id"]: item for item in catalog["models"]}
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("model", choices=models)
parser.add_argument("--out", type=Path, default=Path(".qa/jp-station"))
args = parser.parse_args()
item = models[args.model]
with urlopen("https://3d-api.freegameui.net/v1/assets/model/" + args.model, timeout=30) as response:
    current = json.load(response)
glb = next(file for file in current["files"] if file["role"] == "glb" and file["downloadable"])
if (current["slug"] != args.model or current["license"] != item["license"]
        or glb["sha256"] != item["sha256"] or glb["size"] != item["bytes"]):
    raise SystemExit("Source or licence changed. Review the asset before updating the catalog.")
with urlopen(glb["download_url"], timeout=90) as response:
    data = response.read(item["bytes"] + 1)
if len(data) != item["bytes"] or hashlib.sha256(data).hexdigest() != item["sha256"]:
    raise SystemExit("Downloaded file does not match the catalog.")
args.out.mkdir(parents=True, exist_ok=True)
path = args.out / (args.model + ".glb")
with path.open("xb") as output:
    output.write(data)
print(path, len(data), item["sha256"])
