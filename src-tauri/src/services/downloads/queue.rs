//! Download queue: runs at most N downloads at once in first-in-first-out order, lets a
//! waiting job be moved to the front, and shares an optional global speed limit between the
//! downloads that are running.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Duration;

/// Smallest and largest number of simultaneous downloads the user can choose.
pub const MIN_CONCURRENT_DOWNLOADS: usize = 1;
pub const MAX_CONCURRENT_DOWNLOADS: usize = 4;

#[derive(Default)]
struct QueueState {
    waiting: VecDeque<String>,
    active: usize,
}

pub struct DownloadQueue {
    state: Mutex<QueueState>,
    wake: tokio::sync::Notify,
    max_concurrent: AtomicUsize,
    /// Bytes per second across all running downloads; 0 means unlimited.
    speed_limit_bps: AtomicU64,
}

/// Held by a running download; dropping it frees the slot for the next waiting job.
pub struct DownloadSlot<'a> {
    queue: &'a DownloadQueue,
}

impl Drop for DownloadSlot<'_> {
    fn drop(&mut self) {
        if let Ok(mut state) = self.queue.state.lock() {
            state.active = state.active.saturating_sub(1);
        }
        self.queue.wake.notify_waiters();
    }
}

impl DownloadQueue {
    pub fn new(max_concurrent: usize, speed_limit_bps: u64) -> Self {
        Self {
            state: Mutex::new(QueueState::default()),
            wake: tokio::sync::Notify::new(),
            max_concurrent: AtomicUsize::new(clamp_concurrency(max_concurrent)),
            speed_limit_bps: AtomicU64::new(speed_limit_bps),
        }
    }

    /// Applies new limits; waiting jobs start at once if more slots became available.
    pub fn set_limits(&self, max_concurrent: usize, speed_limit_bps: u64) {
        self.max_concurrent
            .store(clamp_concurrency(max_concurrent), Ordering::SeqCst);
        self.speed_limit_bps
            .store(speed_limit_bps, Ordering::SeqCst);
        self.wake.notify_waiters();
    }

    /// Moves a waiting job to the front of the queue. False if it is not waiting.
    pub fn prioritize(&self, job_id: &str) -> bool {
        let Ok(mut state) = self.state.lock() else {
            return false;
        };
        let Some(position) = state.waiting.iter().position(|id| id == job_id) else {
            return false;
        };
        if let Some(id) = state.waiting.remove(position) {
            state.waiting.push_front(id);
        }
        drop(state);
        self.wake.notify_waiters();
        true
    }

    /// Job ids still waiting for a slot, in the order they will start.
    pub fn waiting_ids(&self) -> Vec<String> {
        self.state
            .lock()
            .map(|state| state.waiting.iter().cloned().collect())
            .unwrap_or_default()
    }

    fn enqueue(&self, job_id: &str) {
        if let Ok(mut state) = self.state.lock() {
            if !state.waiting.iter().any(|id| id == job_id) {
                state.waiting.push_back(job_id.to_string());
            }
        }
    }

    fn remove(&self, job_id: &str) {
        if let Ok(mut state) = self.state.lock() {
            state.waiting.retain(|id| id != job_id);
        }
        self.wake.notify_waiters();
    }

