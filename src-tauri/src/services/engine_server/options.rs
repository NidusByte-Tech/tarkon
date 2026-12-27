//! Command line of `tarkon-cli serve`. Every value is an argument; nothing is read from
//! Tarkon's settings, so the service behaves the same on every server.

use std::path::{Path, PathBuf};
use std::time::Duration;

pub const HELP: &str = "Run one local GGUF model as a service on 127.0.0.1 (OpenAI-compatible API).

USAGE:
  tarkon-cli serve --port <N> --model <FILE> --runtime <FILE> --api-key-file <FILE> --state <DIR>

REQUIRED:
  --port <N>                 Port on 127.0.0.1 (0 picks a free one and logs it)
  --model <FILE>             GGUF model file
  --runtime <FILE>           llama-server program to use; no other place is searched
  --api-key-file <FILE>      File that holds the API key clients must send
  --state <DIR>              Private folder for temporary files

OPTIONS:
  --model-name <NAME>        Name shown to clients (default: file name of the model)
  --context <TOKENS>         Longest conversation, per answer slot (default 8192)
  --parallel <N>             Answers written at the same time (default 4)
  --gpu-layers <N>           Model layers on the GPU (default: chosen by llama-server)
  --threads <N>              Processor threads (default: chosen by llama-server)
  --prompt-cache-mib <N>     Memory for keeping earlier prompts (default 1024, 0 is off)
  --max-open-requests <N>    Requests running or waiting; more get status 429 (default 32)
  --requests-per-minute <N>  Limit for all clients together; 0 is no limit (default 0)
  --max-body-mib <N>         Largest request (default 8)
  --answer-seconds <N>       Longest time for one answer (default 600)
  --drain-seconds <N>        Time to finish running answers when stopping (default 20)

GET /health needs no key: 200 when the model is ready, 503 otherwise.";

#[derive(Debug, Clone, PartialEq)]
pub struct ServeOptions {
    pub port: u16,
    pub model: PathBuf,
    pub runtime: PathBuf,
    pub api_key_file: PathBuf,
    pub state_dir: PathBuf,
    pub model_name: String,
    /// Context of one answer slot, in tokens.
    pub context: u32,
    pub parallel: u32,
    pub gpu_layers: Option<u32>,
    pub threads: Option<u32>,
    pub prompt_cache_mib: u32,
    pub max_open_requests: usize,
    /// `0` means no limit.
    pub requests_per_minute: u32,
    pub max_body_bytes: usize,
    pub answer_timeout: Duration,
    pub drain_timeout: Duration,
    /// Longest time for a client to send its headers, and again its body. Not an argument.
    pub client_timeout: Duration,
}

impl ServeOptions {
    /// Options with the documented defaults for everything that is not required.
    pub fn new(
        port: u16,
        model: PathBuf,
        runtime: PathBuf,
        api_key_file: PathBuf,
        state_dir: PathBuf,
    ) -> Self {
        let model_name = default_model_name(&model);
        Self {
            port,
            model,
            runtime,
            api_key_file,
            state_dir,
            model_name,
            context: 8192,
            parallel: 4,
            gpu_layers: None,
            threads: None,
            prompt_cache_mib: 1024,
            max_open_requests: 32,
            requests_per_minute: 0,
            max_body_bytes: 8 * 1024 * 1024,
            answer_timeout: Duration::from_secs(600),
            drain_timeout: Duration::from_secs(20),
            client_timeout: Duration::from_secs(30),
        }
    }

