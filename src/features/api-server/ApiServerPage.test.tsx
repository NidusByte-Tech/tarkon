import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiServerPage } from "@/features/api-server/ApiServerPage";
import i18n from "@/lib/i18n";
import type { ApiServerStatus, SlotStatus } from "@/lib/ipc/types";

const STOPPED_STATUS: ApiServerStatus = {
  running: false,
  host: "127.0.0.1",
  port: 11435,
  apiKey: "nb-secret-key-1234",
  allowedOrigins: [],
  rateLimitPerMin: 60,
};

describe("ApiServerPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("masks API key by default, reveals on toggle, and starts loopback server", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn().mockResolvedValue(undefined);
    const onRotate = vi.fn().mockResolvedValue(undefined);

    render(
      <ApiServerPage
        status={STOPPED_STATUS}
        onStart={onStart}
        onStop={vi.fn().mockResolvedValue(undefined)}
        onRotateKey={onRotate}
      />,
    );

    expect(screen.queryByText("nb-secret-key-1234")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("nb-secret-key-1234")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Start Server" }));
    expect(onStart).toHaveBeenCalledWith({
      port: 11435,
      rateLimitPerMin: 60,
      allowedOrigins: [],
    });

    await user.click(screen.getByRole("button", { name: "Rotate Key" }));
    expect(onRotate).toHaveBeenCalled();
  });

  it("lists the names of the running models for the model field", async () => {
    const user = userEvent.setup();
    const slot = (
      name: SlotStatus["slot"],
      state: SlotStatus["state"],
      activeModelId: string | null,
    ): SlotStatus => ({
      slot: name,
      state,
      activeModelId,
      activeEngineId: null,
      activeEngineName: null,
      port: null,
      backend: "cpu",
      config: null,
      need: null,
      lastError: null,
      oomDetected: false,
      suggestedFallback: null,
      preflightMemoryWarning: null,
    });
    const page = (slots: SlotStatus[]) => (
      <ApiServerPage
        section="api"
        status={STOPPED_STATUS}
        slots={slots}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onRotateKey={vi.fn()}
      />
    );

    const { rerender } = render(
      page([
        slot("chat", "running", "hf-main"),
        slot("second", "loading", "hf-loading"),
        slot("embedding", "running", "hf-vectors"),
      ]),
    );
    expect(screen.getByText("Embedding Model")).toBeInTheDocument();
    expect(screen.queryByText("hf-loading")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy: hf-vectors" }));
    expect(await navigator.clipboard.readText()).toBe("hf-vectors");

    rerender(page([slot("chat", "stopped", null)]));
    expect(screen.getByText(/No model is running/)).toBeInTheDocument();
  });
});
