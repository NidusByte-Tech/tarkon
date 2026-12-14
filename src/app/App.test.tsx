import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import App from "@/app/App";
import i18n from "@/lib/i18n";
import { ipcClient } from "@/lib/ipc/client";

describe("NidusByte Stage 0 Foundation Shell", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
    document.documentElement.dataset.theme = "dark";
    await ipcClient.settingsUpdate({
      language: "en",
      theme: "dark",
      offlineMode: false,
    });
  });

  it("renders brand motto and honest empty overview state", async () => {
    render(<App />);

    expect(
      screen.getByText("Native by Nature. Intelligent by Design."),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Overview" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/No hardware scan has been run yet/i)).toBeVisible();
  });

  it("switches between English and Turkish locales in Settings", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Türkçe" }));

    expect(
      await screen.findByRole("heading", { name: "Ayarlar" }),
    ).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("tr");
  });

  it("toggles between dark and light themes in Settings", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("button", { name: "Light" }));

    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("navigates to Hardware and Settings screens without fake data", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Hardware" }));
    expect(
      await screen.findByRole("heading", {
        name: "Hardware Scan Pending",
      }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(
      await screen.findByRole("heading", { name: "Appearance & Language" }),
    ).toBeInTheDocument();
  });
});
