//! A stand-in for `llama-server`: same arguments, endpoints and key check, no model.
//! The prompt decides how it behaves; what it saw is written to its working folder.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    std::fs::write("args.txt", args.join("\n")).unwrap();
    let value = |name: &str| args[args.iter().position(|a| a == name).unwrap() + 1].clone();
    eprintln!("fake: loading");
    if value("--alias") == "broken" {
        eprintln!("fake: out of memory");
        std::process::exit(3);
    }
    let key = std::fs::read_to_string(value("--api-key-file")).unwrap();
    let listener = TcpListener::bind(format!("{}:{}", value("--host"), value("--port"))).unwrap();
    let started = Instant::now();
    // Never outlives a failed test for long.
    std::thread::spawn(|| {
        std::thread::sleep(Duration::from_secs(60));
        std::process::exit(9);
    });
    for socket in listener.incoming().flatten() {
        let key = key.clone();
        std::thread::spawn(move || answer(socket, &key, started));
    }
}

fn answer(socket: TcpStream, key: &str, started: Instant) {
    let mut reader = BufReader::new(socket.try_clone().unwrap());
    let mut out = socket;
    let (mut head, mut length) = (String::new(), 0);
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            return;
        }
        let lower = line.to_ascii_lowercase();
        if let Some(n) = lower.strip_prefix("content-length:") {
            length = n.trim().parse().unwrap();
        }
        if line == "\r\n" {
            break;
        }
        head.push_str(&line);
    }
    if head.starts_with("GET /health ") {
        let ready = started.elapsed() > Duration::from_millis(600);
        return reply(&mut out, if ready { 200 } else { 503 }, "{}");
    }
    if !head.contains(&format!("Bearer {key}\r\n")) {
        return reply(&mut out, 401, "{}");
    }
    let mut body = vec![0; length];
    reader.read_exact(&mut body).unwrap();
    let body = String::from_utf8_lossy(&body);

    if body.contains("crash") {
        eprintln!("fake: private prompt text");
        std::process::exit(4);
    }
    if body.contains("stream") {
        write!(out, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nTransfer-Encoding: chunked\r\n\r\n").unwrap();
        // About two seconds.
        for i in 0..20 {
            let event = format!("data: {i}\n\n");
            if write!(out, "{:x}\r\n{event}\r\n", event.len()).is_err() {
                std::fs::write("cancelled.txt", "stream").unwrap();
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = write!(out, "0\r\n\r\n");
        return;
    }
    if body.contains("flood") {
        // More than the buffers between here and a client that does not read.
        let _ = write!(out, "HTTP/1.1 200 OK\r\nContent-Length: 200000000\r\n\r\n");
        while out.write_all(&[b'x'; 65536]).is_ok() {}
        std::fs::write("cancelled.txt", "flood").unwrap();
        return;
    }
    if body.contains("slow") {
        // Waits two seconds unless the caller goes away. Set on the handle that reads: on Windows
        // the clones of a socket do not share the timeout.
        let wait = Some(Duration::from_secs(2));
        reader.get_ref().set_read_timeout(wait).unwrap();
        if matches!(reader.read(&mut [0; 1]), Ok(0)) {
            std::fs::write("cancelled.txt", "slow").unwrap();
            return;
        }
    }
    reply(&mut out, 200, r#"{"answer":"done"}"#);
}

fn reply(out: &mut TcpStream, status: u16, body: &str) {
    let _ = write!(
        out,
        "HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}
