import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AboutPage } from "@/features/about/AboutPage";
import i18n from "@/lib/i18n";
import { ipcClient } from "@/lib/ipc/client";
import type { AppInfo, AppUpdateInfo } from "@/lib/ipc/types";

const APP_INFO: AppInfo = {
  name: "Tarkon",
  version: "9.8.7",
  stage: "stage-test",
  platform: "windows",
  arch: "x86_64",
};

const UPDATE: AppUpdateInfo = {
  currentVersion: "9.8.7",
  latestVersion: "9.9.0",
  updateAvailable: true,
  releaseName: "Tarkon v9.9.0",
  releaseNotes: "Verified installer downloads.",
  releaseUrl: "https://github.com/NidusByte-Tech/tarkon/releases/tag/v9.9.0",
  publishedAt: "2026-12-21T10:00:00Z",
  assetDownloadUrl:
    "https://github.com/NidusByte-Tech/tarkon/releases/download/v9.9.0/Tarkon_9.9.0_x64-setup.exe",
};

describe("AboutPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    vi.restoreAllMocks();
  });

  it("shows the backend-reported version, stage, and platform", () => {
    render(<AboutPage appInfo={APP_INFO} offlineMode={false} />);

    expect(screen.getAllByText("v9.8.7")).toHaveLength(2);
    expect(screen.getByText("stage-test")).toBeInTheDocument();
    expect(screen.getByText("windows (x86_64)")).toBeInTheDocument();
    expect(screen.getByText("Awaken Intelligence.")).toBeInTheDocument();
  });

  it("never invents a version or stage while app info is unavailable", () => {
    render(<AboutPage appInfo={null} offlineMode={false} />);

    expect(screen.queryByText(/^v\d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/stage-/)).not.toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });

  it("disables the update check in Offline Mode", () => {
    render(
      <AboutPage
        appInfo={APP_INFO}
        offlineMode
        onCheckAppUpdate={vi.fn().mockResolvedValue(null)}
      />,
    );

    expect(
      screen.getByRole("button", { name: "Check for Updates" }),
    ).toBeDisabled();
  });

  it("reports an up-to-date install without offering a download", async () => {
    const user = userEvent.setup();
    render(
      <AboutPage
        appInfo={APP_INFO}
        offlineMode={false}
        onCheckAppUpdate={vi.fn().mockResolvedValue({
          ...UPDATE,
          latestVersion: "9.8.7",
          updateAvailable: false,
        })}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Check for Updates" }));
    expect(
      await screen.findByText(/Tarkon is up to date \(v9\.8\.7\)/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Download & Install Update" }),
    ).not.toBeInTheDocument();
  });

  it("downloads the release asset through IPC and shows the saved path", async () => {
    const user = userEvent.setup();
    const download = vi.spyOn(ipcClient, "appDownloadUpdate").mockResolvedValue({
      filePath: "C:\\Users\\test\\Downloads\\Tarkon_9.9.0_x64-setup.exe",
      bytesDownloaded: 1024,
      launched: true,
    });
    render(
      <AboutPage
        appInfo={APP_INFO}
        offlineMode={false}
        onCheckAppUpdate={vi.fn().mockResolvedValue(UPDATE)}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Check for Updates" }));
    expect(
      await screen.findByText("New version available: v9.9.0 (Current: v9.8.7)"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Download & Install Update" }),
    );
    expect(download).toHaveBeenCalledWith(UPDATE.assetDownloadUrl);
    expect(
      await screen.findByText(/Tarkon_9\.9\.0_x64-setup\.exe/),
    ).toBeInTheDocument();
  });

  it("surfaces a checksum rejection from the backend instead of claiming success", async () => {
    const user = userEvent.setup();
    vi.spyOn(ipcClient, "appDownloadUpdate").mockRejectedValue({
      code: "INTERNAL_ERROR",
      message:
        "The downloaded installer does not match the SHA-256 published for this release. It was deleted and not opened.",
      retryable: true,
    });
    render(
      <AboutPage
        appInfo={APP_INFO}
        offlineMode={false}
        onCheckAppUpdate={vi.fn().mockResolvedValue(UPDATE)}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Check for Updates" }));
    await user.click(
      await screen.findByRole("button", { name: "Download & Install Update" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "does not match the SHA-256",
    );
    expect(screen.queryByText(/Installer verified/)).not.toBeInTheDocument();
  });

  it("shows the localized failure message when the update check returns nothing", async () => {
    const user = userEvent.setup();
    render(
      <AboutPage
        appInfo={APP_INFO}
        offlineMode={false}
        onCheckAppUpdate={vi.fn().mockResolvedValue(null)}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Check for Updates" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Update check failed.",
    );
  });
});
