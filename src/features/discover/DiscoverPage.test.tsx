import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoverPage } from "@/features/discover/DiscoverPage";
import i18n from "@/lib/i18n";
import type {
  AppError,
  CatalogModelDetails,
  CatalogSearchResponse,
  CompatibilityReport,
  InstallationPlan,
} from "@/lib/ipc/types";

const SEARCH_FIXTURE: CatalogSearchResponse = {
  items: [
    {
      repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
      author: "bartowski",
      modelName: "Qwen2.5-7B-Instruct-GGUF",
      pipelineTag: "text-generation",
      license: "apache-2.0",
      downloads: 125000,
      likes: 430,
      gated: false,
      private: false,
      lastModified: "2026-12-01T10:00:00Z",
      tags: ["gguf", "license:apache-2.0"],
      hasGguf: true,
    },
  ],
  nextCursor: "https://huggingface.co/api/models?cursor=next",
  cachedAt: "2026-12-12T21:40:00Z",
  fromCache: true,
};

const DETAILS_FIXTURE: CatalogModelDetails = {
  summary: SEARCH_FIXTURE.items[0]!,
  commitSha: "abcdef1234567890",
  files: [
    {
      path: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
      sizeBytes: 4_680_000_000,
      sha256: "sha256-example",
      format: "gguf",
      quantization: "Q4_K_M",
      shardIndex: null,
      shardTotal: null,
      installableInMvp: true,
    },
  ],
  sanitizedCardExcerpt: "Clean sanitized model card excerpt.",
  hubUrl: "https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF",
  cachedAt: "2026-12-12T21:40:00Z",
  fromCache: false,
};

const COMPAT_FIXTURE: CompatibilityReport = {
  repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
  snapshotId: "hw-1",
  profile: "balanced",
  task: "general-chat",
  bestGroupId: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
  artifacts: [
    {
      group: {
        groupId: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
        displayName: "Q4_K_M",
        format: "gguf",
        quantization: "Q4_K_M",
        files: DETAILS_FIXTURE.files,
        totalBytes: 4_680_000_000,
        expectedShards: null,
        isComplete: true,
        installableInMvp: true,
      },
      status: "optimal",
      executionMode: "gpuOffload",
      recommendedBackend: "cuda",
      recommendedProfile: "balanced",
      recommendedContext: 4096,
      score: {
        resourceFit: 35,
        taskFit: 22,
        estimatedQuality: 16,
        performance: 15,
        metadataConfidence: 5,
        total: 93,
      },
      memoryEstimate: {
        weightBytes: 4_680_000_000,
        kvCacheBytes: 536_870_912,
        computeBufferBytes: 335_544_320,
        runtimeOverheadBytes: 402_653_184,
        estimatedWorkingSetBytes: 5_955_068_416,
        availableRamBudgetBytes: 24_000_000_000,
        availableVramBudgetBytes: 12_000_000_000,
        unifiedMemory: false,
        contextTokens: 4096,
      },
      requiredDiskBytes: 5_216_870_912,
      diskSufficient: true,
      reasons: ["Fits fully in dedicated GPU VRAM with comfortable headroom."],
      limitations: [],
      confidence: "high",
    },
  ],
};

const PLAN_FIXTURE: InstallationPlan = {
  planId: "plan-1",
  repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
  commitSha: "abcdef1234567890",
  groupId: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
  files: DETAILS_FIXTURE.files,
  downloadBytes: 4_680_000_000,
  requiredDiskBytes: 5_216_870_912,
  availableDiskBytes: 200_000_000_000,
  targetPath: "C:\\models",
  runtimeName: "llama.cpp (llama-server)",
  recommendedBackend: "cuda",
  recommendedProfile: "balanced",
  recommendedContext: 4096,
  compatibilityStatus: "optimal",
  canProceed: true,
  blockingReasons: [],
};

describe("DiscoverPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("searches models, evaluates compatibility, and opens installation plan", async () => {
    const user = userEvent.setup();
    const searchFn = vi.fn().mockResolvedValue(SEARCH_FIXTURE);
    const detailsFn = vi.fn().mockResolvedValue(DETAILS_FIXTURE);
    const evaluateFn = vi.fn().mockResolvedValue(COMPAT_FIXTURE);
    const planFn = vi.fn().mockResolvedValue(PLAN_FIXTURE);

    render(
      <DiscoverPage
        offlineMode={false}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
        detailsFn={detailsFn}
        evaluateFn={evaluateFn}
        planFn={planFn}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Load Popular GGUF Models" }),
    );

    expect(
      await screen.findByText("Qwen2.5-7B-Instruct-GGUF"),
    ).toBeInTheDocument();
    expect(screen.getByText(/From cache/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Inspect" }));
    expect(await screen.findByText("93/100")).toBeInTheDocument();
    expect(screen.getByText("Optimal")).toBeInTheDocument();
    expect(
      screen.getByText("Clean sanitized model card excerpt."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "View Install Plan" }));
    expect(
      await screen.findByText("llama.cpp (llama-server)"),
    ).toBeInTheDocument();
  });

  it("shows actionable error banner for gated 403 error and offline mode", async () => {
    const user = userEvent.setup();
    const gatedError: AppError = {
      code: "GATED_ACCESS_REQUIRED",
      message: "Access denied. Accept license terms on Hugging Face first.",
      retryable: false,
    };
    const searchFn = vi.fn().mockRejectedValue(gatedError);

    render(
      <DiscoverPage
        offlineMode={true}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
      />,
    );

    expect(screen.getByText(/Offline Mode is enabled/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Load Popular GGUF Models" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "GATED_ACCESS_REQUIRED",
    );
  });
});
