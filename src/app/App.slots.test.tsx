import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import App from "@/app/App";
import i18n from "@/lib/i18n";
import type {
  InstalledModelManifest,
  RuntimeStatusSnapshot,
  SlotStatus,
} from "@/lib/ipc/types";

const GIB = 1024 ** 3;

function model(id: string): InstalledModelManifest {
  return {
    schemaVersion: 1,
    id,
    repoId: `org/${id}`,
    commitSha: "0",
    groupId: id,
    quantization: null,
    provenance: "local",
    installDir: "",
    files: [],
    totalSizeBytes: 0,
    installedAt: "2027-01-02T00:00:00Z",
    status: "installed",
  };
}

function status(
  second: Partial<SlotStatus>,
  main: Partial<SlotStatus> = { state: "running", activeModelId: "large" },
): RuntimeStatusSnapshot {
  const empty: SlotStatus = {
    slot: "chat",
    state: "ready",
    activeModelId: null,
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
  };
  const chat: SlotStatus = { ...empty, ...main };
  return {
    ...chat,
    binaryPath: "llama-server",
    slots: [
      chat,
      { ...empty, slot: "second", ...second },
      { ...empty, slot: "embedding" },
    ],
  };
}

const REFUSED = {
  code: "INSUFFICIENT_MEMORY",
  message: "English text from Rust",
  retryable: true,
  details: JSON.stringify({
    shortage: {
      place: "gpu",
      needBytes: 5 * GIB,
      usableBytes: 2 * GIB,
      estimated: false,
      fitsOnProcessor: true,
    },
    loadedModels: [{ slot: "chat", modelId: "large", needBytes: 5 * GIB }],
  }),
};

describe("several models in the app shell", () => {
  const starts: unknown[] = [];
  let answers: Record<string, unknown> = {};

  beforeEach(async () => {
    starts.length = 0;
    await i18n.changeLanguage("en");
    mockWindows("main");
    answers = {
      app_info: null,
      settings_get: {
        schemaVersion: 1,
        language: "en",
        theme: "dark",
        offlineMode: false,
        modelsDir: null,
      },
      models_list: [model("large"), model("small"), model("vectors")],
      models_embedding_ids: ["vectors"],
      runtime_status: status({}),
      runtime_memory: [],
      hf_token_status: { configured: false },
      model_prefs_get_all: {},
      training_dataset_status: { count: 0, path: "" },
      api_server_status: { running: false, allowedOrigins: [] },
      lan_web_status: { running: false, activeClients: [] },
    };
    mockIPC(
      (command, args) => {
        if (command === "runtime_start") {
          starts.push(args);
          if (!(args as { forceCpu: boolean }).forceCpu) throw REFUSED;
          return status({ state: "running", activeModelId: "small" });
        }
        if (command in answers) return answers[command];
        if (/_list$|_backends$/.test(command)) return [];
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

  it("starts a refused second model on the processor when asked to", async () => {
    render(<App />);
    await userEvent.click(
      await screen.findByRole("button", { name: "AI Engine" }),
    );
    await userEvent.click(
      await screen.findByRole("button", { name: "Start Model: Second Model" }),
    );

    const banner = await screen.findByText(/It needs about 5.0 GiB/);
    expect(banner).toHaveTextContent("Running now: org/large (5.0 GiB)");
    await userEvent.click(
      screen.getByRole("button", { name: "Run on the Processor" }),
    );

    expect(
      await screen.findByRole("button", { name: "Stop Model: Second Model" }),
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    const start = { modelId: "small", profile: "balanced", slot: "second" };
    expect(starts).toEqual([
      expect.objectContaining({ ...start, forceCpu: false }),
      expect.objectContaining({ ...start, forceCpu: true }),
    ]);
  });

  it("offers embedding models in their own slot alone", async () => {
    answers.runtime_status = status({}, {});
    render(<App />);
    await userEvent.click(
      await screen.findByRole("button", { name: "AI Engine" }),
    );
    await userEvent.click(
      await screen.findByRole("combobox", { name: /Embedding Model/ }),
    );
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option")).toHaveTextContent("org/vectors");

    await userEvent.click(screen.getByRole("button", { name: "Playground" }));
    await userEvent.click(
      await screen.findByRole("combobox", { name: "Select Model" }),
    );
    expect(
      screen.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["org/large(GGUF)", "org/small(GGUF)"]);
  });
});
