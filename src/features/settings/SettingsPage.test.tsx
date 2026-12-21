import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsPage } from "@/features/settings/SettingsPage";
import i18n from "@/lib/i18n";
import type { Settings } from "@/lib/ipc/types";

const SETTINGS: Settings = {
  schemaVersion: 1,
  language: "en",
  theme: "dark",
  offlineMode: false,
  modelsDir: null,
  minimizeToTray: false,
  launchAtLogin: false,
  chatWidgetEnabled: false,
};

function renderSettings(overrides: Partial<Parameters<typeof SettingsPage>[0]> = {}) {
  const props = {
    settings: SETTINGS,
    hfTokenConfigured: false,
    onUpdateSettings: vi.fn().mockResolvedValue(undefined),
    onSaveHfToken: vi.fn().mockResolvedValue(undefined),
    onRemoveHfToken: vi.fn().mockResolvedValue(undefined),
    onClearCatalogCache: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  render(<SettingsPage {...props} />);
  return props;
}

describe("SettingsPage", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("sends typed patches for language, theme, and system toggles", async () => {
    const user = userEvent.setup();
    const props = renderSettings();

    await user.click(screen.getByRole("button", { name: "Türkçe" }));
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({ language: "tr" });

    await user.click(screen.getByRole("button", { name: "Light" }));
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({ theme: "light" });

    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(3);
    for (const toggle of switches) {
      expect(toggle).toHaveAttribute("aria-checked", "false");
    }
    const [trayToggle, loginToggle, widgetToggle] = switches as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    await user.click(trayToggle);
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({
      minimizeToTray: true,
    });
    await user.click(loginToggle);
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({
      launchAtLogin: true,
    });
    await user.click(widgetToggle);
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({
      chatWidgetEnabled: true,
    });
  });

  it("saves a trimmed Hugging Face token, clears the field, and never echoes it", async () => {
    const user = userEvent.setup();
    const props = renderSettings();

    const input = screen.getByLabelText("Hugging Face Access Token (Optional)");
    expect(input).toHaveAttribute("type", "password");
    expect(input).toHaveAttribute("autocomplete", "off");

    const [saveToken] = screen.getAllByRole("button", { name: "Save" }) as [
      HTMLElement,
      HTMLElement,
    ];
    expect(saveToken).toBeDisabled();
    expect(
      screen.queryByRole("button", { name: "Remove" }),
    ).not.toBeInTheDocument();

    await user.type(input, "  hf_test_token  ");
    await user.click(saveToken);

    expect(props.onSaveHfToken).toHaveBeenCalledWith("hf_test_token");
    expect(input).toHaveValue("");
    expect(screen.queryByText(/hf_test_token/)).not.toBeInTheDocument();
  });

  it("offers token removal only when a token is configured", async () => {
    const user = userEvent.setup();
    const props = renderSettings({ hfTokenConfigured: true });

    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(props.onRemoveHfToken).toHaveBeenCalledTimes(1);
  });

  it("updates and resets the custom models directory", async () => {
    const user = userEvent.setup();
    const props = renderSettings({
      settings: { ...SETTINGS, modelsDir: "D:\\models" },
    });

    const dirInput = screen.getByLabelText("Model Storage & Cache");
    expect(dirInput).toHaveValue("D:\\models");

    await user.clear(dirInput);
    await user.type(dirInput, " E:\\ai ");
    const [, saveDir] = screen.getAllByRole("button", { name: "Save" }) as [
      HTMLElement,
      HTMLElement,
    ];
    await user.click(saveDir);
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({
      modelsDir: "E:\\ai",
    });

    await user.click(screen.getByRole("button", { name: "Reset Default" }));
    expect(props.onUpdateSettings).toHaveBeenLastCalledWith({ modelsDir: "" });
    expect(dirInput).toHaveValue("");
  });

  it("confirms catalog cache clearing only after the backend call resolves", async () => {
    const user = userEvent.setup();
    const props = renderSettings();

    await user.click(screen.getByRole("button", { name: "Clear Cache" }));
    expect(props.onClearCatalogCache).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("button", { name: "Cleared" }),
    ).toBeInTheDocument();
  });

  it("hides backup controls without handlers and reports real export/restore results", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <SettingsPage
        settings={SETTINGS}
        hfTokenConfigured={false}
        onUpdateSettings={vi.fn()}
        onSaveHfToken={vi.fn()}
        onRemoveHfToken={vi.fn()}
        onClearCatalogCache={vi.fn()}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Export Backup" }),
    ).not.toBeInTheDocument();
    unmount();

    const onExportBackup = vi.fn().mockResolvedValue({
      backupDir: "C:\\backups\\tarkon-2026",
      fileCount: 7,
      totalBytes: 2048,
      createdAt: "2026-12-21T10:00:00Z",
    });
    const onImportBackup = vi.fn().mockResolvedValue({
      restoredFiles: 7,
      totalBytes: 2048,
      settingsRestored: true,
      chatsRestored: 3,
      assistantsRestored: 1,
    });
    renderSettings({ onExportBackup, onImportBackup });

    await user.click(screen.getByRole("button", { name: "Export Backup" }));
    expect(
      await screen.findByText("SHA-256 verified backup created (7 files):"),
    ).toBeInTheDocument();
    expect(screen.getByText("C:\\backups\\tarkon-2026")).toBeInTheDocument();

    const restore = screen.getByRole("button", { name: "Restore Backup" });
    expect(restore).toBeDisabled();
    await user.type(
      screen.getByRole("textbox", { name: "Restore Backup" }),
      "C:\\backups\\tarkon-2026",
    );
    await user.click(restore);
    expect(onImportBackup).toHaveBeenCalledWith("C:\\backups\\tarkon-2026");
    expect(
      await screen.findByText(
        "Restore complete: 7 files (3 chats, 1 assistants).",
      ),
    ).toBeInTheDocument();
  });
});
