//! `tarkon-cli serve`: one local model as a service, with no desktop session.
//!
//! - Listens on `127.0.0.1` only; a reverse proxy opens it to a network.
//! - Keeps no data. The state folder holds one temporary key file.
//! - Never logs keys, prompts or answers.
//! - Ends with an error when `llama-server` ends, so the service manager restarts both.

mod options;
mod runtime_process;

use std::convert::Infallible;
use std::fs;
use std::future::Future;
use std::io::{Read, Write};
use std::path::Path;
use std::pin::Pin;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use http_body_util::combinators::UnsyncBoxBody;
use http_body_util::{BodyExt, Full, LengthLimitError, Limited, StreamBody};
use hyper::body::{Body, Bytes, Frame, Incoming, SizeHint};
use hyper::header::{HeaderValue, AUTHORIZATION, CACHE_CONTROL, CONTENT_TYPE, RETRY_AFTER};
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::json;
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{watch, OwnedSemaphorePermit, Semaphore};
use tokio::task::JoinSet;

pub use options::{ServeOptions, HELP};
use runtime_process::RuntimeProcess;

use crate::adapters::llama_cpp::{check_health, HealthStatus, LOOPBACK_HOST};
use crate::security::constant_time_eq;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const MIN_KEY_LENGTH: usize = 16;
const MAX_CONNECTIONS: usize = 1100;
const HEALTH_CHECK_TIMEOUT: Duration = Duration::from_millis(1500);

const STARTING: u8 = 0;
const READY: u8 = 1;
const STOPPING: u8 = 2;

type BoxError = Box<dyn std::error::Error + Send + Sync>;
type ResponseBody = UnsyncBoxBody<Bytes, BoxError>;

struct Service {
    options: ServeOptions,
    key: String,
    http: reqwest::Client,
    runtime_port: u16,
    runtime_key: String,
    phase: AtomicU8,
    open_requests: Arc<Semaphore>,
    minute: Mutex<(Instant, u32)>,
}

/// Runs until `stop` resolves (a clean stop, `Ok`) or the service cannot go on (`Err`).
/// `listening` is called with the port once the service answers on it.
pub async fn serve(
    options: ServeOptions,
    stop: impl Future<Output = ()>,
    listening: impl FnOnce(u16),
) -> Result<(), String> {
    let key = read_api_key(&options.api_key_file)?;
    check_model_file(&options.model)?;
    if !options.runtime.is_file() {
        return Err("The --runtime file does not exist.".to_string());
    }
    let listener = TcpListener::bind((LOOPBACK_HOST, options.port))
        .await
        .map_err(|e| format!("Port {} cannot be used: {e}", options.port))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let http = reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let mut runtime = RuntimeProcess::start(&options)?;
    let service = Arc::new(Service {
        key,
        http,
        runtime_port: runtime.port,
        runtime_key: runtime.key.clone(),
        phase: AtomicU8::new(STARTING),
        open_requests: Arc::new(Semaphore::new(options.max_open_requests)),
        minute: Mutex::new((Instant::now(), 0)),
        options,
    });
    log(format_args!(
        "listening on {LOOPBACK_HOST}:{port}, loading the model"
    ));
    listening(port);

    let started = Instant::now();
    let (stopping, stopping_rx) = watch::channel(());
    let mut connections = JoinSet::new();
    let result = {
        let ready = wait_until_ready(&service);
        tokio::pin!(ready, stop);
        let mut loading = true;
        loop {
            tokio::select! {
                () = &mut stop => break Ok(()),
                message = runtime.ended() => break Err(message),
                () = &mut ready, if loading => {
                    loading = false;
                    runtime.forget_log();
                    service.phase.store(READY, Ordering::SeqCst);
                    log(format_args!("ready after {:.1} s", started.elapsed().as_secs_f32()));
                }
                accepted = listener.accept(), if connections.len() < MAX_CONNECTIONS => {
                    match accepted {
                        Ok((socket, _)) => {
                            connections.spawn(serve_connection(
                                socket,
                                Arc::clone(&service),
                                stopping_rx.clone(),
                            ));
                        }
                        // Out of file handles, for example. Waiting keeps this from spinning.
                        Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
                    }
                }
                Some(_) = connections.join_next(), if !connections.is_empty() => {}
            }
        }
    };

    service.phase.store(STOPPING, Ordering::SeqCst);
    drop(listener);
    let _ = stopping.send(());
    if result.is_ok() {
        log(format_args!(
            "stopping, {} open connections",
            connections.len()
        ));
        let drained = tokio::time::timeout(service.options.drain_timeout, async {
            while connections.join_next().await.is_some() {}
        })
        .await;
        if drained.is_err() {
            log(format_args!(
                "cancelled {} answers that took too long",
                connections.len()
            ));
        }
    }
    connections.shutdown().await;
    runtime.stop().await;
    if result.is_ok() {
        log(format_args!("stopped"));
    }
    result
}

