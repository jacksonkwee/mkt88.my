from __future__ import annotations

import argparse
import re
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont


def add_watermark(canvas: Image.Image) -> Image.Image:
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 22)
    text = "MKT88.MY"
    left, top, right, bottom = draw.textbbox((0, 0), text, font=font)
    text_width = right - left
    text_height = bottom - top
    padding_x = 10
    padding_y = 5
    margin = 12
    x1 = canvas.width - margin - text_width - padding_x * 2
    y1 = canvas.height - margin - text_height - padding_y * 2
    x2 = canvas.width - margin
    y2 = canvas.height - margin
    draw.rounded_rectangle(
        (x1, y1, x2, y2),
        radius=8,
        fill=(67, 28, 13, 188),
    )
    draw.text(
        (x1 + padding_x, y1 + padding_y - top),
        text,
        font=font,
        fill=(255, 244, 214, 242),
    )
    return Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")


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
    parser.add_argument(
        "--force",
        action="store_true",
        help="Reprocess files even when the destination is newer",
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
        destination_path = destination / f"{number}.webp"
        if (
            not args.force
            and destination_path.exists()
            and destination_path.stat().st_mtime >= path.stat().st_mtime
        ):
            continue
        with Image.open(path) as image:
            image = image.convert("RGB")
            image.thumbnail((512, 512), Image.Resampling.LANCZOS)
            canvas = Image.new("RGB", (512, 512), "#f7f2e7")
            canvas.paste(
                image,
                ((512 - image.width) // 2, (512 - image.height) // 2),
            )
            canvas = add_watermark(canvas)
            canvas.save(
                destination_path,
                "WEBP",
                quality=82,
                method=6,
            )
        prepared += 1

    print(f"prepared {prepared} WebP images in {destination}")


if __name__ == "__main__":
    main()
