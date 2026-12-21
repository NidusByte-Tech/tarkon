import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { QuitConfirmDialog } from "@/components/QuitConfirmDialog";
import i18n from "@/lib/i18n";
import type { QuitBlockers } from "@/lib/ipc/types";

const NOTHING: QuitBlockers = {
  modelRunning: false,
  activeModelId: null,
  apiServerRunning: false,
  lanWebRunning: false,
  activeDownloads: 0,
};

describe("QuitConfirmDialog", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("lists only the work that is actually running", () => {
    render(
      <QuitConfirmDialog
        blockers={{ ...NOTHING, modelRunning: true, lanWebRunning: true }}
        activeModelLabel="org/model-GGUF"
        busy={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText("A loaded model is running")).toBeInTheDocument();
    expect(screen.getByText("org/model-GGUF")).toBeInTheDocument();
    expect(
      screen.getByText("LAN Web interface is being served"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Local API server is on")).toBeNull();
    expect(screen.queryByText(/download/i)).toBeNull();
  });

  it("confirms, cancels, and closes on Escape", async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(
      <QuitConfirmDialog
        blockers={{ ...NOTHING, apiServerRunning: true, activeDownloads: 2 }}
        activeModelLabel={null}
        busy={false}
        onCancel={onCancel}
        onConfirm={onConfirm}
      />,
    );

    expect(
      screen.getByText("2 downloads in progress (will be cancelled)"),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Stop and Quit" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("disables both buttons while services are being stopped", () => {
    render(
      <QuitConfirmDialog
        blockers={{ ...NOTHING, modelRunning: true }}
        activeModelLabel={null}
        busy
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Stopping…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  });
});
