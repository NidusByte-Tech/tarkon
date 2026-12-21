import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OverviewPage } from "@/features/overview/OverviewPage";
import i18n from "@/lib/i18n";
import type {
  ApiServerStatus,
  HardwareSnapshot,
  RuntimeStatusSnapshot,
} from "@/lib/ipc/types";

const GIB = 1024 * 1024 * 1024;

const IDLE_RUNTIME: RuntimeStatusSnapshot = {
  state: "ready",
  activeModelId: null,
  port: null,
  backend: "cpu",
  binaryPath: null,
  config: null,
  lastError: null,
  oomDetected: false,
  suggestedFallback: null,
};

const API_STOPPED: ApiServerStatus = {
  running: false,
  host: "127.0.0.1",
  port: 11435,
  apiKey: "tk-test-key",
  allowedOrigins: [],
  rateLimitPerMin: 60,
};

const SNAPSHOT: HardwareSnapshot = {
  id: "hw-overview-1",
  capturedAt: "2026-12-21T10:00:00Z",
  os: { name: "Windows", version: "11", arch: "x86_64" },
  cpu: {
    name: "AMD Ryzen 7 7800X3D",
    physicalCores: 8,
    logicalCores: 16,
    instructionSets: ["AVX2"],
  },
  memory: {
    totalBytes: 32 * GIB,
    availableBytes: 20 * GIB,
    isUnifiedMemory: false,
    source: "sysinfo",
  },
  gpus: [
    {
      name: "NVIDIA GeForce RTX 4070",
      vendor: "nvidia",
      driverVersion: "566.36",
      backend: "cuda",
      totalVramBytes: 12 * GIB,
      availableVramBytes: null,
      unifiedMemory: false,
      source: "nvidia-smi",
      confidence: "high",
    },
  ],
  targetDisk: {
    targetPath: "C:\\Users\\test\\models",
    mountPoint: "C:\\",
    totalBytes: 1024 * GIB,
    availableBytes: 420 * GIB,
    source: "sysinfo",
  },
  capabilities: {
    recommendedBackend: "cuda",
    cpuFallbackAvailable: true,
    detectedBackends: ["cuda", "cpu"],
    notes: [],
  },
  confidence: "high",
};

function renderOverview(
  overrides: Partial<Parameters<typeof OverviewPage>[0]> = {},
) {
  const props = {
    installedCount: 0,
    activeDownloadsCount: 0,
    runtimeStatus: IDLE_RUNTIME,
    apiServerStatus: API_STOPPED,
    hardwareSnapshot: null,
    onNavigate: vi.fn(),
    ...overrides,
  };
  render(<OverviewPage {...props} />);
  return props;
}

describe("OverviewPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("shows honest empty states before any scan, install, or download", () => {
    renderOverview();

    expect(
      screen.getByText(/No hardware scan has been run yet/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Local-First Ready • Zero Telemetry"),
    ).toBeInTheDocument();
    expect(screen.getByText("Disabled (safe default)")).toBeInTheDocument();
    expect(screen.queryByText(/%$/)).not.toBeInTheDocument();
  });

  it("derives usage from the real snapshot and keeps unmeasured VRAM unknown", () => {
    renderOverview({ hardwareSnapshot: SNAPSHOT });

    // RAM: (32 - 20) / 32 = 38 %, disk: (1024 - 420) / 1024 = 59 %.
    expect(screen.getByText("38%")).toBeInTheDocument();
    expect(screen.getByText("59%")).toBeInTheDocument();
    // Available VRAM was not reported, so no percentage may be shown for it.
    expect(screen.getAllByText(/^\d+%$/)).toHaveLength(2);
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
    expect(screen.getByText("8C / 16T")).toBeInTheDocument();
    expect(
      screen.queryByText(/No hardware scan has been run yet/),
    ).not.toBeInTheDocument();
  });

  it("names the running model and its backend in the hero strip", () => {
    renderOverview({
      runtimeStatus: {
        ...IDLE_RUNTIME,
        state: "running",
        activeModelId: "local-model-1",
        backend: "cuda",
        port: 18473,
      },
    });

    expect(screen.getByText("local-model-1 • CUDA")).toBeInTheDocument();
    expect(
      screen.queryByText("Local-First Ready • Zero Telemetry"),
    ).not.toBeInTheDocument();
  });

  it("reports the loopback API address only while the gateway is running", () => {
    renderOverview({ apiServerStatus: { ...API_STOPPED, running: true } });

    expect(screen.getByText("Listening on 127.0.0.1:11435")).toBeInTheDocument();
    expect(
      screen.queryByText("Disabled (safe default)"),
    ).not.toBeInTheDocument();
  });

  it("routes quick actions through onNavigate and the setup guide callback", async () => {
    const user = userEvent.setup();
    const onOpenOnboarding = vi.fn();
    const props = renderOverview({ onOpenOnboarding });

    await user.click(screen.getByRole("button", { name: "Discover Models" }));
    expect(props.onNavigate).toHaveBeenLastCalledWith("discover");

    await user.click(screen.getByRole("button", { name: "Open Playground" }));
    expect(props.onNavigate).toHaveBeenLastCalledWith("playground");

    await user.click(screen.getByRole("button", { name: "Inspect Hardware" }));
    expect(props.onNavigate).toHaveBeenLastCalledWith("hardware");

    await user.click(screen.getByRole("button", { name: "Setup Guide" }));
    expect(onOpenOnboarding).toHaveBeenCalledTimes(1);
  });
});
