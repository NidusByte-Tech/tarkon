import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ErrorBanner } from "@/components/ErrorBanner";
import i18n from "@/lib/i18n";
import type { AppError, InsufficientMemoryDetails } from "@/lib/ipc/types";

const GIB = 1024 ** 3;

function refused(
  change: Partial<InsufficientMemoryDetails["shortage"]> = {},
): AppError {
  const details: InsufficientMemoryDetails = {
    shortage: {
      place: "gpu",
      needBytes: 5 * GIB,
      usableBytes: 2 * GIB,
      estimated: false,
      fitsOnProcessor: true,
      ...change,
    },
    loadedModels: [{ slot: "chat", modelId: "a", needBytes: 4 * GIB }],
  };
  return {
    code: "INSUFFICIENT_MEMORY",
    message: "English text from Rust",
    retryable: true,
    details: JSON.stringify(details),
  };
}

function renderBanner(error: AppError) {
  const onRunOnProcessor = vi.fn();
  const onDismiss = vi.fn();
  render(
    <ErrorBanner
      error={error}
      modelName={(id) => `org/${id}`}
      onRunOnProcessor={onRunOnProcessor}
      onDismiss={onDismiss}
    />,
  );
  return { onRunOnProcessor, onDismiss };
}

describe("ErrorBanner", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("explains missing memory and offers the processor", async () => {
    const { onRunOnProcessor } = renderBanner(refused());
    const banner = screen.getByRole("alert");
    expect(banner).toHaveTextContent(
      "It needs about 5.0 GiB of graphics memory, but only 2.0 GiB can be used. Running now: org/a (4.0 GiB).",
    );
    expect(banner).not.toHaveTextContent("English text from Rust");
    await userEvent.click(
      screen.getByRole("button", { name: "Run on the Processor" }),
    );
    expect(onRunOnProcessor).toHaveBeenCalledTimes(1);
  });

  it("does not offer the processor when the model fits nowhere", async () => {
    await i18n.changeLanguage("tr");
    renderBanner(refused({ place: "ram", fitsOnProcessor: false }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Yaklaşık 5.0 GiB ana bellek gerekiyor, ancak yalnızca 2.0 GiB kullanılabilir.",
    );
    expect(
      screen.queryByRole("button", { name: "İşlemcide Çalıştır" }),
    ).toBeNull();
  });

  it("shows every other error as it is", async () => {
    const { onDismiss } = renderBanner({
      code: "NOT_FOUND",
      message: "Nothing there",
      retryable: false,
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "[NOT_FOUND] Nothing there",
    );
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