    /// Parses `--name value` and `--name=value`. Unknown, repeated and incomplete arguments
    /// are errors, so a typing mistake never starts a service with other settings than asked.
    pub fn parse(args: &[String]) -> Result<Self, String> {
        let mut given = Vec::<(&str, &str)>::new();
        let mut rest = args.iter();
        while let Some(arg) = rest.next() {
            let (name, value) = match arg.split_once('=') {
                Some((name, value)) => (name, value),
                None => {
                    if !NAMES.contains(&arg.as_str()) {
                        return Err(format!("Unknown argument '{arg}'."));
                    }
                    let value = rest.next().ok_or_else(|| format!("{arg} needs a value."))?;
                    (arg.as_str(), value.as_str())
                }
            };
            if !NAMES.contains(&name) {
                return Err(format!("Unknown argument '{name}'."));
            }
            if value.is_empty() {
                return Err(format!("{name} needs a value."));
            }
            if given.iter().any(|(seen, _)| *seen == name) {
                return Err(format!("{name} is given twice."));
            }
            given.push((name, value));
        }

        let find = |name: &str| given.iter().find(|(n, _)| *n == name).map(|(_, v)| *v);
        let required = |name: &str| find(name).ok_or_else(|| format!("{name} is required."));
        let number = |name: &str, min: u32, max: u32| -> Result<Option<u32>, String> {
            find(name)
                .map(|text| {
                    text.parse::<u32>()
                        .ok()
                        .filter(|n| (min..=max).contains(n))
                        .ok_or_else(|| format!("{name} must be a number from {min} to {max}."))
                })
                .transpose()
        };

        let port = number("--port", 0, u32::from(u16::MAX))?.ok_or("--port is required.")?;
        let mut options = Self::new(
            port as u16,
            required("--model")?.into(),
            required("--runtime")?.into(),
            required("--api-key-file")?.into(),
            required("--state")?.into(),
        );
        if let Some(name) = find("--model-name") {
            options.model_name = name.to_string();
        }
        // llama-server splits an alias at commas, and the name goes into JSON and logs.
        if options.model_name.contains(',') || options.model_name.chars().any(char::is_control) {
            return Err("The model name must not contain commas or control characters; set one with --model-name.".to_string());
        }
        options.gpu_layers = number("--gpu-layers", 0, 999)?;
        options.threads = number("--threads", 1, 1024)?;
        if let Some(n) = number("--context", 512, 262_144)? {
            options.context = n;
        }
        if let Some(n) = number("--parallel", 1, 64)? {
            options.parallel = n;
        }
        if let Some(n) = number("--prompt-cache-mib", 0, 1_048_576)? {
            options.prompt_cache_mib = n;
        }
        if let Some(n) = number("--max-open-requests", 1, 1024)? {
            options.max_open_requests = n as usize;
        }
        if let Some(n) = number("--requests-per-minute", 0, 1_000_000)? {
            options.requests_per_minute = n;
        }
        if let Some(n) = number("--max-body-mib", 1, 256)? {
            options.max_body_bytes = n as usize * 1024 * 1024;
        }
        if let Some(n) = number("--answer-seconds", 1, 86_400)? {
            options.answer_timeout = Duration::from_secs(u64::from(n));
        }
        if let Some(n) = number("--drain-seconds", 0, 3600)? {
            options.drain_timeout = Duration::from_secs(u64::from(n));
        }
        Ok(options)
    }
}

const NAMES: [&str; 16] = [
    "--port",
    "--model",
    "--runtime",
    "--api-key-file",
    "--state",
    "--model-name",
    "--context",
    "--parallel",
    "--gpu-layers",
    "--threads",
    "--prompt-cache-mib",
    "--max-open-requests",
    "--requests-per-minute",
    "--max-body-mib",
    "--answer-seconds",
    "--drain-seconds",
];

fn default_model_name(model: &Path) -> String {
    model
        .file_stem()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "local".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const REQUIRED: &str =
        "--port 11435 --model /m/tiny.gguf --runtime /p/llama-server --api-key-file /s/key --state /run/x";

    fn parse(line: &str) -> Result<ServeOptions, String> {
        let args: Vec<String> = line.split_whitespace().map(str::to_string).collect();
        ServeOptions::parse(&args)
    }

    #[test]
    fn fills_in_defaults() {
        let options = parse(REQUIRED).unwrap();
        assert_eq!(options.port, 11435);
        assert_eq!(options.model_name, "tiny");
        assert_eq!(options.context, 8192);
        assert_eq!(options.gpu_layers, None);
        assert_eq!(options.requests_per_minute, 0);
    }

    #[test]
    fn accepts_both_spellings() {
        let options = parse(&format!(
            "{REQUIRED} --context=4096 --parallel 2 --gpu-layers=0 --max-body-mib 1 --model-name=chat"
        ))
        .unwrap();
        assert_eq!((options.context, options.parallel), (4096, 2));
        assert_eq!(options.gpu_layers, Some(0));
        assert_eq!(options.max_body_bytes, 1024 * 1024);
        assert_eq!(options.model_name, "chat");
    }

    #[test]
    fn rejects_mistakes() {
        for (line, expected) in [
            ("--port 1".to_string(), "--model is required"),
            (
                format!("{REQUIRED} --contxt 4096"),
                "Unknown argument '--contxt'",
            ),
            (
                format!("{REQUIRED} --contxt=4096"),
                "Unknown argument '--contxt'",
            ),
            (format!("{REQUIRED} extra"), "Unknown argument 'extra'"),
            (format!("{REQUIRED} --port 2"), "--port is given twice"),
            (format!("{REQUIRED} --context"), "--context needs a value"),
            (format!("{REQUIRED} --context="), "--context needs a value"),
            (format!("{REQUIRED} --context 100"), "from 512 to 262144"),
            (format!("{REQUIRED} --parallel 0"), "from 1 to 64"),
            (format!("{REQUIRED} --threads -1"), "from 1 to 1024"),
            (
                format!("{REQUIRED} --model-name a,b"),
                "must not contain commas",
            ),
            (REQUIRED.replace("11435", "70000"), "from 0 to 65535"),
        ] {
            let error = parse(&line).expect_err(&line);
            assert!(error.contains(expected), "{line}: {error}");
        }
    }

    #[test]
    fn help_names_every_argument() {
        for name in NAMES {
            assert!(HELP.contains(name), "{name}");
        }
    }
}
