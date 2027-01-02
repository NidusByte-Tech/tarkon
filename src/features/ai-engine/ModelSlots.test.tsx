import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ModelSlots } from "@/features/ai-engine/ModelSlots";
import i18n from "@/lib/i18n";
import { ipcClient } from "@/lib/ipc/client";
import type {
  InstalledModelManifest,
  ModelSlot,
  SlotStatus,
} from "@/lib/ipc/types";

const GIB = 1024 ** 3;

function slot(name: ModelSlot, change: Partial<SlotStatus> = {}): SlotStatus {
  return {
    slot: name,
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
    ...change,
  };
}

function model(id: string): InstalledModelManifest {
  return {
    schemaVersion: 1,
    id,
    repoId: `org/${id}`,
    commitSha: "0",
    groupId: id,
    quantization: "Q4_K_M",
    provenance: "local",
    installDir: "",
    files: [],
    totalSizeBytes: 0,
    installedAt: "2027-01-02T00:00:00Z",
    status: "installed",
  };
}

const RUNNING_CHAT = slot("chat", {
  state: "running",
  activeModelId: "large",
  need: { gpuBytes: 5 * GIB, ramBytes: 0 },
});
const CHAT_MODELS = [model("large"), model("small")];

function renderSlots(
  slots: SlotStatus[],
  props: Partial<Parameters<typeof ModelSlots>[0]> = {},
) {
  const onStart = vi.fn();
  const onStop = vi.fn();
  render(
    <ModelSlots
      slots={slots}
      chatModels={CHAT_MODELS}
      embeddingModels={[]}
      starting={{}}
      onStart={onStart}
      onStop={onStop}
      {...props}
    />,
  );
  const card = (title: string) =>
    within(screen.getByRole("heading", { name: title }).closest("li")!);
  return { onStart, onStop, card };
}

describe("ModelSlots", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    vi.spyOn(ipcClient, "runtimeMemory").mockResolvedValue([]);
    await i18n.changeLanguage("en");
  });

  it("offers each slot only the models that can run there", async () => {
    const { onStart, onStop, card } = renderSlots(
      [RUNNING_CHAT, slot("second"), slot("embedding")],
      { embeddingModels: [model("vectors")] },
    );

    expect(card("Main Model").getByText("org/large")).toBeInTheDocument();
    expect(card("Main Model").getByText("Running")).toBeInTheDocument();
    expect(
      card("Main Model").getByText("Q4_K_M • ≈ 5.0 GiB graphics memory"),
    ).toBeInTheDocument();

    // The model of another slot cannot be chosen a second time.
    const second = card("Second Model");
    await userEvent.click(second.getByRole("combobox"));
    expect(
      second.getAllByRole("option").map((option) => option.textContent),
    ).toEqual(["org/small(Q4_K_M)"]);
    await userEvent.click(
      second.getByRole("button", { name: "Start Model: Second Model" }),
    );
    expect(onStart).toHaveBeenLastCalledWith("second", "small");

    await userEvent.click(
      screen.getByRole("button", { name: "Start Model: Embedding Model" }),
    );
    expect(onStart).toHaveBeenLastCalledWith("embedding", "vectors");

    await userEvent.click(
      screen.getByRole("button", { name: "Stop Model: Main Model" }),
    );
    expect(onStop).toHaveBeenCalledWith("chat");
  });

  it("can cancel a model that loads, and explains an error", async () => {
    const { onStop, card } = renderSlots(
      [
        RUNNING_CHAT,
        slot("second", { state: "error", lastError: "The engine ended." }),
        slot("embedding"),
      ],
      { starting: { chat: "large" } },
    );

    expect(card("Main Model").getByText("Loading Model")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Cancel Loading: Main Model" }),
    );
    expect(onStop).toHaveBeenCalledWith("chat");

    expect(
      card("Second Model").getByText("The engine ended."),
    ).toBeInTheDocument();
    expect(
      card("Embedding Model").getByText("No embedding model is installed."),
    ).toBeInTheDocument();
    expect(card("Embedding Model").queryByRole("button")).toBeNull();
  });

  it("shows how the models share the memory, in Turkish too", async () => {
    vi.spyOn(ipcClient, "runtimeMemory").mockResolvedValue([
      {
        place: "gpu",
        totalBytes: 8 * GIB,
        usableBytes: 2 * GIB,
        estimated: false,
      },
      {
        place: "ram",
        totalBytes: 32 * GIB,
        usableBytes: 20 * GIB,
        estimated: true,
      },
    ]);
    await i18n.changeLanguage("tr");
    renderSlots([RUNNING_CHAT, slot("second"), slot("embedding")]);

    const bar = await screen.findByRole("img", { name: /^Ekran Kartı/ });
    expect(bar).toHaveAccessibleName(
      "Ekran Kartı Belleği. Ana Model: 5.0 GiB, Diğer programlar ve ayrılan pay: 1.0 GiB, Model için boş: 2.0 GiB",
    );
    expect(bar.children).toHaveLength(3);
    expect(
      screen.getByText("Model için boş: 2.0 GiB / 8.0 GiB"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Model için boş: 20.0 GiB / 32.0 GiB (tahmin)"),
    ).toBeInTheDocument();
  });

  it("measures again when a model has started or ended", async () => {
    const props = {
      chatModels: CHAT_MODELS,
      embeddingModels: [],
      starting: {},
      onStart: vi.fn(),
      onStop: vi.fn(),
    };
    const { rerender } = render(
      <ModelSlots slots={[slot("chat")]} {...props} />,
    );
    await waitFor(() =>
      expect(ipcClient.runtimeMemory).toHaveBeenCalledTimes(1),
    );
    rerender(<ModelSlots slots={[RUNNING_CHAT]} {...props} />);
    await waitFor(() =>
      expect(ipcClient.runtimeMemory).toHaveBeenCalledTimes(2),
    );
  });
});
