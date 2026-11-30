"""Export the aggregated data the API needs to deploy/data (docs/12-ui.md 12.9).

    uv run python -m antroute.api.bundle            # after the data pipeline (WP1-WP2)

The bundle has no raw check-ins: hourly profiles per category, the venue table (Venue ID,
category, coordinates, n_i, w_i) and the Manhattan polygon. Commit deploy/data/ to the repository.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
from datetime import date
from pathlib import Path

from antroute.config import ROOT, load_config, resolve


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def code_version() -> str:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT,
                              capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def export(out: Path) -> dict:
    cfg = load_config()
    processed = resolve(cfg["paths"]["processed"])
    sources = {
        "profiles.npz": processed / "profiles.npz",
        "venues.parquet": processed / "venues.parquet",
        "manhattan.geojson": resolve(cfg["paths"]["manhattan_polygon"]),
    }
    missing = [str(p) for p in sources.values() if not p.exists()]
    if missing:
        raise SystemExit(f"missing files (run the data pipeline first): {missing}")
    out.mkdir(parents=True, exist_ok=True)
    files = {}
    for name, src in sources.items():
        dst = out / name
        shutil.copyfile(src, dst)
        files[name] = {"sha256": sha256(dst), "bytes": dst.stat().st_size}
    info = {
        "created": date.today().isoformat(),
        "code_version": code_version(),
        "source": "Foursquare NYC check-ins (Yang et al., 2015), aggregated; NYC Open Data",
        "files": files,
    }
    (out / "bundle.json").write_text(json.dumps(info, indent=1), encoding="utf-8")
    return info


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=None, help="output directory (default: paths.bundle)")
    a = ap.parse_args()
    out = resolve(a.out or load_config()["paths"].get("bundle", "deploy/data"))
    info = export(out)
    for name, f in info["files"].items():
        print(f"{name:20s} {f['bytes']:>10,d} B  {f['sha256'][:12]}")
    print(f"bundle written to {out}")


if __name__ == "__main__":
    main()