/// Starts listening for `SIGTERM` and Ctrl+C at once, and returns a future that resolves on the
/// first one. Call it before `serve`: a signal that arrives earlier would end this process and
/// leave `llama-server` behind.
pub fn stop_signal() -> std::io::Result<impl Future<Output = ()>> {
    #[cfg(unix)]
    let (mut terminate, mut interrupt) = {
        use tokio::signal::unix::{signal, SignalKind};
        (
            signal(SignalKind::terminate())?,
            signal(SignalKind::interrupt())?,
        )
    };
    #[cfg(windows)]
    let (mut terminate, mut interrupt) = (
        tokio::signal::windows::ctrl_break()?,
        tokio::signal::windows::ctrl_c()?,
    );
    Ok(async move {
        tokio::select! {
            _ = terminate.recv() => {}
            _ = interrupt.recv() => {}
        }
    })
}

async fn wait_until_ready(service: &Service) {
    while check_health(&service.http, service.runtime_port).await != HealthStatus::Ready {
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

async fn serve_connection(
    socket: TcpStream,
    service: Arc<Service>,
    mut stopping: watch::Receiver<()>,
) {
    let _ = socket.set_nodelay(true);
    let client_timeout = service.options.client_timeout;
    // Headers, body, answer, and the same time again to take the end of the answer. Without
    // this limit, a client that stops reading would keep its place for ever.
    let longest = client_timeout * 3 + service.options.answer_timeout;
    // One request per connection: a proxy that reuses connections could otherwise send a
    // request just as this side closes an idle one, and a POST is not repeated safely.
    let connection = hyper::server::conn::http1::Builder::new()
        .timer(TokioTimer::new())
        .header_read_timeout(client_timeout)
        .keep_alive(false)
        .serve_connection(
            TokioIo::new(socket),
            service_fn(move |request| {
                let service = Arc::clone(&service);
                async move { Ok::<_, Infallible>(service.answer(request).await) }
            }),
        );
    let _ = tokio::time::timeout(longest, async move {
        tokio::pin!(connection);
        tokio::select! {
            _ = connection.as_mut() => return,
            _ = stopping.changed() => connection.as_mut().graceful_shutdown(),
        }
        let _ = connection.await;
    })
    .await;
}

impl Service {
    async fn answer(&self, request: Request<Incoming>) -> Response<ResponseBody> {
        if request.uri().path() == "/health" {
            return self.health(request.method()).await;
        }
        let endpoint = match request.uri().path() {
            "/v1/models" => "/v1/models",
            "/v1/chat/completions" => "/v1/chat/completions",
            "/v1/completions" => "/v1/completions",
            _ => "other",
        };
        let mut record = RequestRecord {
            endpoint,
            status: StatusCode::OK,
            started: Instant::now(),
            complete: false,
        };
        let response = match self.answer_api(request, endpoint).await {
            Ok(response) => response,
            Err(refusal) => refusal.into_response(),
        };
        record.status = response.status();
        response.map(|body| RecordedBody { body, record }.boxed_unsync())
    }

    async fn health(&self, method: &Method) -> Response<ResponseBody> {
        if method != Method::GET {
            return Refusal::method().into_response();
        }
        let status = match self.phase.load(Ordering::SeqCst) {
            STARTING => "starting",
            READY => {
                let check = check_health(&self.http, self.runtime_port);
                match tokio::time::timeout(HEALTH_CHECK_TIMEOUT, check).await {
                    Ok(HealthStatus::Ready) => "ready",
                    _ => "failing",
                }
            }
            _ => "failing",
        };
        let code = if status == "ready" {
            StatusCode::OK
        } else {
            StatusCode::SERVICE_UNAVAILABLE
        };
        json_response(code, json!({ "status": status, "version": VERSION }))
    }

    async fn answer_api(
        &self,
        request: Request<Incoming>,
        endpoint: &'static str,
    ) -> Result<Response<ResponseBody>, Refusal> {
        if !self.key_matches(request.headers().get(AUTHORIZATION)) {
            return Err(Refusal::new(
                StatusCode::UNAUTHORIZED,
                "invalid_api_key",
                "A valid API key is required.",
            ));
        }
        let expected = match endpoint {
            "other" => {
                return Err(Refusal::new(
                    StatusCode::NOT_FOUND,
                    "not_found",
                    "There is no such endpoint.",
                ))
            }
            "/v1/models" => Method::GET,
            _ => Method::POST,
        };
        if request.method() != expected {
            return Err(Refusal::method());
        }
        if self.phase.load(Ordering::SeqCst) != READY {
            return Err(Refusal::new(
                StatusCode::SERVICE_UNAVAILABLE,
                "not_ready",
                "The model is not ready.",
            ));
        }
        self.count_request()?;
        if endpoint == "/v1/models" {
            return Ok(json_response(
                StatusCode::OK,
                json!({
                    "object": "list",
                    "data": [{
                        "id": self.options.model_name,
                        "object": "model",
                        "created": 0,
                        "owned_by": "tarkon"
                    }]
                }),
            ));
        }
        let permit = Arc::clone(&self.open_requests)
            .try_acquire_owned()
            .map_err(|_| Refusal::busy("Too many requests are waiting."))?;
        let body = self.read_body(request.into_body()).await?;
        self.forward(endpoint, body, permit).await
    }

    fn key_matches(&self, header: Option<&HeaderValue>) -> bool {
        let Some((scheme, key)) = header
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.split_once(' '))
        else {
            return false;
        };
        scheme.eq_ignore_ascii_case("bearer")
            && constant_time_eq(key.trim().as_bytes(), self.key.as_bytes())
    }

    fn count_request(&self) -> Result<(), Refusal> {
        let limit = self.options.requests_per_minute;
        if limit == 0 {
            return Ok(());
        }
        let mut minute = self.minute.lock().unwrap_or_else(|e| e.into_inner());
        if minute.0.elapsed() >= Duration::from_secs(60) {
            *minute = (Instant::now(), 0);
        }
        if minute.1 >= limit {
            return Err(Refusal::busy("Too many requests in this minute."));
        }
        minute.1 += 1;
        Ok(())
    }

    async fn read_body(&self, body: Incoming) -> Result<Bytes, Refusal> {
        let too_large = || {
            Refusal::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "request_too_large",
                "The request is too large.",
            )
        };
        let limit = self.options.max_body_bytes;
        // Refuses by the announced length before a client is asked to send the rest.
        if body.size_hint().lower() > limit as u64 {
            return Err(too_large());
        }
        let read = Limited::new(body, limit).collect();
        match tokio::time::timeout(self.options.client_timeout, read).await {
            Ok(Ok(collected)) => Ok(collected.to_bytes()),
            Ok(Err(e)) if e.is::<LengthLimitError>() => Err(too_large()),
            Ok(Err(_)) => Err(Refusal::new(
                StatusCode::BAD_REQUEST,
                "bad_request",
                "The request could not be read.",
            )),
            Err(_) => Err(Refusal::new(
                StatusCode::REQUEST_TIMEOUT,
                "request_timeout",
                "The request took too long to arrive.",
            )),
        }
    }

    /// Sends the request to `llama-server` and passes the answer on as it is written.
    /// If the client goes away, hyper drops this future or the body. That closes the inner
    /// connection, and `llama-server` stops writing the answer.
    async fn forward(
        &self,
        endpoint: &str,
        body: Bytes,
        permit: OwnedSemaphorePermit,
    ) -> Result<Response<ResponseBody>, Refusal> {
        let deadline = tokio::time::Instant::now() + self.options.answer_timeout;
        let sending = self
            .http
            .post(format!(
                "http://{LOOPBACK_HOST}:{}{endpoint}",
                self.runtime_port
            ))
            .bearer_auth(&self.runtime_key)
            .header(CONTENT_TYPE, "application/json")
            .body(body)
            .send();
        let answer = match tokio::time::timeout_at(deadline, sending).await {
            Ok(Ok(answer)) => answer,
            Ok(Err(_)) => {
                return Err(Refusal::new(
                    StatusCode::BAD_GATEWAY,
                    "engine_unavailable",
                    "The model did not answer.",
                ))
            }
            Err(_) => {
                return Err(Refusal::new(
                    StatusCode::GATEWAY_TIMEOUT,
                    "answer_timeout",
                    "The answer took too long.",
                ))
            }
        };

        let mut response = Response::builder()
            .status(answer.status())
            .header(CACHE_CONTROL, "no-store");
        if let Some(content_type) = answer.headers().get(CONTENT_TYPE) {
            response = response.header(CONTENT_TYPE, content_type);
        }
        let mut chunks = Box::pin(answer.bytes_stream());
        let mut timeout = Box::pin(tokio::time::sleep_until(deadline));
        let stream = futures_util::stream::poll_fn(move |cx| {
            // Held until the whole answer is sent.
            let _ = &permit;
            if timeout.as_mut().poll(cx).is_ready() {
                // An error, not an end: the client must not take a cut answer for a whole one.
                return Poll::Ready(Some(Err(BoxError::from("answer timeout"))));
            }
            chunks
                .poll_next_unpin(cx)
                .map(|next| next.map(|chunk| chunk.map(Frame::data).map_err(BoxError::from)))
        });
        Ok(response
            .body(StreamBody::new(stream).boxed_unsync())
            .expect("status and headers come from a valid response"))
    }
}

