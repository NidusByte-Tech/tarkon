//! Standalone `tarkon-cli` headless terminal tool powered by the shared `tarkon_lib` Rust core.
//! Zero telemetry, zero cloud inference, strictly local-first.

use std::path::Path;
use std::process::ExitCode;

use tarkon_lib::adapters::backends::detect_available_backends;
use tarkon_lib::services::assistants::list_assistants;
use tarkon_lib::services::backup::{export_workspace_backup, import_workspace_backup};
use tarkon_lib::services::engine_server::{self, ServeOptions};
use tarkon_lib::services::gguf_inspect::inspect_gguf_file;
use tarkon_lib::services::hardware::perform_hardware_scan;
use tarkon_lib::services::models::list_installed_models;
use tarkon_lib::storage::AppStoragePaths;

const VERSION: &str = env!("CARGO_PKG_VERSION");

fn print_help() {
    println!(
        "Tarkon CLI v{VERSION} (by NidusByte) — Awaken Intelligence.

USAGE:
  tarkon-cli <COMMAND> [OPTIONS]

COMMANDS:
  scan [--json]                      Run a real local hardware capability scan
  backends [--json]                  Detect installed local inference backends (llama.cpp, MLX, ONNX)
  models [--json]                    List installed local models
  inspect <gguf-path|id> [--json]    Inspect GGUF v2/v3 binary header & metadata
  assistants [--json]                List saved Custom Assistant & LoRA profiles
  backup export [dir] [--json]       Export a SHA-256 verified workspace backup
  backup restore <dir> [--json]      Verify SHA-256 and restore a workspace backup
  serve [--help]                     Run one model as a service on 127.0.0.1
  --version, -V                      Print version information
  --help, -h                         Print this help message"
    );
}

fn format_gib(bytes: Option<u64>) -> String {
    match bytes {
        Some(b) => format!("{:.1} GiB", b as f64 / (1024.0 * 1024.0 * 1024.0)),
        None => "Unknown".to_string(),
    }
}

fn has_json_flag(args: &[String]) -> bool {
    args.iter().any(|a| a == "--json")
}

fn positional_args(args: &[String]) -> Vec<&str> {
    args.iter()
        .filter(|a| !a.starts_with('-'))
        .map(String::as_str)
        .collect()
}

fn run_serve(args: &[String]) -> Result<(), String> {
    if args.iter().any(|a| a == "--help" || a == "-h") {
        println!("{}", engine_server::HELP);
        return Ok(());
    }
    let options = ServeOptions::parse(args)?;
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .map_err(|e| e.to_string())?
        .block_on(async {
            let stop = engine_server::stop_signal().map_err(|e| e.to_string())?;
            engine_server::serve(options, stop, |_| {}).await
        })
}