    /// Takes a slot if `job_id` is at the front of the queue and one is free.
    fn try_start(&self, job_id: &str) -> Option<DownloadSlot<'_>> {
        let mut state = self.state.lock().ok()?;
        let is_next = state.waiting.front().is_some_and(|id| id == job_id);
        if is_next && state.active < self.max_concurrent.load(Ordering::SeqCst) {
            state.waiting.pop_front();
            state.active += 1;
            drop(state);
            // Let the job behind this one check whether another slot is free.
            self.wake.notify_waiters();
            return Some(DownloadSlot { queue: self });
        }
        None
    }

    /// Waits for this job's turn. Returns `None` if `should_abort` turns true first (the job
    /// was paused or cancelled while it waited).
    pub async fn wait_for_slot<F>(&self, job_id: &str, should_abort: F) -> Option<DownloadSlot<'_>>
    where
        F: Fn() -> bool,
    {
        self.enqueue(job_id);
        loop {
            if should_abort() {
                self.remove(job_id);
                return None;
            }
            if let Some(slot) = self.try_start(job_id) {
                return Some(slot);
            }
            // The timeout bounds how long a pause or cancel of a waiting job takes to notice.
            let _ = tokio::time::timeout(Duration::from_millis(200), self.wake.notified()).await;
        }
    }

    /// How long a download that has received `session_bytes` in `elapsed` must sleep to stay
    /// within its share of the global speed limit. `None` when no limit is set.
    pub fn throttle_delay(&self, session_bytes: u64, elapsed: Duration) -> Option<Duration> {
        let limit = self.speed_limit_bps.load(Ordering::SeqCst);
        if limit == 0 {
            return None;
        }
        let active = self.state.lock().map(|s| s.active).unwrap_or(1).max(1) as u64;
        let share = (limit / active).max(1);
        let expected = Duration::from_secs_f64(session_bytes as f64 / share as f64);
        let behind = expected.checked_sub(elapsed)?;
        (!behind.is_zero()).then(|| behind.min(Duration::from_millis(500)))
    }
}

fn clamp_concurrency(value: usize) -> usize {
    value.clamp(MIN_CONCURRENT_DOWNLOADS, MAX_CONCURRENT_DOWNLOADS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn runs_jobs_in_order_up_to_the_limit_and_honours_prioritize() {
        let queue = DownloadQueue::new(1, 0);
        let first = queue.wait_for_slot("a", || false).await.expect("slot");

        // b, c and d queue up behind the running job.
        for id in ["b", "c", "d"] {
            queue.enqueue(id);
        }
        assert!(queue.try_start("b").is_none(), "limit of one is respected");
        assert!(queue.prioritize("d"));
        assert!(!queue.prioritize("a"), "a running job is not waiting");
        assert_eq!(queue.waiting_ids(), ["d", "b", "c"]);

        drop(first);
        assert!(queue.try_start("b").is_none(), "d was moved ahead of b");
        let d = queue.try_start("d").expect("d starts next");

        // Raising the limit lets the next job start while d is still running.
        queue.set_limits(2, 0);
        let b = queue.try_start("b").expect("b starts under the new limit");
        assert!(queue.try_start("c").is_none());
        drop(d);
        drop(b);
        assert!(queue.try_start("c").is_some());
    }

    #[tokio::test]
    async fn a_paused_or_cancelled_job_leaves_the_queue() {
        let queue = DownloadQueue::new(1, 0);
        let _running = queue.wait_for_slot("a", || false).await.expect("slot");
        assert!(queue.wait_for_slot("b", || true).await.is_none());
        assert!(queue.waiting_ids().is_empty());
    }

    #[test]
    fn speed_limit_is_shared_and_out_of_range_concurrency_is_clamped() {
        let unlimited = DownloadQueue::new(99, 0);
        assert_eq!(unlimited.max_concurrent.load(Ordering::SeqCst), 4);
        assert_eq!(unlimited.throttle_delay(10_000_000, Duration::ZERO), None);

        let limited = DownloadQueue::new(0, 1_000_000);
        assert_eq!(limited.max_concurrent.load(Ordering::SeqCst), 1);
        // 250 kB at 1 MB/s should have taken 250 ms; 100 ms have passed.
        assert_eq!(
            limited.throttle_delay(250_000, Duration::from_millis(100)),
            Some(Duration::from_millis(150))
        );
        // Already slower than the limit: no extra delay.
        assert_eq!(
            limited.throttle_delay(250_000, Duration::from_secs(1)),
            None
        );
        // Two running downloads each get half of the limit.
        limited.state.lock().expect("state").active = 2;
        assert_eq!(
            limited.throttle_delay(250_000, Duration::from_millis(100)),
            Some(Duration::from_millis(400))
        );
    }
}
