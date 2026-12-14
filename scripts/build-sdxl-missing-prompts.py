from __future__ import annotations

import json
import re
from pathlib import Path


PLAN = Path("tmp/imagegen/dabogong-all-pending.json")
OUTPUT_DIR = Path("output/imagegen/dabogong-owned")
PROMPTS = Path("tmp/imagegen/sdxl-missing-prompts.jsonl")

SENSITIVE = re.compile(
    r"\b(sex|sexual|mating|prostitut|suicid|murder|kill|stab|gun|rifle|blood|"
    r"corpse|dead body|naked|nude|urine|pee|feces|shit|drug|overdose)\b",
    re.IGNORECASE,
)


def subject_from(prompt: str) -> str:
    match = re.search(r'depicting "([^"]+)"', prompt)
    return match.group(1).strip() if match else "a simple number-dictionary concept"


def main() -> None:
    jobs = json.loads(PLAN.read_text(encoding="utf-8"))["jobs"]
    missing = [job for job in jobs if not (OUTPUT_DIR / job["out"]).exists()]
    output = []

    for job in missing:
        meaning = subject_from(job["prompt"])
        if SENSITIVE.search(meaning):
            prompt = (
                "full color children's storybook cartoon using tasteful neutral objects "
                "and a calm setting as a symbolic representation, plain cream background, "
                "bold outlines, flat shading, centered, no people, no text"
            )
        else:
            prompt = (
                f"full color children's storybook cartoon of {meaning}, "
                "plain cream background, bold outlines, flat shading, centered single subject, "
                "no text, no watermark"
            )
        output.append(
            {
                "prompt": prompt,
                "negative_prompt": (
                    "monochrome, grayscale, sketch, line art, frame, border, lettering, "
                    "text, watermark, logo, paper texture, messy scribbles, photo, 3d render"
                ),
                "out": job["out"],
            }
        )

    PROMPTS.write_text(
        "".join(json.dumps(job, ensure_ascii=False) + "\n" for job in output),
        encoding="utf-8",
    )
    print(f"prepared {len(output)} local SDXL prompts")


if __name__ == "__main__":
    main()
