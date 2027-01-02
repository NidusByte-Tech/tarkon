//! One engine process, as the desktop application and `tarkon-cli serve` both run it.

use std::io;
use std::process::{Child, Command, Stdio};

use super::engine_log::EngineLog;

/// Owns the process: it ends when this value is dropped, and on Windows also when Tarkon
/// crashes. Only the owned process is ever ended, never one found by its id.
pub(crate) struct EngineProcess {
    child: Child,
    log: EngineLog,
}

impl EngineProcess {
    pub fn spawn(command: &mut Command) -> io::Result<Self> {
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let mut child = command.spawn()?;
        #[cfg(windows)]
        {
            use std::os::windows::io::AsRawHandle;
            crate::adapters::child_lifetime::end_with_this_process(child.as_raw_handle());
        }
        let log = match child.stderr.take() {
            Some(stderr) => EngineLog::read(stderr),
            None => EngineLog::read(io::empty()),
        };
        Ok(Self { child, log })
    }

    /// How the process ended, or `None` while it runs. Never waits.
    pub fn exit(&mut self) -> Option<String> {
        match self.child.try_wait() {
            Ok(None) => None,
            Ok(Some(status)) => Some(status.to_string()),
            Err(e) => Some(e.to_string()),
        }
    }

    pub fn log(&self) -> &EngineLog {
        &self.log
    }
}

impl Drop for EngineProcess {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
