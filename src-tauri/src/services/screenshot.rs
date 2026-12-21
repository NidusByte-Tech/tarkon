use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::domain::{AppError, ErrorCode};

const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

fn unique_temp_png_path() -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id();
    std::env::temp_dir().join(format!("tarkon-snip-{pid}-{nanos}.png"))
}

/// Captures the primary display as raw PNG bytes using native OS facilities.
/// Temporary files are removed immediately after reading.
pub fn capture_primary_screen_png() -> Result<Vec<u8>, AppError> {
    let tmp_path = unique_temp_png_path();
    let _guard = TempFileGuard(tmp_path.clone());

    capture_to_path(&tmp_path)?;

    let bytes = fs::read(&tmp_path).map_err(|e| AppError {
        code: ErrorCode::InternalError,
        message: format!("Failed to read captured screenshot file: {e}"),
        retryable: true,
        details: None,
    })?;

    if bytes.len() < PNG_MAGIC.len() || &bytes[..PNG_MAGIC.len()] != PNG_MAGIC {
        return Err(AppError {
            code: ErrorCode::InternalError,
            message: "Captured screenshot was empty or not a valid PNG image.".to_string(),
            retryable: true,
            details: None,
        });
    }

    Ok(bytes)
}

#[cfg(target_os = "windows")]
fn capture_to_path(out_path: &PathBuf) -> Result<(), AppError> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    // Enable Per-Monitor DPI Awareness v2 (fallback to SetProcessDPIAware) so
    // Screen.PrimaryScreen.Bounds reflects physical pixels on HiDPI displays.
    let ps_script = r#"
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$dpiDef = @'
using System;
using System.Runtime.InteropServices;
public static class TarkonDpi {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
}
'@
try {
    Add-Type -TypeDefinition $dpiDef -ErrorAction SilentlyContinue | Out-Null
    try {
        [void][TarkonDpi]::SetProcessDpiAwarenessContext([IntPtr](-4))
    } catch {
        [void][TarkonDpi]::SetProcessDPIAware()
    }
} catch {}
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp)
try {
    $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
    $bmp.Save($env:TARKON_SNIP_PATH, [System.Drawing.Imaging.ImageFormat]::Png)
} finally {
    $g.Dispose()
    $bmp.Dispose()
}
"#;

    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-Command",
            ps_script,
        ])
        .env("TARKON_SNIP_PATH", out_path)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to invoke Windows screen capture: {e}"),
            retryable: true,
            details: None,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError {
            code: ErrorCode::InternalError,
            message: if stderr.is_empty() {
                "Windows screen capture failed.".to_string()
            } else {
                format!("Windows screen capture failed: {stderr}")
            },
            retryable: true,
            details: None,
        });
    }

    Ok(())
}

#[cfg(target_os = "macos")]
fn capture_to_path(out_path: &PathBuf) -> Result<(), AppError> {
    let output = Command::new("screencapture")
        .args(["-x", "-m", "-t", "png"])
        .arg(out_path)
        .output()
        .map_err(|e| AppError {
            code: ErrorCode::InternalError,
            message: format!("Failed to invoke macOS screencapture: {e}"),
            retryable: true,
            details: None,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError {
            code: ErrorCode::InternalError,
            message: if stderr.is_empty() {
                "macOS screen capture failed. Check Screen Recording permissions.".to_string()
            } else {
                format!("macOS screen capture failed: {stderr}")
            },
            retryable: true,
            details: None,
        });
    }

    Ok(())
}

#[cfg(target_os = "linux")]
fn capture_to_path(out_path: &PathBuf) -> Result<(), AppError> {
    let out_str = out_path.to_string_lossy().to_string();
    let candidates: &[(&str, Vec<&str>)] = &[
        ("grim", vec![out_str.as_str()]),
        ("spectacle", vec!["-b", "-n", "-o", out_str.as_str()]),
        ("gnome-screenshot", vec!["-f", out_str.as_str()]),
        ("xfce4-screenshooter", vec!["-f", "-s", out_str.as_str()]),
        ("scrot", vec![out_str.as_str()]),
        ("import", vec!["-window", "root", out_str.as_str()]),
    ];

    for (cmd, args) in candidates {
        if let Ok(output) = Command::new(cmd).args(args).output() {
            if output.status.success() && out_path.exists() {
                return Ok(());
            }
        }
    }

    Err(AppError {
        code: ErrorCode::InternalError,
        message: "No supported Linux screenshot tool found (install grim, spectacle, gnome-screenshot, xfce4-screenshooter, scrot, or imagemagick).".to_string(),
        retryable: true,
        details: None,
    })
}

/// Encodes raw bytes to standard RFC 4648 base64 without line breaks.
pub fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);

    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }

    out
}

pub fn capture_primary_screen_data_url() -> Result<String, AppError> {
    let bytes = capture_primary_screen_png()?;
    Ok(format!("data:image/png;base64,{}", encode_base64(&bytes)))
}

#[cfg(test)]
mod tests {
    use super::encode_base64;

    #[test]
    fn encodes_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foob"), "Zm9vYg==");
        assert_eq!(encode_base64(b"fooba"), "Zm9vYmE=");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }
}
