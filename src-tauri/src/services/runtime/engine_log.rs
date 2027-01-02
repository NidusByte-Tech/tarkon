//! Reads the log of an engine process for as long as it runs.

use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const KEPT_LINES: usize = 40;
const LONGEST_LINE: u64 = 8 * 1024;

/// An engine waits when the pipe of its log is full, and then answers no more requests. The log
/// is therefore read until the process ends, even when nothing of it is kept.
pub(crate) struct EngineLog {
    /// Last lines while the model loads, to explain a failed start. `None` once it is ready,
    /// because later lines could describe requests.
    kept: Arc<Mutex<Option<VecDeque<String>>>>,
    reader: JoinHandle<()>,
}

impl EngineLog {
    pub fn read(log: impl Read + Send + 'static) -> Self {
        let kept = Arc::new(Mutex::new(Some(VecDeque::new())));
        let lines = Arc::clone(&kept);
        let reader = std::thread::spawn(move || {
            let mut log = BufReader::new(log);
            let mut line = Vec::new();
            while matches!(
                log.by_ref().take(LONGEST_LINE).read_until(b'\n', &mut line),
                Ok(n) if n > 0
            ) {
                if let Some(lines) = lines.lock().ok().as_mut().and_then(|l| l.as_mut()) {
                    let text = String::from_utf8_lossy(&line).trim().to_string();
                    if !text.is_empty() {
                        if lines.len() == KEPT_LINES {
                            lines.pop_front();
                        }
                        lines.push_back(text);
                    }
                }
                line.clear();
            }
        });
        Self { kept, reader }
    }

    /// Drops the kept lines and keeps no more.
    pub fn forget(&self) {
        if let Ok(mut kept) = self.kept.lock() {
            *kept = None;
        }
    }

    /// The last lines of a process that has ended. Waits a moment for the reader to take them
    /// out of the pipe, but not longer: another process may still hold the pipe open.
    pub fn last_lines(&self) -> String {
        let asked = Instant::now();
        while !self.reader.is_finished() && asked.elapsed() < Duration::from_millis(300) {
            std::thread::sleep(Duration::from_millis(5));
        }
        match self.kept.lock().as_deref() {
            Ok(Some(lines)) => Vec::from_iter(lines.iter().map(String::as_str)).join("\n"),
            _ => String::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_the_last_lines() {
        let text: String = (0..1000).map(|i| format!("line {i}\r\n\n")).collect();
        let kept = EngineLog::read(std::io::Cursor::new(text)).last_lines();
        assert_eq!(kept.lines().count(), KEPT_LINES);
        assert!(kept.starts_with("line 960\n") && kept.ends_with("\nline 999"));
    }

    #[test]
    fn keeps_nothing_after_the_model_is_ready() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let mut writer = std::net::TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (reader, _) = listener.accept().unwrap();
        let log = EngineLog::read(reader);
        log.forget();
        std::io::Write::write_all(&mut writer, b"a private prompt\n").unwrap();
        drop(writer);
        assert_eq!(log.last_lines(), "");
        assert!(log.reader.is_finished());
    }
}
