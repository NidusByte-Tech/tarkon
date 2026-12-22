# Server Engine (`tarkon-cli serve`)

Runs one local GGUF model as a service, with no desktop session. It is made for Linux servers and
follows the draft OTAVYA component contract. It also runs on Windows, for development.

```bash
tarkon-cli serve \
  --port 11435 \
  --model /srv/models/chat.gguf \
  --runtime /opt/tarkon/runtime/llama-server \
  --api-key-file /run/secrets/api_key \
  --state /run/tarkon-engine
```

`tarkon-cli serve --help` lists the other options and their defaults.

## Behaviour

| Topic | Rule |
|---|---|
| Network | Listens on `127.0.0.1` only. Put a reverse proxy with TLS in front of it to open it to a network. It contacts no other machine |
| Endpoints | `POST /v1/chat/completions`, `POST /v1/completions`, `GET /v1/models` with the key; `GET /health` without it |
| Health | `200` with `ready` when the model can answer; otherwise `503` with `starting` or `failing`. The answer holds the status and the version, nothing else |
| Key | Read from the file at the start; at least 16 visible ASCII characters. It is never logged |
| Files | Writes only to `--state`: a temporary key between `serve` and `llama-server`, removed at the end |
| Runtime | Only the given `llama-server` is used. `LLAMA_*` environment variables are not passed on |
| Log | Standard error, one event per line: endpoint, status and duration. No prompts, answers or keys. If the model cannot be loaded, the last lines of `llama-server` are included |
| Stop | `SIGTERM` or Ctrl+C: no new connections, up to `--drain-seconds` for running answers, then exit code 0 |
| Failure | Exit code 1 with the reason when it cannot start, or when `llama-server` ends. A service manager should restart it |

When a client disconnects, the model stops writing its answer. An answer that passes
`--answer-seconds` is cut off as an error, never as a normal end.

## Memory

Each of the `--parallel` slots has the full `--context`, so both numbers multiply the memory the
model needs. `--prompt-cache-mib` is main memory used in addition.

## Limits

- One model per service. Embeddings and images are not supported yet.
- On Linux, if `serve` itself is killed (`SIGKILL`), it cannot end `llama-server`. systemd does this
  with its default `KillMode=control-group`. On Windows the system ends it.
- `--requests-per-minute` counts all clients together. Limits per person belong in the application
  or the proxy.

## Building for a server

```bash
cargo build --release --manifest-path src-tauri/Cargo.toml \
  --no-default-features --bin tarkon-cli --target x86_64-unknown-linux-musl
```

This gives one static program without WebKitGTK or OpenSSL. `llama-server` is
separate. The official Linux build (b13605) also needs `libgomp.so.1`, which a minimal Ubuntu 24.04 does
not have.
