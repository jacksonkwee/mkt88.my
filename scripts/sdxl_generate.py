from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import torch
from diffusers import EulerDiscreteScheduler, StableDiffusionXLPipeline


BASE_MODEL = "stabilityai/stable-diffusion-xl-base-1.0"
LIGHTNING_REPO = "ByteDance/SDXL-Lightning"
LIGHTNING_WEIGHT = "sdxl_lightning_4step_lora.safetensors"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", help="JSONL prompts containing prompt and out")
    parser.add_argument("output", help="Output directory")
    parser.add_argument("--width", type=int, default=768)
    parser.add_argument("--height", type=int, default=768)
    parser.add_argument("--guidance", type=float, default=0)
    args = parser.parse_args()

    jobs = [
        json.loads(line)
        for line in Path(args.input).read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]
    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    pipe = StableDiffusionXLPipeline.from_pretrained(
        BASE_MODEL,
        torch_dtype=torch.float16,
        variant="fp16",
        use_safetensors=True,
    )
    pipe.load_lora_weights(
        LIGHTNING_REPO,
        weight_name=LIGHTNING_WEIGHT,
        adapter_name="lightning",
    )
    pipe.set_adapters(["lightning"], adapter_weights=[1.0])
    pipe.scheduler = EulerDiscreteScheduler.from_config(
        pipe.scheduler.config,
        timestep_spacing="trailing",
    )
    pipe.enable_model_cpu_offload()
    pipe.enable_attention_slicing()
    pipe.vae.enable_tiling()

    for index, job in enumerate(jobs, 1):
        seed = int(hashlib.sha256(job["out"].encode()).hexdigest()[:8], 16)
        generator = torch.Generator(device="cpu").manual_seed(seed)
        image = pipe(
            prompt=job["prompt"],
            negative_prompt=job.get(
                "negative_prompt",
                "monochrome, grayscale, sketch, line art, frame, border, "
                "lettering, text, watermark, logo, paper texture, messy scribbles",
            ),
            num_inference_steps=4,
            guidance_scale=args.guidance,
            width=args.width,
            height=args.height,
            generator=generator,
        ).images[0]
        image.save(output_dir / job["out"])
        print(f"[{index}/{len(jobs)}] wrote {job['out']}", flush=True)


if __name__ == "__main__":
    main()
