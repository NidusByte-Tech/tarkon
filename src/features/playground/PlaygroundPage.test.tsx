import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlaygroundPage } from "@/features/playground/PlaygroundPage";
import i18n from "@/lib/i18n";
import type {
  InstalledModelManifest,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

const MODEL_FIXTURE: InstalledModelManifest = {
  schemaVersion: 1,
  id: "hf-qwen-1",
  repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
  commitSha: "abcdef123456",
  groupId: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
  quantization: "Q4_K_M",
  provenance: "huggingface",
  installDir: "C:\\models\\qwen",
  files: [],
  totalSizeBytes: 4_500_000_000,
  installedAt: "2026-12-12T22:00:00Z",
  status: "installed",
};

const RUNNING_STATUS: RuntimeStatusSnapshot = {
  state: "running",
  activeModelId: "hf-qwen-1",
  port: 18473,
  backend: "cuda",
  binaryPath: "C:\\runtimes\\llama-server.exe",
  config: {
    profile: "balanced",
    contextSize: 4096,
    threads: 8,
    gpuLayers: 99,
    batchSize: 512,
  },
  lastError: null,
  oomDetected: false,
  suggestedFallback: null,
};

const OOM_STATUS: RuntimeStatusSnapshot = {
  ...RUNNING_STATUS,
  state: "error",
  activeModelId: null,
  port: null,
  config: null,
  lastError: "cudaMalloc failed: out of memory",
  oomDetected: true,
  suggestedFallback: "Try CPU fallback (gpuLayers=0).",
};

describe("PlaygroundPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("sends prompt when running and triggers stop", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue(undefined);
    const onStop = vi.fn().mockResolvedValue(undefined);

    render(
      <PlaygroundPage
        models={[MODEL_FIXTURE]}
        runtimeStatus={RUNNING_STATUS}
        messages={[]}
        isStarting={false}
        isGenerating={false}
        onStartModel={vi.fn().mockResolvedValue(undefined)}
        onStopModel={onStop}
        onSendMessage={onSend}
        onCancelGeneration={vi.fn().mockResolvedValue(undefined)}
        onClearChat={vi.fn()}
        onGoToModels={vi.fn()}
      />,
    );

    const textarea = screen.getByPlaceholderText(/Type your prompt/i);
    await user.type(textarea, "Hello local AI");
    await user.click(screen.getByRole("button", { name: "Send" }));

    expect(onSend).toHaveBeenCalledWith("Hello local AI", {
      temperature: 0.7,
      topP: 0.9,
      maxTokens: 1024,
    });

    await user.click(screen.getByRole("button", { name: "Stop Model" }));
    expect(onStop).toHaveBeenCalled();
  });

  it("can cancel a model that is still loading", async () => {
    const user = userEvent.setup();
    const onStop = vi.fn().mockResolvedValue(undefined);

    render(
      <PlaygroundPage
        models={[MODEL_FIXTURE]}
        runtimeStatus={{ ...RUNNING_STATUS, state: "stopped" }}
        messages={[]}
        isStarting
        isGenerating={false}
        onStartModel={vi.fn().mockResolvedValue(undefined)}
        onStopModel={onStop}
        onSendMessage={vi.fn().mockResolvedValue(undefined)}
        onCancelGeneration={vi.fn().mockResolvedValue(undefined)}
        onClearChat={vi.fn()}
        onGoToModels={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Start Model" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Cancel Loading" }));
    expect(onStop).toHaveBeenCalledOnce();
  });

  it("offers one-click CPU fallback when OOM is detected", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);

    render(
      <PlaygroundPage
        models={[MODEL_FIXTURE]}
        runtimeStatus={OOM_STATUS}
        messages={[]}
        isStarting={false}
        isGenerating={false}
        onStartModel={onStart}
        onStopModel={vi.fn().mockResolvedValue(undefined)}
        onSendMessage={vi.fn().mockResolvedValue(undefined)}
        onCancelGeneration={vi.fn().mockResolvedValue(undefined)}
        onClearChat={vi.fn()}
        onGoToModels={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Out of Memory (OOM) Detected"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Retry with CPU Fallback (Eco)" }),
    );
    expect(onStart).toHaveBeenCalledWith("hf-qwen-1", "eco", true);
  });
});
