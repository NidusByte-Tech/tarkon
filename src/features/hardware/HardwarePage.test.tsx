import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { HardwarePage } from "@/features/hardware/HardwarePage";
import i18n from "@/lib/i18n";
import type { HardwareSnapshot } from "@/lib/ipc/types";

const GPU_FIXTURE: HardwareSnapshot = {
  id: "hw-test-1",
  capturedAt: "2026-12-12T21:30:00Z",
  os: { name: "Windows", version: "11", arch: "x86_64" },
  cpu: {
    name: "AMD Ryzen 7 7800X3D",
    physicalCores: 8,
    logicalCores: 16,
    instructionSets: ["SSE4.2", "AVX2", "FMA"],
  },
  memory: {
    totalBytes: 32 * 1024 * 1024 * 1024,
    availableBytes: 20 * 1024 * 1024 * 1024,
    isUnifiedMemory: false,
    source: "sysinfo",
  },
  gpus: [
    {
      name: "NVIDIA GeForce RTX 4070",
      vendor: "nvidia",
      driverVersion: "566.36",
      backend: "cuda",
      totalVramBytes: 12 * 1024 * 1024 * 1024,
      availableVramBytes: null,
      unifiedMemory: false,
      source: "nvidia-smi",
      confidence: "high",
    },
  ],
  targetDisk: {
    targetPath: "C:\\Users\\test\\models",
    mountPoint: "C:\\",
    totalBytes: 1024 * 1024 * 1024 * 1024,
    availableBytes: 420 * 1024 * 1024 * 1024,
    source: "sysinfo",
  },
  capabilities: {
    recommendedBackend: "cuda",
    cpuFallbackAvailable: true,
    detectedBackends: ["cuda", "cpu"],
    notes: ["Hardware probe detected 1 GPU(s)."],
  },
  confidence: "high",
};

const CPU_ONLY_FIXTURE: HardwareSnapshot = {
  ...GPU_FIXTURE,
  id: "hw-test-cpu",
  gpus: [],
  capabilities: {
    recommendedBackend: "cpu",
    cpuFallbackAvailable: true,
    detectedBackends: ["cpu"],
    notes: ["No dedicated GPU detected; CPU fallback will be used."],
  },
};

describe("HardwarePage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("renders GPU snapshot and displays unknown fields as Unknown instead of 0", async () => {
    const onScan = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(
      <HardwarePage
        snapshot={GPU_FIXTURE}
        isScanning={false}
        error={null}
        onScan={onScan}
      />,
    );

    expect(screen.getByText("AMD Ryzen 7 7800X3D")).toBeInTheDocument();
    expect(screen.getByText("NVIDIA GeForce RTX 4070")).toBeInTheDocument();
    expect(screen.getAllByText("12.0 GiB").length).toBeGreaterThan(0);
    expect(screen.getByText("Unknown")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rescan" }));
    expect(onScan).toHaveBeenCalledWith(true);
  });

  it("renders CPU-only fallback message when no GPUs are present", () => {
    render(
      <HardwarePage
        snapshot={CPU_ONLY_FIXTURE}
        isScanning={false}
        error={null}
        onScan={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.getByText(/Models can run using the CPU fallback backend/i),
    ).toBeInTheDocument();
  });
});
