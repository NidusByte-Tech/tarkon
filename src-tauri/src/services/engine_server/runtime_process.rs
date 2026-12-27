//! The `llama-server` process owned by `tarkon-cli serve`.

use std::collections::VecDeque;
use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

use super::options::ServeOptions;
use crate::adapters::llama_cpp::{pick_loopback_port, LOOPBACK_HOST};
use crate::security::csprng_hex_token;

const KEPT_LOG_LINES: usize = 15;

pub(super) struct RuntimeProcess {
    child: Child,
    pub port: u16,
    /// Known only to this process and `llama-server`, so that other local users cannot go
    /// around the public port, its key and its limits.
    pub key: String,
    key_file: PathBuf,
    /// Last lines of `llama-server` while it loads, to explain a failed start. Emptied and
    /// closed once it is ready, because later lines could describe requests.
    log: Arc<Mutex<Option<VecDeque<String>>>>,
}

impl RuntimeProcess {
    pub fn start(options: &ServeOptions) -> Result<Self, String> {
        // The child runs inside the state folder, so relative paths must be resolved first.
        let here = std::env::current_dir()
            .map_err(|e| format!("The working folder cannot be read: {e}"))?;
        let state_dir = here.join(&options.state_dir);
        fs::create_dir_all(&state_dir)
            .map_err(|e| format!("The --state folder cannot be created: {e}"))?;

        let port = pick_loopback_port().map_err(|e| e.message)?;
        let key = csprng_hex_token("", 32);
        let key_file = state_dir.join("llama-server.key");
        write_private_file(&key_file, &key)
            .map_err(|e| format!("The --state folder cannot be written: {e}"))?;

        let mut command = Command::new(here.join(&options.runtime));
        command
            .args(runtime_args(
                options,
                &here.join(&options.model),
                port,
                &key_file,
            ))
            .current_dir(&state_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        // Settings come from the arguments above only.
        for (name, _) in std::env::vars_os() {
            if name.to_string_lossy().starts_with("LLAMA_") {
                command.env_remove(name);
            }
        }
        #[cfg(windows)]
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW

        let mut child = command.spawn().map_err(|e| {
            let _ = fs::remove_file(&key_file);
            format!("llama-server cannot be started: {e}")
        })?;
        #[cfg(windows)]
        if let Some(handle) = child.raw_handle() {
            crate::adapters::child_lifetime::end_with_this_process(handle);
        }

        let log = Arc::new(Mutex::new(Some(VecDeque::new())));
        if let Some(stderr) = child.stderr.take() {
            let log = Arc::clone(&log);
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut line = Vec::new();
                // Reads until the end even when nothing is kept: a full pipe would block the child.
                while matches!(reader.read_until(b'\n', &mut line).await, Ok(n) if n > 0) {
                    if let Some(lines) = log.lock().ok().as_mut().and_then(|l| l.as_mut()) {
                        if lines.len() == KEPT_LOG_LINES {
                            lines.pop_front();
                        }
                        lines.push_back(String::from_utf8_lossy(&line).trim_end().to_string());
                    }
                    line.clear();
                }
            });
        }

        Ok(Self {
            child,
            port,
            key,
            key_file,
            log,
        })
    }

    /// Resolves when `llama-server` ends by itself, with a message that explains it.
    pub async fn ended(&mut self) -> String {
        let status = match self.child.wait().await {
            Ok(status) => status.to_string(),
            Err(e) => e.to_string(),
        };
        // Lets the reader task take the last lines out of the pipe.
        tokio::time::sleep(Duration::from_millis(100)).await;
        let mut message = format!("llama-server ended ({status}).");
        if let Ok(Some(lines)) = self.log.lock().as_deref() {
            for line in lines {
                message.push_str("\n  llama-server: ");
                message.push_str(line);
            }
        }
        message
    }

    pub fn forget_log(&self) {
        if let Ok(mut log) = self.log.lock() {
            *log = None;
        }
    }

    pub async fn stop(mut self) {
        let _ = self.child.kill().await;
    }
}

impl Drop for RuntimeProcess {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.key_file);
    }
}

fn runtime_args(options: &ServeOptions, model: &Path, port: u16, key_file: &Path) -> Vec<OsString> {
    // llama-server divides the total context between the slots.
    let total_context = u64::from(options.context) * u64::from(options.parallel);
    let mut args: Vec<OsString> = vec!["-m".into(), model.into()];
    let mut add = |name: &str, value: String| {
        args.push(name.into());
        args.push(value.into());
    };
    add("--host", LOOPBACK_HOST.to_string());
    add("--port", port.to_string());
    add("--alias", options.model_name.clone());
    add("-c", total_context.to_string());
    add("-np", options.parallel.to_string());
    // llama-server's own default is 8 GiB of main memory.
    add("--cache-ram", options.prompt_cache_mib.to_string());
    if let Some(layers) = options.gpu_layers {
        add("-ngl", layers.to_string());
    }
    if let Some(threads) = options.threads {
        add("-t", threads.to_string());
    }
    args.push("--api-key-file".into());
    args.push(key_file.into());
    // No web page, no endpoint that shows other people's running requests, no downloads.
    args.extend(["--no-webui", "--no-slots", "--offline"].map(OsString::from));
    args
}

fn write_private_file(path: &Path, content: &str) -> std::io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
        _ => {}
    }
    let mut open = fs::OpenOptions::new();
    open.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        open.mode(0o600);
    }
    open.open(path)?.write_all(content.as_bytes())
}
