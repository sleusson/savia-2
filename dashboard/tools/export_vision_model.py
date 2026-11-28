"""Export the licensed, revision-pinned plant classifier for local browser inference."""

import argparse
import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModelForImageClassification, SwinForImageClassification

MODEL_ID = "gianlab/swin-tiny-patch4-window7-224-finetuned-plantdisease"
REVISION = "40c6d98b4c29bb08f61776895ee0488d039988b0"


class Classifier(torch.nn.Module):
    def __init__(self, model: SwinForImageClassification) -> None:
        super().__init__()
        self.model = model

    def forward(self, pixels: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        outputs = self.model.swin(pixel_values=pixels)
        logits = self.model.classifier(outputs.pooler_output)
        # After the final layernorm, average pooling makes d(logit)/d(feature) W/49.
        spatial_scores = self.model.classifier(outputs.last_hidden_state) - self.model.classifier.bias
        gradcam = torch.relu(spatial_scores.transpose(1, 2).reshape(1, 15, 7, 7) / 49)
        return logits, gradcam


def export(output: Path, scratch: Path) -> None:
    output.mkdir(parents=True, exist_ok=True)
    scratch.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(2)
    model = AutoModelForImageClassification.from_pretrained(
        MODEL_ID, revision=REVISION, trust_remote_code=False
    ).eval()
    if not isinstance(model, SwinForImageClassification):
        raise RuntimeError("Expected the pinned Swin classifier for analytical Grad-CAM.")
    pixels = torch.zeros(1, 3, 224, 224)
    full_model = scratch / "plant-fp32.onnx"
    with torch.no_grad():
        reference, reference_cam = (value.numpy() for value in Classifier(model)(pixels))
        torch.onnx.export(
            Classifier(model), (pixels,), str(full_model), opset_version=17,
            input_names=["pixel_values"], output_names=["logits", "gradcam"], dynamo=False,
        )
    quantized = output / "plant-gradcam-int8.onnx"
    quantize_dynamic(
        str(full_model), str(quantized), weight_type=QuantType.QUInt8,
        op_types_to_quantize=["MatMul", "Gemm"],
    )
    onnx.checker.check_model(str(quantized))
    session = ort.InferenceSession(str(quantized), providers=["CPUExecutionProvider"])
    prediction, heatmaps = session.run(["logits", "gradcam"], {"pixel_values": pixels.numpy()})
    if prediction.shape != (1, 15) or not np.isfinite(prediction).all():
        raise RuntimeError("Exported classifier produced invalid logits.")
    if heatmaps.shape != (1, 15, 7, 7) or not np.isfinite(heatmaps).all() or (heatmaps < 0).any():
        raise RuntimeError("Exported classifier produced invalid Grad-CAM maps.")
    metadata = {
        "file": quantized.name,
        "source": MODEL_ID,
        "revision": REVISION,
        "license": "Apache-2.0",
        "input": {"name": "pixel_values", "shape": [1, 3, 224, 224]},
        "labels": [model.config.id2label[index] for index in range(15)],
        "mean": [0.485, 0.456, 0.406],
        "std": [0.229, 0.224, 0.225],
        "resize": "224x224 bicubic; browser canvas high-quality approximation",
        "quantization": "dynamic uint8 MatMul/Gemm",
        "gradcam": {
            "targetLayer": "swin.layernorm",
            "shape": [1, 15, 7, 7],
            "method": "ReLU(sum(feature * d(class_logit)/d(feature))); gradient W/49",
            "note": "Analytic Grad-CAM at normalized final spatial features, numerically approximated by quantized ONNX.",
        },
        "exportCheck": {
            "zeroInputMaxLogitDifference": float(np.abs(reference - prediction).max()),
            "zeroInputTopClassMatches": bool(reference.argmax() == prediction.argmax()),
            "zeroInputMaxGradcamDifference": float(np.abs(reference_cam - heatmaps).max()),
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
