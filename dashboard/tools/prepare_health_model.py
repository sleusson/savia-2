"""Prepare pinned CLIP image weights and genuine text embeddings for a local prototype."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

import numpy as np
import onnxruntime as ort
from huggingface_hub import hf_hub_download
from transformers import CLIPTokenizerFast

SOURCE = "Xenova/clip-vit-base-patch32"
REVISION = "6b7c523703ae26e39be4b03774966f8571c7f523"
VISION_SHA256 = "b95448754a6ae56964ec80c570c80bb9863787ee85f51b664abed8c0e5f22a7a"
TEXT_SHA256 = "18845f2ccc35223bb7fec403383a131154b11ac0918df25cf51986df5efd3a21"
DESCRIPTIONS = {
    "aspecto-saludable": [
        "a photograph of a healthy plant with healthy green leaves",
        "a photograph of a healthy potted plant with undamaged foliage",
        "a close-up photograph of a healthy green leaf",
        "a photograph of healthy foliage without visible damage",
    ],
    "posible-enfermedad": [
        "a photograph of plant leaves with signs of fungal disease",
        "a close-up photograph of a leaf with bacterial spots",
        "a photograph of a diseased plant with spotted leaves",
        "a photograph of leaves with mildew or leaf blight",
    ],
    "deterioro-visible": [
        "a photograph of a plant with dry brown dead leaves",
        "a photograph of a plant with yellowing and wilting foliage",
        "a close-up photograph of a torn or physically damaged leaf",
        "a photograph of leaves with dry burned edges and visible deterioration",
    ],
    "fuera-de-alcance": [
        "a photograph of a person",
        "a photograph of a computer screen",
        "a photograph of a car",
        "a photograph of an animal",
    ],
}


def download(filename: str, expected_hash: str) -> Path:
    file = Path(hf_hub_download(SOURCE, filename, revision=REVISION))
    digest = hashlib.sha256(file.read_bytes()).hexdigest()
    if digest != expected_hash:
        raise RuntimeError(f"Unexpected SHA-256 for {filename}: {digest}")
    return file


def prepare(output: Path) -> None:
    vision_file = download("onnx/vision_model_uint8.onnx", VISION_SHA256)
    text_file = download("onnx/text_model_int8.onnx", TEXT_SHA256)
    tokenizer = CLIPTokenizerFast.from_pretrained(SOURCE, revision=REVISION)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    text_model = ort.InferenceSession(str(text_file), options, providers=["CPUExecutionProvider"])
    print("Text inputs:", [(value.name, value.shape, value.type) for value in text_model.get_inputs()])
    print("Text outputs:", [(value.name, value.shape) for value in text_model.get_outputs()])
    prototypes = []
    for label, prompts in DESCRIPTIONS.items():
        tokens = tokenizer(prompts, padding=True, truncation=True, max_length=77, return_tensors="np")
        feed = {value.name: tokens[value.name].astype(np.int64) for value in text_model.get_inputs()}
        embeddings = text_model.run(["text_embeds"], feed)[0]
        if embeddings.shape != (len(prompts), 512) or not np.isfinite(embeddings).all():
            raise RuntimeError(f"Invalid pretrained text embeddings for {label}")
        norms = np.linalg.norm(embeddings, axis=1, keepdims=True)
        if (norms <= 0).any():
            raise RuntimeError(f"Zero text embedding for {label}")
        prototype = (embeddings / norms).mean(axis=0)
        norm = np.linalg.norm(prototype)
        if not np.isfinite(norm) or norm <= 0:
            raise RuntimeError(f"Invalid prototype for {label}")
        prototypes.append({"label": label, "prompts": prompts, "embedding": (prototype / norm).tolist()})

    vision_model = ort.InferenceSession(str(vision_file), options, providers=["CPUExecutionProvider"])
    print("Vision inputs:", [(value.name, value.shape, value.type) for value in vision_model.get_inputs()])
    print("Vision outputs:", [(value.name, value.shape) for value in vision_model.get_outputs()])
    embedding = vision_model.run(["image_embeds"], {"pixel_values": np.zeros((1, 3, 224, 224), dtype=np.float32)})[0]
    if embedding.shape != (1, 512) or not np.isfinite(embedding).all() or np.linalg.norm(embedding) <= 0:
        raise RuntimeError("The actual CLIP image encoder failed its runtime check")
    output.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(vision_file, output / "vision-uint8.onnx")
    metadata = {
        "source": SOURCE, "baseModel": "openai/clip-vit-base-patch32", "revision": REVISION,
        "license": "MIT", "prototypeVersion": 1, "method": "CLIP zero-shot",
        "visionSha256": VISION_SHA256, "textSha256": TEXT_SHA256,
        "mean": [0.48145466, 0.4578275, 0.40821073],
        "std": [0.26862954, 0.26130258, 0.27577711],
        "resize": "shortest edge 224, center crop 224; browser high-quality canvas approximation",
        "prototypes": prototypes,
        "validation": "Actual encoder execution and finite embeddings only; no plant-health accuracy evaluation.",
    }
    (output / "prototypes.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"Prepared {output}: {vision_file.stat().st_size} bytes and {len(prototypes)} genuine text prototypes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    prepare(parser.parse_args().output)
