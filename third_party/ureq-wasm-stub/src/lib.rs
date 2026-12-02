//! `ureq` 2's API surface for the wasm32 browser build. Sunrise's HTTP calls
//! (Minecraft services, realms, server packs, telemetry, mod registries) all
//! go through `ureq` 2; on wasm the TLS stack (rustls' ring backend) has no
//! compile path and no JS fetch bridge exists yet, so this stub keeps the
//! types and call shapes identical and fails every request at the transport
//! layer, offline — exactly what a browser tab without network would see.
//!
//! Only compiled for `target_arch = "wasm32"`; native builds keep upstream
//! `ureq` untouched.
#![forbid(unsafe_code)]

use std::fmt;
use std::io::Read;
use std::io;
use std::time::Duration;

/// An HTTP agent. It holds no connection pool and never talks to the network.
#[derive(Debug, Clone, Default)]
pub struct Agent {
    config: AgentConfig,
}

#[derive(Debug, Clone, Default)]
struct AgentConfig {
    _user_agent: Option<String>,
}

/// Builder for [`Agent`].
#[derive(Debug, Clone, Default)]
pub struct AgentBuilder {
    config: AgentConfig,
}

impl AgentBuilder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Overall request timeout. Accepted; every request still fails offline.
    pub fn timeout(mut self, _timeout: Duration) -> Self {
        self
    }

    /// Connect timeout. Accepted; no connection is ever attempted.
    pub fn timeout_connect(mut self, _timeout: Duration) -> Self {
        self
    }

    /// Read timeout. Accepted; nothing is ever read.
    pub fn timeout_read(mut self, _timeout: Duration) -> Self {
        self
    }

    pub fn user_agent(mut self, agent: &str) -> Self {
        self.config._user_agent = Some(agent.to_owned());
        self
    }

    /// How many redirects to follow. Accepted; there is nothing to redirect.
    pub fn redirects(mut self, _n: usize) -> Self {
        self
    }

    pub fn build(self) -> Agent {
        Agent { config: self.config }
    }
}

impl Agent {
    /// Begins a request with an explicit method.
    pub fn request(&self, method: &str, url: &str) -> Request {
        Request {
            method: method.to_owned(),
            url: url.to_owned(),
            headers: Vec::new(),
        }
    }

    pub fn get(&self, url: &str) -> Request {
        self.request("GET", url)
    }

    pub fn post(&self, url: &str) -> Request {
        self.request("POST", url)
    }

    pub fn put(&self, url: &str) -> Request {
        self.request("PUT", url)
    }

    pub fn delete(&self, url: &str) -> Request {
        self.request("DELETE", url)
    }
}

/// A request under construction. `call`/`send*` always answer a transport
/// error: the wasm build has no network backend (and no fetch bridge yet).
#[derive(Debug, Clone)]
pub struct Request {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
}

impl Request {
    /// Sets a header.
    pub fn set(mut self, name: &str, value: &str) -> Self {
        self.headers.push((name.to_owned(), value.to_owned()));
        self
    }

    /// Adds a query parameter. Accepted; the query never reaches the wire.
    pub fn query(mut self, name: &str, value: &str) -> Self {
        self.headers.push((format!("?{name}"), value.to_owned()));
        self
    }

    /// Sends the request with no body.
    pub fn call(self) -> Result<Response, Error> {
        Err(Error::Transport(transport_error(&self)))
    }

    /// Sends the request with a string body.
    pub fn send_string(self, _body: &str) -> Result<Response, Error> {
        Err(Error::Transport(transport_error(&self)))
    }

    /// Sends the request with a byte body.
    pub fn send_bytes(self, _body: &[u8]) -> Result<Response, Error> {
        Err(Error::Transport(transport_error(&self)))
    }

    /// Sends the request with any body `SendBody` accepts. Streaming readers
    /// wrap in [`ReadBody`]: a blanket `From<R: Read>` would collide with
    /// `From<&[u8]>` (`&[u8]` is a `Read`), so readers go through the
    /// newtype, as the real ureq 2.10 does.
    pub fn send(self, body: impl Into<SendBody>) -> Result<Response, Error> {
        let _ = body.into();
        Err(Error::Transport(transport_error(&self)))
    }
}

