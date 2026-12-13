import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { MyModelsPage } from "@/features/models/MyModelsPage";
import i18n from "@/lib/i18n";
import type { InstalledModelManifest } from "@/lib/ipc/types";

const LOCAL_MODEL: InstalledModelManifest = {
  schemaVersion: 1,
  id: "local-abc123",
  repoId: "local/custom-Q4_K_M.gguf",
  commitSha: "local",
  groupId: "custom-Q4_K_M.gguf",
  quantization: "Q4_K_M",
  provenance: "local",
  installDir: "C:\\appdata\\models\\local\\abc123",
  files: [
    {
      relativePath: "custom-Q4_K_M.gguf",
      localPath: "D:\\models\\custom-Q4_K_M.gguf",
      sizeBytes: 4 * 1024 * 1024 * 1024,
      sha256: "abc123",
      sourceHashVerified: false,
    },
  ],
  totalSizeBytes: 4 * 1024 * 1024 * 1024,
  installedAt: "2026-12-12T22:05:00Z",
  status: "installed",
};

describe("MyModelsPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("imports a local GGUF and requires explicit confirmation before deleting", async () => {
    const user = userEvent.setup();
    const onImport = vi.fn().mockResolvedValue(undefined);
    const onExport = vi.fn().mockResolvedValue({
      bundleId: "bundle-1",
      bundleDir: "C:\\exports\\bundle-1",
      totalBytes: 4096,
      fileCount: 1,
      redistributionNotice: "Check upstream license.",
    });
    const onDelete = vi.fn().mockResolvedValue(undefined);

    render(
      <MyModelsPage
        models={[LOCAL_MODEL]}
        offlineMode={true}
        onImportLocal={onImport}
        onExportOfflineBundle={onExport}
        onDeleteModel={onDelete}
      />,
    );

    expect(screen.getByText("local/custom-Q4_K_M.gguf")).toBeInTheDocument();
    expect(screen.getByText("Local Import")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export Offline" }));
    expect(onExport).toHaveBeenCalledWith("local-abc123");
    expect(
      await screen.findByText("C:\\exports\\bundle-1"),
    ).toBeInTheDocument();

    const input = screen.getByPlaceholderText(/C:\\Models\\qwen2.5/i);
    await user.type(input, "D:\\new-model.gguf");
    await user.click(screen.getByRole("button", { name: "Import" }));
    expect(onImport).toHaveBeenCalledWith("D:\\new-model.gguf");

    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(
      screen.getByText(/external \.gguf file on disk will not be deleted/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Confirm Delete" }));
    expect(onDelete).toHaveBeenCalledWith("local-abc123");
  });
});
