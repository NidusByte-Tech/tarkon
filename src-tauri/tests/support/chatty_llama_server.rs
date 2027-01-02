//! A stand-in for `llama-server` that writes a long log, as the real one does over time.
//! It writes before it answers, so it stops answering when nobody reads the log.
//! The name of the model file decides how else it behaves: `broken` fails to load, `endless`
//! never finishes loading, `crashing` ends at the first question, `vectors` needs `--embeddings`.
//! An answer names the model by its alias.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::time::Duration;

/// Far more than a pipe holds on any platform.
const LONG_LOG_LINES: usize = 20_000;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--version") {
        eprintln!("version: 1 (test)");
        return;
    }
    // Never outlives a failed test for long.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(60));
        std::process::exit(9);
    });
    let value = |name: &str| args[args.iter().position(|a| a == name).unwrap() + 1].clone();
    let model = value("-m");
    if model.contains("broken") {
        write_log(LONG_LOG_LINES);
        eprintln!("chatty: failed to allocate the model");
        std::process::exit(3);
    }

    if model.contains("vectors") != args.iter().any(|a| a == "--embeddings") {
        eprintln!("chatty: --embeddings is for the vectors model alone");
        std::process::exit(3);
    }

    let listener = TcpListener::bind(format!("{}:{}", value("--host"), value("--port"))).unwrap();
    for mut socket in listener.incoming().flatten() {
        let mut reader = BufReader::new(socket.try_clone().unwrap());
        let (mut first, mut length) = (String::new(), 0);
        reader.read_line(&mut first).unwrap();
        loop {
            let mut line = String::new();
            if reader.read_line(&mut line).unwrap_or(0) == 0 || line == "\r\n" {
                break;
            }
            if let Some(n) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                length = n.trim().parse().unwrap();
            }
        }
        let _ = reader.read_exact(&mut vec![0; length]);
        if model.contains("endless") {
            let _ = write!(socket, "HTTP/1.1 503 Loading\r\nContent-Length: 0\r\n\r\n");
            continue;
        }
        let body = if first.starts_with("GET /health ") {
            "{}".to_string()
        } else {
            if model.contains("crashing") {
                std::process::exit(4);
            }
            write_log(40);
            let name = format!("\"model\":\"{}\"", value("--alias"));
            if first.starts_with("POST /v1/embeddings ") {
                format!("{{{name},\"data\":[]}}")
            } else {
                format!("data: {{{name},\"choices\":[{{\"delta\":{{\"content\":\"done\"}}}}]}}\n\ndata: [DONE]\n\n")
            }
        };
        let _ = write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
    }
}

fn write_log(lines: usize) {
    for i in 0..lines {
        eprintln!("chatty: line {i} of a log that somebody has to read");
    }
}