/// A request that is answered here instead of by the model, in OpenAI's error format.
struct Refusal {
    status: StatusCode,
    code: &'static str,
    message: &'static str,
}

impl Refusal {
    fn new(status: StatusCode, code: &'static str, message: &'static str) -> Self {
        Self {
            status,
            code,
            message,
        }
    }

    fn method() -> Self {
        Self::new(
            StatusCode::METHOD_NOT_ALLOWED,
            "method_not_allowed",
            "This method is not allowed here.",
        )
    }

    fn busy(message: &'static str) -> Self {
        Self::new(StatusCode::TOO_MANY_REQUESTS, "busy", message)
    }

    fn into_response(self) -> Response<ResponseBody> {
        let kind = if self.status.is_client_error() {
            "invalid_request_error"
        } else {
            "server_error"
        };
        let mut response = json_response(
            self.status,
            json!({ "error": { "message": self.message, "type": kind, "code": self.code } }),
        );
        if matches!(
            self.status,
            StatusCode::TOO_MANY_REQUESTS | StatusCode::SERVICE_UNAVAILABLE
        ) {
            response
                .headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from_static("5"));
        }
        response
    }
}

/// Writes one log line when it is dropped: after the last byte, or when the client has gone.
struct RequestRecord {
    endpoint: &'static str,
    status: StatusCode,
    started: Instant,
    complete: bool,
}

