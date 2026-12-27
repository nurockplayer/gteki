"""Check both Rally deliverables against the same-tier kit kiosk's download and texture costs."""
from pathlib import Path
import sys

BLENDER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BLENDER))
import texture_budget as budget
from validate_glb import Validator

ASSETS = BLENDER.parents[1] / "assets"
KIOSK = "gteki_ticket_kiosk_funnel"


def check(profile, resolution, library):
    root = ASSETS / "library" / "rally" / profile
    glbs, entries, meta = budget.scan_library(root)
    if set(glbs) != {KIOSK} or meta.get("profile", "full") != profile or meta["texture_resolution"] != resolution:
        raise ValueError(f"{profile}: expected only {KIOSK} at {resolution}px")
    result = Validator(KIOSK, (root / "glb" / f"{KIOSK}.glb").read_bytes(), require_occlusion=True).check()
    if result["status"] != "PASS":
        raise ValueError(result["messages"])

    # The station catalog cannot use kit_v0_1's whole-library thresholds.
    # Compare a single shared load to a single original, even with four placements.
    original = budget.scan_glb(library / "glb" / "gteki_ticket_kiosk.glb")
    costs = budget.summarize({"original": original})
    limits = {key: costs[metric] / budget.MIB for key, metric in (
        ("library_mib", "bytes"), ("unique_image_mib", "unique_image_bytes"), ("gpu_unique_mib", "gpu_unique")
    )}
    problems = budget.check(glbs, entries, {"limits": limits})
    if problems:
        raise ValueError(problems)
    actual = budget.summarize(glbs)
    print(f"{profile} PASS: {actual['bytes']}/{costs['bytes']} bytes, "
          f"{actual['gpu_unique'] / budget.MIB:.3f}/{limits['gpu_unique_mib']:.3f} MiB texture estimate")


if __name__ == "__main__":
    check("full", 512, ASSETS / "library")
    check("mobile", 256, ASSETS / "library" / "mobile")