/// A request body.
pub enum SendBody {
    Bytes(Vec<u8>),
    Reader(Box<dyn Read + Send + Sync + 'static>),
}

// `dyn Read` is not `Debug`, so the reader variant prints as an opaque placeholder.
impl std::fmt::Debug for SendBody {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SendBody::Bytes(bytes) => f.debug_tuple("Bytes").field(bytes).finish(),
            SendBody::Reader(_) => f.write_str("Reader(<dyn Read>)"),
        }
    }
}

impl From<&str> for SendBody {
    fn from(value: &str) -> Self {
        SendBody::Bytes(value.as_bytes().to_vec())
    }
}

impl From<String> for SendBody {
    fn from(value: String) -> Self {
        SendBody::Bytes(value.into_bytes())
    }
}

impl From<Vec<u8>> for SendBody {
    fn from(value: Vec<u8>) -> Self {
        SendBody::Bytes(value)
    }
}

/// Wraps a streaming `Read` body for [`Request::send`].
pub struct ReadBody<R>(pub R);

impl<R: Read + Send + Sync + 'static> From<ReadBody<R>> for SendBody {
    fn from(value: ReadBody<R>) -> Self {
        SendBody::Reader(Box::new(value.0))
    }
}

/// A transport-level failure (the only kind the stub produces).
#[derive(Debug, Clone)]
pub struct Transport {
    kind: ErrorKind,
    url: String,
    message: String,
}

impl Transport {
    /// The failure's class.
    pub fn kind(&self) -> ErrorKind {
        self.kind
    }

    /// The URL the failure happened on, if any.
    pub fn url(&self) -> Option<&str> {
        Some(&self.url)
    }
}

impl fmt::Display for Transport {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {} ({})", self.kind, self.message, self.url)
    }
}

impl std::error::Error for Transport {}

/// The classes of transport failure.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    /// DNS, connect or TLS setup failed.
    ConnectionFailed,
    /// The request was never started or was cut short offline.
    Io,
}

impl fmt::Display for ErrorKind {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ErrorKind::ConnectionFailed => f.write_str("ConnectionFailed"),
            ErrorKind::Io => f.write_str("Io"),
        }
    }
}

fn transport_error(request: &Request) -> Transport {
    Transport {
        kind: ErrorKind::ConnectionFailed,
        url: request.url.clone(),
        message: format!(
            "wasm build has no network backend ({} {})",
            request.method, request.url
        ),
    }
}

/// A request's outcome: a status with its response, or a transport failure.
#[derive(Debug)]
pub enum Error {
    /// A response arrived with a non-2xx status.
    Status(u16, Response),
    /// The request failed below HTTP.
    Transport(Transport),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Status(status, _) => write!(f, "status code {status}"),
            Error::Transport(transport) => write!(f, "{transport}"),
        }
    }
}

impl std::error::Error for Error {}

/// A received response. The stub never receives one; `Error::Status` still
/// hands one to matchers, so it carries a status and empty metadata.
#[derive(Debug, Clone)]
pub struct Response {
    status: u16,
}

impl Response {
    /// The status code.
    pub fn status(&self) -> u16 {
        self.status
    }

    /// A response header, case-insensitive.
    pub fn header(&self, _name: &str) -> Option<&str> {
        None
    }

    /// The `content-type` header, `""` when absent.
    pub fn content_type(&self) -> &str {
        ""
    }

    /// The body as a string (decompressed per `content-encoding` upstream).
    pub fn into_string(self) -> Result<String, io::Error> {
        Ok(String::new())
    }

    /// The body as a reader.
    pub fn into_reader(self) -> impl Read {
        // Real ureq returns a plain reader (errors surface on read); the stub always
        // failed at transport, so callers just see an immediately-ending stream.
        io::empty()
    }
}

/// A one-shot GET on a fresh agent, as the top-level `ureq::get` offers.
pub fn get(url: &str) -> Request {
    Agent::default().get(url)
}

/// A one-shot POST on a fresh agent.
pub fn post(url: &str) -> Request {
    Agent::default().post(url)
}
