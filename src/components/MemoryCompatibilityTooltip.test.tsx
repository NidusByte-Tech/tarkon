import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { MemoryCompatibilityTooltip } from "./MemoryCompatibilityTooltip";

const GIB = 1024 ** 3;

describe("MemoryCompatibilityTooltip", () => {
  it("renders separate physical RAM, OS available RAM, usable RAM budget, and disclaimer on hover", async () => {
    const user = userEvent.setup();
    render(
      <MemoryCompatibilityTooltip
        trigger={<button type="button">Inspect</button>}
        data={{
          statusLabel: "Compatible",
          statusTone: "compatible",
          executionMode: "cpuOnly",
          unifiedMemory: false,
          systemRamBytes: 32 * GIB,
          osAvailableRamBytes: Math.round(18.4 * GIB),
          usableRamBudgetBytes: Math.round(16.4 * GIB),
          usableVramBudgetBytes: null,
          estimatedWorkingSetBytes: Math.round(11.2 * GIB),
          remainingMarginBytes: Math.round(5.2 * GIB),
        }}
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Inspect" }));

    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(screen.getByText("32.0 GiB")).toBeInTheDocument();
    expect(screen.getByText("18.4 GiB")).toBeInTheDocument();
    expect(screen.getByText("16.4 GiB")).toBeInTheDocument();
    expect(screen.getByText("11.2 GiB")).toBeInTheDocument();
    expect(screen.getByText("5.2 GiB")).toBeInTheDocument();
    expect(
      screen.getByText(/Available memory is OS-reported/i),
    ).toBeInTheDocument();
  });

  it("renders separate GPU VRAM and System RAM sections for hybrid and gpuOffload modes", async () => {
    const user = userEvent.setup();
    render(
      <MemoryCompatibilityTooltip
        trigger={<button type="button">Hybrid</button>}
        data={{
          statusLabel: "Compatible",
          statusTone: "compatible",
          executionMode: "hybrid",
          unifiedMemory: false,
          systemRamBytes: 32 * GIB,
          osAvailableRamBytes: 24 * GIB,
          usableRamBudgetBytes: 20 * GIB,
          usableVramBudgetBytes: 12 * GIB,
          estimatedWorkingSetBytes: 16 * GIB,
          estimatedVramWorkingSetBytes: 10 * GIB,
          estimatedRamWorkingSetBytes: 6 * GIB,
          remainingMarginBytes: 14 * GIB,
          remainingVramMarginBytes: 2 * GIB,
          remainingRamMarginBytes: 14 * GIB,
        }}
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Hybrid" }));

    expect(screen.getByText("GPU VRAM")).toBeInTheDocument();
    expect(
      screen.getByText("System RAM", { selector: "p" }),
    ).toBeInTheDocument();
    expect(screen.getByText("10.0 GiB")).toBeInTheDocument();
    expect(screen.getByText("6.0 GiB")).toBeInTheDocument();
    expect(screen.queryByText("16.0 GiB")).not.toBeInTheDocument();
  });
});
