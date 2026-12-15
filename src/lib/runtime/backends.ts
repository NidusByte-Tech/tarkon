import type { ArtifactFormat, RuntimeBackendInfo } from "@/lib/ipc/types";

export function findBackendForFormat(
  format: ArtifactFormat | undefined,
  backends: RuntimeBackendInfo[],
): RuntimeBackendInfo | null {
  const effectiveFormat: ArtifactFormat = format ?? "gguf";
  return (
    backends.find((b) => b.supportedFormats.includes(effectiveFormat)) ?? null
  );
}

export function shortEngineLabel(
  format: ArtifactFormat | undefined,
  backend?: RuntimeBackendInfo | null,
): string {
  if (backend) {
    if (backend.id === "llama_cpp") return "llama.cpp";
    if (backend.id === "mlx_lm") return "MLX LM";
    if (backend.id === "onnxruntime_genai") return "ONNX GenAI";
    return backend.name;
  }
  switch (format ?? "gguf") {
    case "mlx":
    case "safetensors":
      return "MLX LM";
    case "onnx":
      return "ONNX GenAI";
    default:
      return "llama.cpp";
  }
}