fn run_cli(args: &[String]) -> Result<(), String> {
    if args.first().is_some_and(|a| a == "serve") {
        return run_serve(&args[1..]);
    }
    // Before the check for a missing command, which would print the help text instead.
    if args.iter().any(|a| a == "--version" || a == "-V") {
        println!("{VERSION}");
        return Ok(());
    }

    let json_mode = has_json_flag(args);
    let pos = positional_args(args);

    if args.iter().any(|a| a == "--help" || a == "-h") || pos.is_empty() {
        print_help();
        return Ok(());
    }
    let storage = AppStoragePaths::platform_default();
    let settings = storage.load_settings();
    let models_dir = storage.models_dir_or_override(settings.models_dir.as_deref());

    match pos[0] {
        "scan" => {
            let snap = perform_hardware_scan(models_dir.to_str());
            if json_mode {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&snap).map_err(|e| e.to_string())?
                );
            } else {
                println!("Tarkon Hardware Scan ({})", snap.captured_at);
                println!("  OS:       {} ({})", snap.os.name, snap.os.arch);
                println!(
                    "  CPU:      {} ({} physical / {} logical)",
                    snap.cpu.name.as_deref().unwrap_or("Unknown"),
                    snap.cpu
                        .physical_cores
                        .map(|n| n.to_string())
                        .unwrap_or_else(|| "?".to_string()),
                    snap.cpu
                        .logical_cores
                        .map(|n| n.to_string())
                        .unwrap_or_else(|| "?".to_string())
                );
                println!(
                    "  Memory:   {} total / {} available{}",
                    format_gib(snap.memory.total_bytes),
                    format_gib(snap.memory.available_bytes),
                    if snap.memory.is_unified_memory {
                        " (Unified)"
                    } else {
                        ""
                    }
                );
                if snap.gpus.is_empty() {
                    println!("  GPU:      None detected (CPU fallback)");
                } else {
                    for gpu in &snap.gpus {
                        println!(
                            "  GPU:      {} [{:?}] VRAM: {}",
                            gpu.name.as_deref().unwrap_or("Unknown"),
                            gpu.backend,
                            format_gib(gpu.total_vram_bytes)
                        );
                    }
                }
                println!(
                    "  Disk:     {} free at {}",
                    format_gib(snap.target_disk.available_bytes),
                    snap.target_disk.target_path
                );
                println!(
                    "  Backend:  {:?} (confidence: {:?})",
                    snap.capabilities.recommended_backend, snap.confidence
                );
            }
            Ok(())
        }
        "backends" => {
            let backends = detect_available_backends(&storage.root.join("runtimes"));
            if json_mode {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&backends).map_err(|e| e.to_string())?
                );
            } else {
                for b in &backends {
                    let status = if b.available {
                        "READY"
                    } else if b.platform_supported {
                        "MISSING"
                    } else {
                        "UNSUPPORTED"
                    };
                    println!(
                        "[{status:<11}] {:<26} formats={:?}  {}",
                        b.name,
                        b.supported_formats,
                        b.binary_path.as_deref().unwrap_or(&b.install_hint)
                    );
                }
            }
            Ok(())
        }
        "models" => {
            let models = list_installed_models(&models_dir).map_err(|e| e.message)?;
            if json_mode {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&models).map_err(|e| e.to_string())?
                );
            } else if models.is_empty() {
                println!("No local models installed in {}", models_dir.display());
            } else {
                for m in &models {
                    println!(
                        "{:<24} [{:?}] {:<8} {:>9}  {}",
                        m.id,
                        m.format,
                        m.quantization.as_deref().unwrap_or("-"),
                        format_gib(Some(m.total_size_bytes)),
                        m.repo_id
                    );
                }
            }
            Ok(())
        }
        "inspect" => {
            let Some(target) = pos.get(1) else {
                return Err("Usage: tarkon-cli inspect <gguf-path|model-id> [--json]".to_string());
            };
            let direct = Path::new(target);
            let resolved = if direct.is_file() {
                direct.to_path_buf()
            } else {
                let models = list_installed_models(&models_dir).map_err(|e| e.message)?;
                let found = models
                    .into_iter()
                    .find(|m| m.id == *target)
                    .and_then(|m| m.files.into_iter().next())
                    .ok_or_else(|| {
                        format!("No file or installed model found matching '{target}'.")
                    })?;
                Path::new(&found.local_path).to_path_buf()
            };
            let report = inspect_gguf_file(&resolved).map_err(|e| e.message)?;
            if json_mode {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?
                );
            } else {
                println!("GGUF v{} — {}", report.version, report.file_path);
                println!(
                    "  Architecture:  {}",
                    report.architecture.as_deref().unwrap_or("Unknown")
                );
                println!(
                    "  Name:          {}",
                    report.model_name.as_deref().unwrap_or("Unknown")
                );
                println!(
                    "  Context:       {}",
                    report
                        .context_length
                        .map(|n| n.to_string())
                        .unwrap_or_else(|| "Unknown".to_string())
                );
                println!(
                    "  Layers:        {} | Tensors: {} | KV entries: {}",
                    report
                        .block_count
                        .map(|n| n.to_string())
                        .unwrap_or_else(|| "?".to_string()),
                    report.tensor_count,
                    report.kv_count
                );
                println!(
                    "  Chat Template: {}",
                    if report.chat_template_present {
                        "Present"
                    } else {
                        "None"
                    }
                );
            }
            Ok(())
        }
        "assistants" => {
            let assistants = list_assistants(&storage.root);
            if json_mode {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&assistants).map_err(|e| e.to_string())?
                );
            } else if assistants.is_empty() {
                println!("No custom assistant profiles saved yet.");
            } else {
                for a in &assistants {
                    println!(
                        "{:<24} model={}  lora={}  T={:.1}",
                        a.name,
                        a.base_model_id,
                        a.lora_path.as_deref().unwrap_or("none"),
                        a.temperature
                    );
                }
            }
            Ok(())
        }
        "backup" => {
            let sub = pos.get(1).copied().unwrap_or("");
            match sub {
                "export" => {
                    let target = pos.get(2).copied();
                    let res =
                        export_workspace_backup(&storage.root, target).map_err(|e| e.message)?;
                    if json_mode {
                        println!(
                            "{}",
                            serde_json::to_string_pretty(&res).map_err(|e| e.to_string())?
                        );
                    } else {
                        println!(
                            "Exported SHA-256 verified workspace backup ({} files) to:\n  {}",
                            res.file_count, res.backup_dir
                        );
                    }
                    Ok(())
                }
                "restore" => {
                    let Some(dir) = pos.get(2) else {
                        return Err(
                            "Usage: tarkon-cli backup restore <backup-dir> [--json]".to_string()
                        );
                    };
                    let res = import_workspace_backup(&storage.root, dir).map_err(|e| e.message)?;
                    if json_mode {
                        println!(
                            "{}",
                            serde_json::to_string_pretty(&res).map_err(|e| e.to_string())?
                        );
                    } else {
                        println!(
                            "Restored {} verified files ({} chats, {} assistants).",
                            res.restored_files, res.chats_restored, res.assistants_restored
                        );
                    }
                    Ok(())
                }
                _ => Err(
                    "Usage: tarkon-cli backup <export [dir] | restore <dir>> [--json]".to_string(),
                ),
            }
        }
        other => Err(format!(
            "Unknown command '{other}'. Run `tarkon-cli --help` for available commands."
        )),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run_cli(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(msg) => {
            eprintln!("error: {msg}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_json_and_positional_args_cleanly() {
        let args = vec![
            "backup".to_string(),
            "export".to_string(),
            "--json".to_string(),
            "/tmp/out".to_string(),
        ];
        assert!(has_json_flag(&args));
        assert_eq!(positional_args(&args), vec!["backup", "export", "/tmp/out"]);
    }

    #[test]
    fn rejects_unknown_cli_command() {
        let err = run_cli(&["does-not-exist".to_string()]).expect_err("should fail");
        assert!(err.contains("Unknown command"));
    }
}
