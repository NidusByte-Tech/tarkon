import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BenchmarkPage } from "@/features/benchmark/BenchmarkPage";
import i18n from "@/lib/i18n";
import type { BenchmarkResult, RuntimeStatusSnapshot } from "@/lib/ipc/types";

const RUNNING_RUNTIME: RuntimeStatusSnapshot = {
  state: "running",
  activeModelId: "hf-qwen-7b",
  port: 18473,
  backend: "cuda",
  binaryPath: "llama-server",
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

const RESULT_FIXTURE: BenchmarkResult = {
  id: "bench-1",
  timestamp: "2026-12-13T12:00:00Z",
  modelId: "hf-qwen-7b",
  backend: "cuda",
  contextSize: 4096,
  gpuLayers: 99,
  hardwareSnapshotId: "hw-1",
  warmupRuns: 1,
  measuredRuns: 3,
  maxTokens: 64,
  medianTtftMs: 142,
  medianTokensPerSec: 48.5,
  tokenCountEstimated: true,
  samples: [],
};

describe("BenchmarkPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("runs benchmark when a model is active and displays median metrics", async () => {
    const user = userEvent.setup();
    const onRun = vi.fn().mockResolvedValue(undefined);

    render(
      <BenchmarkPage
        runtimeStatus={RUNNING_RUNTIME}
        results={[RESULT_FIXTURE]}
        isRunning={false}
        onRunBenchmark={onRun}
        onGoToPlayground={vi.fn()}
      />,
    );

    expect(screen.getByText("142 ms")).toBeInTheDocument();
    expect(screen.getAllByText("48.5 tok/s").length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: "Run Benchmark" }));
    expect(onRun).toHaveBeenCalled();
  });
});
