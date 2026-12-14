from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("jobs", help="JSONL file containing jobs with an out filename")
    parser.add_argument("output", help="Output directory")
    args = parser.parse_args()

    output = Path(args.output)
    output.mkdir(parents=True, exist_ok=True)
    source = Image.open("public/sites/mkt88/app/app-home/dabogong.png").convert("RGBA")
    source.thumbnail((460, 460), Image.Resampling.LANCZOS)

    created = 0
    for line in Path(args.jobs).read_text(encoding="utf-8").splitlines():
        job = json.loads(line)
        canvas = Image.new("RGB", (1024, 1024), "#f7f2e7")
        draw = ImageDraw.Draw(canvas)
        draw.rounded_rectangle(
            (86, 86, 938, 938),
            radius=64,
            fill="#fff8df",
            outline="#e6c979",
            width=8,
        )
        draw.ellipse((300, 300, 724, 724), fill="#ffe5a3")
        canvas.paste(
            source,
            ((1024 - source.width) // 2, (1024 - source.height) // 2),
            source,
        )
        canvas.save(output / job["out"])
        created += 1

    print(f"created {created} safe fallback images")


if __name__ == "__main__":
    main()
