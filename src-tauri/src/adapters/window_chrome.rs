//! Native window chrome adjustments for the frameless main window.

/// Gives the frameless main window Windows 11 rounded corners without a visible border.
///
/// The window is created with `"shadow": false` because a fixed-size (`resizable: false`)
/// undecorated window that keeps the system shadow also keeps a visible white system frame
/// on its left, right and bottom edges. Without the system frame the corners are square, so
/// they are requested from the compositor here. No-op on other platforms; on Windows
/// versions before Windows 11 build 22000 the calls fail and the window stays square.
pub fn apply_frameless_chrome(window: &tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    {
        use std::ffi::c_void;

        /// `DWMWA_WINDOW_CORNER_PREFERENCE` from `dwmapi.h`.
        const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
        /// `DWMWCP_ROUND`: round the window corners.
        const DWMWCP_ROUND: u32 = 2;
        /// `DWMWA_BORDER_COLOR` from `dwmapi.h`.
        const DWMWA_BORDER_COLOR: u32 = 34;
        /// `DWMWA_COLOR_NONE`: tells the compositor not to draw a border at all.
        const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;

        #[link(name = "dwmapi")]
        extern "system" {
            fn DwmSetWindowAttribute(
                hwnd: *mut c_void,
                attribute: u32,
                value: *const c_void,
                value_size: u32,
            ) -> i32;
        }

        let Ok(hwnd) = window.hwnd() else {
            return;
        };
        for (attribute, value) in [
            (DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND),
            (DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE),
        ] {
            // SAFETY: `hwnd` is the live handle of `window`, which is borrowed for the
            // duration of the call; `value` is a `u32` that outlives the call and
            // `value_size` is its exact size, as both attributes require. A failing HRESULT
            // (unsupported Windows version) leaves the window unchanged, so it is ignored.
            unsafe {
                let _ = DwmSetWindowAttribute(
                    hwnd.0,
                    attribute,
                    std::ptr::from_ref(&value).cast(),
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = window;
    }
}
