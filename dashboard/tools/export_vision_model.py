"""Export the licensed, revision-pinned plant classifier for local browser inference."""

import argparse
import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModelForImageClassification

MODEL_ID = "gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease"
REVISION = "40c6d98b4c29bb08f61776895ee0488d039988b0"


class Classifier(torch.nn.Module):
    def __init__(self, model: torch.nn.Module) -> None:
        super().__init__()
        self.model = model

    def forward(self, pixels: torch.Tensor) -> torch.Tensor:
        return self.model(pixel_values=pixels).logits


def export(output: Path, scratch: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    scratch.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(2)
    model = AutoModelForImageClassification.from_pretrained(
        MODEL_ID, revision=REVISION, trust_remote_code=False
    ).eval()
    pixels = torch.zeros(1, 3, 224, 224)
    full_model = scratch / "plant-fp32.onnx"
    with torch.no_grad():
        reference = Classifier(model)(pixels).numpy()
        torch.onnx.export(
            Classifier(model), (pixels,), str(full_model), opset_version=17,
            input_names=["pixel_values"], output_names=["logits"], dynamo=False,
        )
    quantized = output / "plant-int8.onnx"
    quantize_dynamic(
        str(full_model), str(quantized), weight_type=QuantType.QUInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
    )
    onnx.checker.check_model(str(quantized))
    session = ort.InferenceSession(str(quantized), providers=["CPUExecutionProvider"])
    prediction = session.run(["logits"], {"pixel_values": pixels.numpy()})[0]
    if prediction.shape != (1, 15) or not np.isfinite(prediction).all():
        raise RuntimeError("Exported classifier produced invalid logits.")
    metadata = {
        "source": MODEL_ID,
        "revision": REVISION,
        "license": "Apache-2.0",
        "input": {"name": "pixel_values", "shape": [1, 3, 224, 224]},
        "labels": [model.config.id2label[index] for index in range(15)],
        "mean": [0.485, 0.456, 0.406],
        "std": [0.229, 0.224, 0.225],
        "resize": "224x224 bicubic; browser canvas high-quality approximation",
        "quantization": "dynamic uint8 MatMul/Gemm",
        "exportCheck": {
            "zeroInputMaxLogitDifference": float(np.abs(reference - prediction).max()),
            "zeroInputTopClassMatches": bool(reference.argmax() == prediction.argmax()),
            "note": "Export smoke check, not plant accuracy evaluation.",
        },
    }
    (output / "model.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
    print(f"Exported {quantized} ({quantized.stat().st_size / 1024**2:.1f} MiB).")
    print(json.dumps(metadata["exportCheck"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--scratch", type=Path, required=True)
    args = parser.parse_args()
    export(args.output, args.scratch)
