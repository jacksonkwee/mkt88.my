from __future__ import annotations

import argparse
import re
from pathlib import Path

from PIL import Image


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "source",
        nargs="?",
        default="output/imagegen/sample-30",
        help="Directory containing generated <number>-<slug>.png files",
    )
    parser.add_argument(
        "destination",
        nargs="?",
        default="public/sites/mkt88/app/dabogong-owned",
        help="Destination directory for optimized WebP files",
    )
    args = parser.parse_args()

    source = Path(args.source)
    destination = Path(args.destination)
    destination.mkdir(parents=True, exist_ok=True)

    prepared = 0
    for path in sorted(source.glob("*.png")):
        match = re.match(r"^(\d{3,4})(?:-|\.)", path.name)
        if not match:
            continue
        number = match.group(1)
        with Image.open(path) as image:
            image = image.convert("RGB")
            image.thumbnail((512, 512), Image.Resampling.LANCZOS)
            canvas = Image.new("RGB", (512, 512), "#f7f2e7")
            canvas.paste(
                image,
                ((512 - image.width) // 2, (512 - image.height) // 2),
            )
            canvas.save(
                destination / f"{number}.webp",
                "WEBP",
                quality=82,
                method=6,
            )
        prepared += 1

    print(f"prepared {prepared} WebP images in {destination}")


if __name__ == "__main__":
    main()
