import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ChatWidgetApp } from "@/features/widget/ChatWidgetApp";
import i18n from "@/lib/i18n";
import { ipcClient } from "@/lib/ipc/client";
import { writeActiveChatSessionId } from "@/lib/chatSync";
import type { ChatSession, RuntimeStatusSnapshot } from "@/lib/ipc/types";

const STOPPED_RUNTIME: RuntimeStatusSnapshot = {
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

describe("ChatWidgetApp", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    vi.spyOn(ipcClient, "chatSessionsList").mockResolvedValue([]);
    await i18n.changeLanguage("en");
    vi.spyOn(ipcClient, "settingsGet").mockResolvedValue({
      schemaVersion: 1,
      language: "en",
      theme: "light",
      offlineMode: false,
      modelsDir: null,
    });
    vi.spyOn(ipcClient, "modelsList").mockResolvedValue([]);
    vi.spyOn(ipcClient, "runtimeStatus").mockResolvedValue(STOPPED_RUNTIME);
    vi.spyOn(ipcClient, "widgetSetHeight").mockResolvedValue(true);
  });

  it("applies the saved theme and labels the composer when no model is running", async () => {
    render(<ChatWidgetApp />);

    await waitFor(() =>
      expect(document.documentElement.dataset.theme).toBe("light"),
    );
    expect(
      screen.getByRole("textbox", { name: "Ask your local model... (Enter)" }),
    ).toBeInTheDocument();
    expect(screen.getByText("No active model")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Attach File or Image" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Capture Screenshot (Select Area)" }),
    ).toBeInTheDocument();
  });

  it("explains that a model must be started instead of faking an answer", async () => {
    const user = userEvent.setup();
    const generate = vi.spyOn(ipcClient, "inferenceGenerate");
    render(<ChatWidgetApp />);
    await waitFor(() => expect(ipcClient.runtimeStatus).toHaveBeenCalled());

    const input = screen.getByRole("textbox", {
      name: "Ask your local model... (Enter)",
    });
    await user.type(input, "Hello there{Enter}");

    expect(
      await screen.findByText(
        "Start a model first or open the main window to select one.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Hello there")).toBeInTheDocument();
    expect(input).toHaveValue("");
    expect(generate).not.toHaveBeenCalled();
  });

  it("does not submit an empty prompt", async () => {
    const user = userEvent.setup();
    const generate = vi.spyOn(ipcClient, "inferenceGenerate");
    render(<ChatWidgetApp />);
    await waitFor(() => expect(ipcClient.runtimeStatus).toHaveBeenCalled());

    await user.type(
      screen.getByRole("textbox", { name: "Ask your local model... (Enter)" }),
      "   {Enter}",
    );

    expect(
      screen.queryByText(
        "Start a model first or open the main window to select one.",
      ),
    ).not.toBeInTheDocument();
    expect(generate).not.toHaveBeenCalled();
  });
  it("continues the Playground conversation and saves back to the same session", async () => {
    const user = userEvent.setup();
    const playgroundSession: ChatSession = {
      id: "chat-1700000000000",
      title: "Capital of France",
      modelId: "model-a",
      systemPrompt: "Be brief.",
      messages: [
        { role: "user", content: "Capital of France?" },
        { role: "assistant", content: "Paris." },
        {
          role: "user",
          content: "And of Italy?",
          images: ["data:image/png;base64,AAAA"],
        },
        { role: "assistant", content: "Rome." },
      ],
      createdAt: "2026-12-21T10:00:00Z",
      updatedAt: "2026-12-21T10:05:00Z",
    };
    writeActiveChatSessionId(playgroundSession.id);
    vi.spyOn(ipcClient, "chatSessionsList").mockResolvedValue([
      playgroundSession,
    ]);
    const save = vi
      .spyOn(ipcClient, "chatSessionSave")
      .mockImplementation((session) => Promise.resolve(session));
    const close = vi.spyOn(ipcClient, "widgetClose").mockResolvedValue(true);

    render(<ChatWidgetApp />);
    await waitFor(() => expect(ipcClient.chatSessionsList).toHaveBeenCalled());

    await user.click(
      await screen.findByRole("button", { name: "Return to Main Window" }),
    );

    await waitFor(() => expect(close).toHaveBeenCalledWith(true));
    expect(save).toHaveBeenCalledTimes(1);
    const saved = save.mock.calls[0]?.[0];
    expect(saved?.id).toBe(playgroundSession.id);
    expect(saved?.title).toBe("Capital of France");
    expect(saved?.systemPrompt).toBe("Be brief.");
    expect(saved?.createdAt).toBe("2026-12-21T10:00:00Z");
    expect(saved?.messages).toEqual(playgroundSession.messages);
  });

  it("does not create a session when nothing was said in the widget", async () => {
    const user = userEvent.setup();
    const save = vi.spyOn(ipcClient, "chatSessionSave");
    const close = vi.spyOn(ipcClient, "widgetClose").mockResolvedValue(true);
    render(<ChatWidgetApp />);
    await waitFor(() => expect(ipcClient.chatSessionsList).toHaveBeenCalled());

    await user.click(
      screen.getByRole("button", { name: "Return to Main Window" }),
    );

    await waitFor(() => expect(close).toHaveBeenCalledWith(true));
    expect(save).not.toHaveBeenCalled();
  });
});
