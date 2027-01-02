import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { AiEnginePage } from "./AiEnginePage";
import type { RuntimeBackendInfo, RuntimeStatusSnapshot } from "@/lib/ipc/types";

const BACKENDS_FIXTURE: RuntimeBackendInfo[] = [
  {
    id: "llama_cpp",
    name: "llama.cpp (llama-server)",
    supportedFormats: ["gguf"],
    available: true,
    platformSupported: true,
    binaryPath: "C:\\runtimes\\llama_cpp\\llama-server.exe",
    version: "b4800",
    managedDir: "C:\\runtimes\\llama_cpp",
    installHint: "Install from AI Engine one-click installer.",
  },
  {
    id: "mlx_lm",
    name: "MLX LM (Apple Silicon)",
    supportedFormats: ["mlx", "safetensors"],
    available: false,
    platformSupported: false,
    binaryPath: null,
    version: null,
    managedDir: "C:\\runtimes\\mlx",
    installHint: "Requires Apple Silicon (macOS arm64).",
  },
  {
    id: "onnxruntime_genai",
    name: "ONNX Runtime GenAI",
    supportedFormats: ["onnx"],
    available: true,
    platformSupported: true,
    binaryPath: "C:\\runtimes\\onnx\\ort-genai-server.exe",
    version: "0.7.0",
    managedDir: "C:\\runtimes\\onnx",
    installHint: "Place ort-genai-server in managed onnx/ folder.",
  },
];

const RUNTIME_FIXTURE: RuntimeStatusSnapshot = {
  state: "running",
  activeModelId: "phi3-onnx",
  activeEngineId: "onnxruntime_genai",
  activeEngineName: "ONNX Runtime GenAI",
  port: 18080,
  backend: "cuda",
  binaryPath: "C:\\runtimes\\llama_cpp\\llama-server.exe",
  binaryVersion: "b4800",
  managedRuntimeDir: "C:\\runtimes\\llama_cpp",
  config: null,
  lastError: null,
  oomDetected: false,
  suggestedFallback: null,
};

describe("AiEnginePage", () => {
  it("renders all three inference backends with formats, versions, and active engine badge", () => {
    render(
      <AiEnginePage
        runtimeStatus={RUNTIME_FIXTURE}
        backends={BACKENDS_FIXTURE}
        hardwareSnapshot={null}
        offlineMode={false}
        chatModels={[]}
        embeddingModels={[]}
        startingModels={{}}
        onStartModel={vi.fn()}
        onStopModel={vi.fn()}
        isInstalling={false}
        onInstallRuntime={vi.fn().mockResolvedValue(undefined)}
        onRescanRuntime={vi.fn().mockResolvedValue(undefined)}
        onGoToHardware={vi.fn()}
      />,
    );

    expect(screen.getByText("llama.cpp (llama-server)")).toBeInTheDocument();
    expect(screen.getByText("MLX LM (Apple Silicon)")).toBeInTheDocument();
    expect(screen.getByText("ONNX Runtime GenAI")).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Unsupported OS")).toBeInTheDocument();
    expect(screen.getByText("gguf")).toBeInTheDocument();
    expect(screen.getByText("mlx")).toBeInTheDocument();
    expect(screen.getByText("onnx")).toBeInTheDocument();
    expect(screen.getByText("0.7.0")).toBeInTheDocument();
  });

  it("opens engine-specific manual installation guide modal from each card's info button", async () => {
    const user = userEvent.setup();
    render(
      <AiEnginePage
        runtimeStatus={RUNTIME_FIXTURE}
        backends={BACKENDS_FIXTURE}
        hardwareSnapshot={null}
        offlineMode={false}
        chatModels={[]}
        embeddingModels={[]}
        startingModels={{}}
        onStartModel={vi.fn()}
        onStopModel={vi.fn()}
        isInstalling={false}
        onInstallRuntime={vi.fn().mockResolvedValue(undefined)}
        onRescanRuntime={vi.fn().mockResolvedValue(undefined)}
        onGoToHardware={vi.fn()}
      />,
    );

    // Standalone Manual Installation Steps section is removed
    expect(
      screen.queryByText("Manual Installation Steps"),
    ).not.toBeInTheDocument();

    // Click ONNX Runtime GenAI info button
    await user.click(
      screen.getByRole("button", {
        name: /Manual installation guide for ONNX Runtime GenAI/i,
      }),
    );

    const dialog = screen.getByRole("dialog", { name: "ONNX Runtime GenAI" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText("pip install onnxruntime-genai")).toBeInTheDocument();
    expect(
      screen.getByText("github.com/microsoft/onnxruntime-genai"),
    ).toBeInTheDocument();
  });
});
