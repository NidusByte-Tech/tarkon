import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DiscoverPage } from "@/features/discover/DiscoverPage";
import i18n from "@/lib/i18n";
import type {
  AppError,
  CatalogModelDetails,
  CatalogSearchResponse,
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

describe("DiscoverPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("searches models, displays cache notice, and inspects model details", async () => {
    const user = userEvent.setup();
    const searchFn = vi.fn().mockResolvedValue(SEARCH_FIXTURE);
    const detailsFn = vi.fn().mockResolvedValue(DETAILS_FIXTURE);

    render(
      <DiscoverPage
        offlineMode={false}
        onOpenSettings={vi.fn()}
        searchFn={searchFn}
        detailsFn={detailsFn}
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
    expect(
      await screen.findByText("Qwen2.5-7B-Instruct-Q4_K_M.gguf"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Clean sanitized model card excerpt."),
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
