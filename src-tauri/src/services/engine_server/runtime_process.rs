//! The `llama-server` process owned by `tarkon-cli serve`.

use std::ffi::OsString;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use super::options::ServeOptions;
use crate::adapters::llama_cpp::{pick_loopback_port, LOOPBACK_HOST};
use crate::security::csprng_hex_token;
use crate::services::runtime::process::EngineProcess;

pub(super) struct RuntimeProcess {
    process: EngineProcess,
    pub port: u16,
    /// Known only to this process and `llama-server`, so that other local users cannot go
    /// around the public port, its key and its limits.
    pub key: String,
    key_file: PathBuf,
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
            .current_dir(&state_dir);
        // Settings come from the arguments above only.
        for (name, _) in std::env::vars_os() {
            if name.to_string_lossy().starts_with("LLAMA_") {
                command.env_remove(name);
            }
        }

        let process = EngineProcess::spawn(&mut command).map_err(|e| {
            let _ = fs::remove_file(&key_file);
            format!("llama-server cannot be started: {e}")
        })?;

        Ok(Self {
            process,
            port,
            key,
            key_file,
        })
    }

    /// Resolves when `llama-server` ends by itself, with a message that explains it.
    pub async fn ended(&mut self) -> String {
        let status = loop {
            match self.process.exit() {
                Some(status) => break status,
                None => tokio::time::sleep(Duration::from_millis(50)).await,
            }
        };
        let mut message = format!("llama-server ended ({status}).");
        for line in self.process.log().last_lines().lines() {
            message.push_str("\n  llama-server: ");
            message.push_str(line);
        }
        message
    }

    /// Later lines of the log could describe requests.
    pub fn forget_log(&self) {
        self.process.log().forget();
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
