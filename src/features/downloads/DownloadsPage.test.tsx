import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DownloadsPage } from "@/features/downloads/DownloadsPage";
import i18n from "@/lib/i18n";
import type { DownloadJob } from "@/lib/ipc/types";

const ACTIVE_JOB: DownloadJob = {
  id: "dl-1",
  repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
  commitSha: "abcdef123456",
  groupId: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
  filePaths: ["Qwen2.5-7B-Instruct-Q4_K_M.gguf"],
  state: "downloading",
  bytesDone: 2 * 1024 * 1024 * 1024,
  bytesTotal: 4 * 1024 * 1024 * 1024,
  speedBytesPerSec: 25 * 1024 * 1024,
  errorCode: null,
  errorMessage: null,
  updatedAt: "2026-12-12T22:00:00Z",
};

describe("DownloadsPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("renders progress and triggers pause/cancel actions", async () => {
    const user = userEvent.setup();
    const onPause = vi.fn().mockResolvedValue(undefined);
    const onCancel = vi.fn().mockResolvedValue(undefined);

    render(
      <DownloadsPage
        jobs={[ACTIVE_JOB]}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
        onPause={onPause}
        onResume={vi.fn().mockResolvedValue(undefined)}
        onCancel={onCancel}
      />,
    );

    expect(
      screen.getByText("Qwen2.5-7B-Instruct-Q4_K_M.gguf"),
    ).toBeInTheDocument();
    expect(screen.getByText(/50%/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(onPause).toHaveBeenCalledWith("dl-1");

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledWith("dl-1");
  });
});