impl Drop for RequestRecord {
    fn drop(&mut self) {
        log(format_args!(
            "request {} {} {} ms{}",
            self.endpoint,
            self.status.as_u16(),
            self.started.elapsed().as_millis(),
            if self.complete { "" } else { ", not finished" }
        ));
    }
}

struct RecordedBody {
    body: ResponseBody,
    record: RequestRecord,
}

impl Body for RecordedBody {
    type Data = Bytes;
    type Error = BoxError;

    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<Result<Frame<Bytes>, BoxError>>> {
        let next = Pin::new(&mut self.body).poll_frame(cx);
        if matches!(next, Poll::Ready(None)) || self.body.is_end_stream() {
            self.record.complete = true;
        }
        next
    }

    fn is_end_stream(&self) -> bool {
        self.body.is_end_stream()
    }

    fn size_hint(&self) -> SizeHint {
        self.body.size_hint()
    }
}

fn json_response(status: StatusCode, value: serde_json::Value) -> Response<ResponseBody> {
    let body = Full::new(Bytes::from(value.to_string()))
        .map_err(|never| match never {})
        .boxed_unsync();
    let mut response = Response::new(body);
    *response.status_mut() = status;
    response
        .headers_mut()
        .insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    response
}

fn read_api_key(path: &Path) -> Result<String, String> {
    let text =
        fs::read_to_string(path).map_err(|e| format!("The --api-key-file cannot be read: {e}"))?;
    let key = text.trim();
    if key.len() < MIN_KEY_LENGTH || !key.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(format!(
            "The --api-key-file must hold one key of at least {MIN_KEY_LENGTH} visible ASCII characters."
        ));
    }
    Ok(key.to_string())
}

fn check_model_file(path: &Path) -> Result<(), String> {
    let mut magic = [0u8; 4];
    fs::File::open(path)
        .and_then(|mut file| file.read_exact(&mut magic))
        .map_err(|e| format!("The --model file cannot be read: {e}"))?;
    if &magic != b"GGUF" {
        return Err("The --model file is not a GGUF model.".to_string());
    }
    Ok(())
}

/// One event per line on standard error. A closed log must not end the service.
fn log(event: std::fmt::Arguments<'_>) {
    let _ = writeln!(std::io::stderr(), "tarkon-serve: {event}");
}
