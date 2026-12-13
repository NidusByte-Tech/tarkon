import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { OnboardingModal } from "@/features/onboarding/OnboardingModal";
import i18n from "@/lib/i18n";

describe("OnboardingModal", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("walks through all 3 steps and passes selected goal query on finish", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();

    render(
      <OnboardingModal
        settings={{
          schemaVersion: 1,
          language: "en",
          theme: "dark",
          offlineMode: false,
          modelsDir: null,
        }}
        resolvedTheme="dark"
        hardwareSnapshot={null}
        isScanningHardware={false}
        onUpdateSettings={vi.fn().mockResolvedValue(undefined)}
        onScanHardware={vi.fn().mockResolvedValue(undefined)}
        onComplete={onComplete}
        onSkip={vi.fn()}
      />,
    );

    expect(screen.getByText("Welcome to NidusByte")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByText("Your Hardware Profile")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      screen.getByText("What Will You Use NidusByte For?"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Coding/i }));
    await user.click(screen.getByRole("button", { name: "Start Discovering" }));

    expect(onComplete).toHaveBeenCalledWith("Coder");
  });
});
