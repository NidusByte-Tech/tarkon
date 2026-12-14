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
  HardwareSnapshot,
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

  it("ignores secondary iGPU without live VRAM when primary discrete GPU is measured live", async () => {
    const user = userEvent.setup();
    const baseSnapshot: HardwareSnapshot = {
      id: "hw-hybrid",
      capturedAt: "2026-12-14T18:00:00Z",
      os: { name: "Windows", version: "11", arch: "x86_64" },
      cpu: {
        name: "Intel Core i7",
        physicalCores: 8,
        logicalCores: 16,
        instructionSets: ["AVX2"],
      },
      memory: {
        totalBytes: 32 * 1024 ** 3,
        availableBytes: 20 * 1024 ** 3,
        isUnifiedMemory: false,
        source: "sysinfo",
      },
      gpus: [
        {
          name: "NVIDIA GeForce RTX 5060",
          vendor: "nvidia",
          driverVersion: "595.79",
          backend: "cuda",
          totalVramBytes: 8 * 1024 ** 3,
          availableVramBytes: 6 * 1024 ** 3,
          unifiedMemory: false,
          source: "nvidia-smi",
          confidence: "high",
        },
        {
          name: "Intel(R) UHD Graphics",
          vendor: "intel",
          driverVersion: "31.0.101.5186",
          backend: "vulkan",
          totalVramBytes: 1 * 1024 ** 3,
          availableVramBytes: null,
          unifiedMemory: false,
          source: "win32-cim",
          confidence: "medium",
        },
      ],
      targetDisk: {
        targetPath: "C:\\models",
        mountPoint: "C:\\",
        totalBytes: 1000 * 1024 ** 3,
        availableBytes: 500 * 1024 ** 3,
        source: "sysinfo",
      },
      capabilities: {
        recommendedBackend: "cuda",
        detectedBackends: ["cuda", "vulkan", "cpu"],
        cpuFallbackAvailable: true,
        notes: [],
      },
      confidence: "high",
    };

    const searchFn = vi.fn().mockResolvedValue(SEARCH_FIXTURE);
    const { rerender } = render(
      <DiscoverPage
        offlineMode={false}
        hardwareSnapshot={baseSnapshot}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Load Popular GGUF Models" }),
    );
    expect(
      await screen.findByText("Qwen2.5-7B-Instruct-GGUF"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    const noLivePrimary: HardwareSnapshot = {
      ...baseSnapshot,
      gpus: [
        {
          ...baseSnapshot.gpus[0]!,
          availableVramBytes: null,
        },
      ],
    };
    rerender(
      <DiscoverPage
        offlineMode={false}
        hardwareSnapshot={noLivePrimary}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(
      /Live available memory \(RAM\/VRAM\) could not be measured/i,
    );
  });

  it("navigates Next and Previous pages without resetting back to Page 1 during active query", async () => {
    const user = userEvent.setup();
    const page1: CatalogSearchResponse = {
      items: [
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/qwen-page-1",
          modelName: "qwen-page-1",
        },
      ],
      nextCursor: "https://huggingface.co/api/models?cursor=page2",
      cachedAt: "2026-12-14T18:00:00Z",
      fromCache: false,
    };
    const page2: CatalogSearchResponse = {
      items: [
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/qwen-page-2",
          modelName: "qwen-page-2",
        },
      ],
      nextCursor: "https://huggingface.co/api/models?cursor=page3",
      cachedAt: "2026-12-14T18:00:01Z",
      fromCache: false,
    };
    const page3: CatalogSearchResponse = {
      items: [
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/qwen-page-3",
          modelName: "qwen-page-3",
        },
      ],
      nextCursor: null,
      cachedAt: "2026-12-14T18:00:02Z",
      fromCache: false,
    };

    const searchFn = vi.fn().mockImplementation(async (req) => {
      if (req.cursor === "https://huggingface.co/api/models?cursor=page2") {
        return page2;
      }
      if (req.cursor === "https://huggingface.co/api/models?cursor=page3") {
        return page3;
      }
      return page1;
    });

    render(
      <DiscoverPage
        offlineMode={false}
        initialQuery="Qwen"
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
      />,
    );

    // Wait for debounced search on initialQuery="Qwen"
    expect(await screen.findByText("qwen-page-1")).toBeInTheDocument();
    expect(screen.getByText("Page 1")).toBeInTheDocument();
    const prevBtn = screen.getByRole("button", { name: "Previous Page" });
    const nextBtn = screen.getByRole("button", { name: "Next Page" });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    // Go to Page 2
    await user.click(nextBtn);
    expect(await screen.findByText("qwen-page-2")).toBeInTheDocument();
    expect(screen.getByText("Page 2")).toBeInTheDocument();

    // Wait longer than the 350ms debounce to ensure pagination does not reset back to Page 1
    await new Promise((r) => setTimeout(r, 450));
    expect(screen.getByText("qwen-page-2")).toBeInTheDocument();
    expect(screen.getByText("Page 2")).toBeInTheDocument();

    // Go to Page 3 (last page)
    await user.click(screen.getByRole("button", { name: "Next Page" }));
    expect(await screen.findByText("qwen-page-3")).toBeInTheDocument();
    expect(screen.getByText("Page 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next Page" })).toBeDisabled();

    // Go back to Page 2
    await user.click(screen.getByRole("button", { name: "Previous Page" }));
    expect(await screen.findByText("qwen-page-2")).toBeInTheDocument();
    expect(screen.getByText("Page 2")).toBeInTheDocument();

    // Go back to Page 1
    await user.click(screen.getByRole("button", { name: "Previous Page" }));
    expect(await screen.findByText("qwen-page-1")).toBeInTheDocument();
    expect(screen.getByText("Page 1")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Previous Page" }),
    ).toBeDisabled();
  });

  it("displays compact 'X.X GB / Y.Y GB' RAM badge across all category filters", async () => {
    const user = userEvent.setup();
    const mixedResults: CatalogSearchResponse = {
      items: [
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/Small-1B-GGUF",
          modelName: "Small-1B-GGUF",
          gated: false,
        },
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/Medium-7B-GGUF",
          modelName: "Medium-7B-GGUF",
          gated: true,
        },
        {
          ...SEARCH_FIXTURE.items[0]!,
          repoId: "org/Huge-70B-GGUF",
          modelName: "Huge-70B-GGUF",
          gated: false,
        },
      ],
      nextCursor: null,
      cachedAt: "2026-12-14T18:25:00Z",
      fromCache: false,
    };

    const hwSnapshot: HardwareSnapshot = {
      id: "hw-16g",
      capturedAt: "2026-12-14T18:25:00Z",
      os: { name: "Windows", version: "11", arch: "x86_64" },
      cpu: {
        name: "Intel Core i7",
        physicalCores: 8,
        logicalCores: 16,
        instructionSets: ["AVX2"],
      },
      memory: {
        totalBytes: 14 * 1024 ** 3,
        availableBytes: 10 * 1024 ** 3,
        isUnifiedMemory: false,
        source: "sysinfo",
      },
      gpus: [],
      targetDisk: {
        targetPath: "C:\\models",
        mountPoint: "C:\\",
        totalBytes: 500 * 1024 ** 3,
        availableBytes: 200 * 1024 ** 3,
        source: "sysinfo",
      },
      capabilities: {
        recommendedBackend: "cpu",
        detectedBackends: ["cpu"],
        cpuFallbackAvailable: true,
        notes: [],
      },
      confidence: "high",
    };

    const searchFn = vi.fn().mockResolvedValue(mixedResults);
    render(
      <DiscoverPage
        offlineMode={false}
        hardwareSnapshot={hwSnapshot}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Load Popular GGUF Models" }),
    );

    // Budget = 10 - max(14/7, 2) = 8.0 GB
    // 1B -> 2.4 GB / 8.0 GB (recommended)
    // 7B -> 7.5 GB / 8.0 GB (compatible)
    // 70B -> 61.0 GB / 8.0 GB (incompatible)
    expect(await screen.findByText("2.4 GB / 8.0 GB")).toBeInTheDocument();
    expect(screen.getByText("7.5 GB / 8.0 GB")).toBeInTheDocument();
    expect(screen.getByText("61.0 GB / 8.0 GB")).toBeInTheDocument();

    // Recommended tab
    await user.click(screen.getByRole("tab", { name: /Recommended/i }));
    expect(screen.getByText("2.4 GB / 8.0 GB")).toBeInTheDocument();

    // Compatible tab
    await user.click(screen.getByRole("tab", { name: /^Compatible/i }));
    expect(screen.getByText("7.5 GB / 8.0 GB")).toBeInTheDocument();

    // Incompatible tab
    await user.click(screen.getByRole("tab", { name: /Incompatible/i }));
    expect(screen.getByText("61.0 GB / 8.0 GB")).toBeInTheDocument();
  });
});
