# SPDX-License-Identifier: Apache-2.0
# SPDX-FileCopyrightText: GTEki contributors
"""Fetch only the pinned originals referenced by the commuter recipes."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

STUDIO = "memoriesrohit/avatar-studio/2fd9ec82fbe1613d40ae38aadcca3f410725f740/models"
ROCKETBOX = "microsoft/Microsoft-Rocketbox/0943055db6ec570bcef9f2c8b41c9e5467c808f9/Assets/Avatars"


def fetch(root, upstream, name, digest):
    path = root / name
    if path.exists():
        data = path.read_bytes()
    else:
        with urlopen("https://raw.githubusercontent.com/" + upstream + "/" + quote(name), timeout=90) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"SHA-256 mismatch for {path}")
    if not path.exists():
        path.parent.mkdir(exist_ok=True, parents=True)
        with path.open("xb") as output:
            output.write(data)
    return len(data)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("studio", type=Path)
    parser.add_argument("avatars", type=Path)
    args = parser.parse_args()
    sizes = []
    for recipe in json.loads(Path(__file__).with_name("recipes.json").read_text()):
        sizes.append(fetch(args.studio, STUDIO, recipe["file"], recipe["sha256"]))
        for part in ("head", "garment"):
            for name, digest in recipe.get(part, {}).items():
                sizes.append(fetch(args.avatars, ROCKETBOX, name, digest))
    print(f"Verified {len(sizes)} inputs ({sum(sizes):,} bytes)")
