//! Native OS system integration utilities (v0.4.0):
//! - Opt-in OS login autostart (Windows HKCU Run, macOS LaunchAgents, Linux XDG Autostart)
//! - CLI `.gguf` file association argument extraction (when double-clicking a `.gguf` file)

use std::path::{Path, PathBuf};

use crate::domain::{AppError, ErrorCode};

const APP_ID: &str = "io.nidusbyte.desktop";
const APP_NAME: &str = "NidusByte";

/// Extracts the first existing `.gguf` file path passed via OS command-line arguments.
pub fn extract_gguf_arg<I, S>(args: I) -> Option<PathBuf>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    for arg in args.into_iter().skip(1) {
        let candidate = arg.as_ref().trim();
        if candidate.is_empty() || candidate.starts_with('-') {
            continue;
        }
        let path = PathBuf::from(candidate);
        let is_gguf = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.eq_ignore_ascii_case("gguf"))
            .unwrap_or(false);
        if is_gguf && path.is_file() {
            return Some(path);
        }
    }
    None
}

/// Generates an XDG Autostart `.desktop` entry for Linux.
pub fn build_linux_autostart_desktop(exe_path: &Path) -> String {
    format!(
        "[Desktop Entry]\nType=Application\nName={APP_NAME}\nComment=Local AI model discovery and management\nExec=\"{}\"\nTerminal=false\nCategories=Development;Utility;\nX-GNOME-Autostart-enabled=true\n",
        exe_path.to_string_lossy()
    )
}

/// Generates a macOS `LaunchAgents` property list (`.plist`) for login autostart.
pub fn build_macos_launch_agent_plist(exe_path: &Path) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key>\n  <string>{APP_ID}</string>\n  <key>ProgramArguments</key>\n  <array>\n    <string>{}</string>\n  </array>\n  <key>RunAtLoad</key>\n  <true/>\n</dict>\n</plist>\n",
        exe_path.to_string_lossy()
    )
}

/// Enables or disables OS login autostart for the current NidusByte executable.
pub fn set_os_autostart(enabled: bool) -> Result<(), AppError> {
    let exe_path = std::env::current_exe().map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Unable to resolve current executable path: {e}"),
        retryable: false,
        details: None,
    })?;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

        let mut cmd = Command::new("reg");
        cmd.creation_flags(CREATE_NO_WINDOW);
        if enabled {
            let quoted = format!("\"{}\"", exe_path.to_string_lossy());
            cmd.args([
                "add", RUN_KEY, "/v", APP_NAME, "/t", "REG_SZ", "/d", &quoted, "/f",
            ]);
        } else {
            cmd.args(["delete", RUN_KEY, "/v", APP_NAME, "/f"]);
        }
        let output = cmd.output().map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to update Windows autostart registry entry: {e}"),
            retryable: false,
            details: None,
        })?;
        // Note: deleting a non-existent value returns non-zero on Windows, which is safe when disabling.
        if enabled && !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to enable Windows autostart: {}", stderr.trim()),
                retryable: false,
                details: None,
            });
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        let config_dir = dirs::config_dir().ok_or_else(|| AppError {
            code: ErrorCode::InternalError,
            message: "Unable to resolve XDG config directory.".to_string(),
            retryable: false,
            details: None,
        })?;
        let autostart_dir = config_dir.join("autostart");
        let entry_path = autostart_dir.join("nidusbyte.desktop");
        if enabled {
            std::fs::create_dir_all(&autostart_dir).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to create XDG autostart directory: {e}"),
                retryable: false,
                details: None,
            })?;
            std::fs::write(&entry_path, build_linux_autostart_desktop(&exe_path)).map_err(|e| {
                AppError {
                    code: ErrorCode::InternalError,
                    message: format!("Failed to write XDG autostart entry: {e}"),
                    retryable: false,
                    details: None,
                }
            })?;
        } else if entry_path.exists() {
            let _ = std::fs::remove_file(&entry_path);
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        let home = dirs::home_dir().ok_or_else(|| AppError {
            code: ErrorCode::InternalError,
            message: "Unable to resolve macOS home directory.".to_string(),
            retryable: false,
            details: None,
        })?;
        let agents_dir = home.join("Library").join("LaunchAgents");
        let plist_path = agents_dir.join(format!("{APP_ID}.plist"));
        if enabled {
            std::fs::create_dir_all(&agents_dir).map_err(|e| AppError {
                code: ErrorCode::InternalError,
                message: format!("Failed to create LaunchAgents directory: {e}"),
                retryable: false,
                details: None,
            })?;
            std::fs::write(&plist_path, build_macos_launch_agent_plist(&exe_path)).map_err(
                |e| AppError {
                    code: ErrorCode::InternalError,
                    message: format!("Failed to write LaunchAgent plist: {e}"),
                    retryable: false,
                    details: None,
                },
            )?;
        } else if plist_path.exists() {
            let _ = std::fs::remove_file(&plist_path);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_existing_gguf_file_from_cli_args() {
        let dir = tempfile::tempdir().expect("tempdir");
        let gguf = dir.path().join("demo.gguf");
        std::fs::write(&gguf, b"GGUF").expect("write mock gguf");

        let found = extract_gguf_arg([
            "nidusbyte".to_string(),
            "--flag".to_string(),
            gguf.to_string_lossy().to_string(),
        ]);
        assert_eq!(found, Some(gguf));

        let missing = extract_gguf_arg(["nidusbyte", "not_found.gguf"]);
        assert_eq!(missing, None);
    }

    #[test]
    fn builds_valid_linux_and_macos_autostart_manifests() {
        let exe = Path::new("/usr/bin/nidusbyte");
        let desktop = build_linux_autostart_desktop(exe);
        assert!(desktop.contains("[Desktop Entry]"));
        assert!(desktop.contains("Exec=\"/usr/bin/nidusbyte\""));

        let plist = build_macos_launch_agent_plist(exe);
        assert!(plist.contains("<string>io.nidusbyte.desktop</string>"));
        assert!(plist.contains("<string>/usr/bin/nidusbyte</string>"));
    }
}
