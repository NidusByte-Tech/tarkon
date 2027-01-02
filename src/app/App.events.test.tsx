import { act, cleanup, render, screen } from "@testing-library/react";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import App from "@/app/App";
import i18n from "@/lib/i18n";

describe("backend events in the app shell", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    mockWindows("main");
    mockIPC(
      (command) => {
        if (command === "settings_get") {
          return {
            schemaVersion: 1,
            language: "en",
            theme: "dark",
            offlineMode: false,
            modelsDir: null,
          };
        }
        throw { code: "INTERNAL_ERROR", message: "not mocked", retryable: false };
      },
      { shouldMockEvents: true },
    );
  });

  afterEach(() => {
    // Unmount first: the listeners are removed through the mocked event API.
    cleanup();
    clearMocks();
  });

  it("asks before quitting when the backend reports running work", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "Overview" });
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();

    await act(async () => {
      await emit("app:quit-requested", {
        runningModels: [{ slot: "chat", modelId: "org/model" }],
        apiServerRunning: false,
        lanWebRunning: false,
        activeDownloads: 0,
      });
    });

    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "A loaded model is running",
    );
  });
});
