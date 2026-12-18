//! The wasm32 stand-in for [`super::io_pool`], with the memory-pipe path served:
//! the same surface (outboxes, workers, adoption) the play state's connection
//! code is written against, now with a real serve loop for the in-process pipe —
//! the integrated server's own player. `mio` has no `wasm32-unknown-unknown`
//! backend and the patched std's sockets cannot leave the tab, so the poll-pool
//! stays out; instead every adopted pipe connection gets a serve thread of its
//! own: the pipe blocks (Condvar) on both ends, so reads wait for bytes (with a
//! sweep timeout for keep-alives), writes wait for the peer to take the
//! flow-controlled bytes, and one thread per connection keeps a connection's
//! bytes in order exactly as the native pool does. `Socket::Tcp` (the browser
//! LAN path) stays refused until that work resumes.
use super::Body;
use std::{
    io::{ErrorKind, Write as _},
    sync::{
        Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};
#[cfg(feature = "net-trace")]
use std::sync::atomic::AtomicI64;
use sunrise_protocol::connection::{ConnReader, ConnWriter, Pipe, Socket};

/// Packets queued for one network client beyond this many bytes disconnect it
/// (identical to the native pool's budget; the hub charges against it).
pub(super) const MAX_PENDING: usize = 96 << 20;

/// How often the serve thread sweeps between blocking pipe reads: keep-alives
/// due, the outbox checked. The native pool polls at the same cadence.
const SWEEP: Duration = Duration::from_millis(100);
/// A serve thread's stack: session dispatch and framing run deep per packet.
/// The game thread's floor is the established size here (the wasm heap holds
/// the stack, so this is a real allocation; one connection = one thread).
const SERVE_STACK: usize = sunrise_threads::GAME_THREAD_STACK_BYTES;

/// The play state's side of a connection (conn.rs's `PlayConn`).
pub(super) trait Session: Send {
    /// A packet arrived.
    fn packet(&mut self, id: i32, payload: Vec<u8>) -> Verdict;
    /// A packet to send of its own accord now (a keep-alive).
    fn tick(&mut self, now: Instant) -> Option<Vec<u8>>;
    /// The connection is ending, for this reason: no packet arrives after it.
    fn left(&mut self, reason: String);
    /// The connection is closed, after [`Self::left`].
    fn closed(&mut self);
}

/// What becomes of a connection after one of its packets.
pub(super) enum Verdict {
    Go,
    /// Close it now, for this reason.
    Close(String),
    /// Send this body (a disconnect) after what is queued, then close, for this reason.
    Kick(String, Vec<u8>),
}

/// How an outbox ends, after the bodies queued before.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum End {
    /// Write everything queued (a disconnect last), then close.
    Disconnect,
    /// Close now: what is queued is dropped.
    Close,
}

/// A pairing payload carries its own prepaid charge until the queued body is dropped.
pub(super) fn charge(retained: usize) -> usize {
    retained.saturating_add(std::mem::size_of::<Queued>() * 2)
}

pub(super) fn body_charge(body: &Body) -> usize {
    if body.is_prepared() {
        0
    } else {
        charge(body.retained())
    }
}

pub(super) struct Queued {
    body: Body,
    prepared: bool,
    pending: Arc<AtomicUsize>,
    cost: usize,
}
impl Drop for Queued {
    fn drop(&mut self) {
        self.pending.fetch_sub(self.cost, Ordering::Relaxed);
    }
}

/// One connection's queued sends and end, and where its thread has it.
#[derive(Default)]
struct Queue {
    bodies: Vec<Queued>,
    #[cfg(feature = "net-trace")]
    trace: Vec<i64>,
    end: Option<End>,
    at: At,
    /// Whether the worker has been told about the queue's current contents.
    listed: bool,
    #[cfg(feature = "test-support")]
    test_published: usize,
}

/// Where an outbox's connection is.
#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
enum At {
    /// Not on its thread yet.
    #[default]
    Coming,
    /// Served by its own serve thread.
    Slot(usize),
    Closed,
}

/// One player's packets on their way to their serve thread.
pub(super) struct Outbox {
    queue: Mutex<Queue>,
    /// The connection's `Droppable` sends, framed by its thread when it has room.
    droppable: OnceLock<Arc<crate::raw_payloads::droppable::Queue>>,
    /// The bytes queued and not framed yet (`PlayerSender::pending`).
    pending: Arc<AtomicUsize>,
    /// Whether [`MAX_PENDING`] applies. A client in this process (a memory
    /// connection) reads what it is sent as it comes; the reader is this process.
    capped: bool,
    worker: Arc<Worker>,
}

impl Outbox {
    /// The connection's outbox over the shared `pending` budget.
    pub(super) fn new(pending: Arc<AtomicUsize>, capped: bool) -> Result<Arc<Self>, String> {
        let worker = Worker::new();
        Ok(Arc::new(Self {
            queue: Mutex::new(Queue::default()),
            droppable: OnceLock::new(),
            pending,
            capped,
            worker,
        }))
    }

    #[cfg(feature = "net-trace")]
    pub(super) fn attach_capture(
        &self,
        _clock: Arc<AtomicI64>,
        writer: super::packet_capture::SessionWriter,
    ) {
        let _ = writer;
    }

    #[cfg(feature = "net-trace")]
    pub(super) fn take_capture(&self) -> Option<super::packet_capture::SessionWriter> {
        None
    }

    /// The packets queued and not taken by the thread yet.
    pub(super) fn queued(&self) -> usize {
        self.queue().bodies.len()
    }

    #[cfg(feature = "test-support")]
    pub(super) fn test_published(&self) -> usize {
        self.queue().test_published
    }

    #[cfg(feature = "test-support")]
    pub(super) fn test_framed_through(&self, _published: usize) -> Option<i64> {
        None
    }

    fn queue(&self) -> MutexGuard<'_, Queue> {
        self.queue.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Queue `bodies` (already counted in `pending`), then `end`. Nothing
    /// follows an end, but a close overrides a disconnect still writing.
    /// Past [`MAX_PENDING`] a capped connection closes. The thread to wake, if
    /// this is the first news it has since it last looked.
    pub(super) fn push(&self, bodies: Vec<Body>, end: Option<End>) -> Option<&Arc<Worker>> {
        match self.push_checked(bodies, end) {
            Err(()) => None,
            Ok(true) => Some(&self.worker),
            Ok(false) => None,
        }
    }

    // An accepted send may need no wake: its worker is already listed or not attached yet.
    fn push_checked(&self, bodies: Vec<Body>, end: Option<End>) -> Result<bool, ()> {
        let bodies = bodies
            .into_iter()
            .map(|body| Queued {
                cost: body_charge(&body),
                prepared: body.is_prepared(),
                body,
                pending: self.pending.clone(),
            })
            .collect::<Vec<_>>();
        let mut q = self.queue();
        match (q.at, q.end) {
            (At::Closed, _) => return Err(()),
            (_, None) => {
                #[cfg(feature = "test-support")]
                {
                    q.test_published += bodies.len();
                }
                if q.bodies.is_empty() {
                    q.bodies = bodies;
                } else {
                    q.bodies.extend(bodies);
                }
                q.end = if self.capped && self.pending.load(Ordering::Relaxed) > MAX_PENDING {
                    Some(End::Close)
                } else {
                    end
                };
            }
            (_, Some(End::Disconnect)) if end == Some(End::Close) => q.end = end,
            (_, Some(_)) => return Err(()),
        }
        if std::mem::replace(&mut q.listed, true) {
            return Ok(false);
        }
        drop(q);
        Ok(self.worker.post())
    }

    /// [`Self::push`], waking the thread at once.
    pub(super) fn send(&self, bodies: Vec<Body>, end: Option<End>) {
        self.try_send(bodies, end);
    }

    /// Whether the already reserved bodies were admitted, independently of waking a worker.
    pub(super) fn try_send(&self, bodies: Vec<Body>, end: Option<End>) -> bool {
        let Ok(wake) = self.push_checked(bodies, end) else {
            return false;
        };
        if wake {
            self.worker.wake();
        }
        true
    }

    #[cfg(any(test, feature = "test-payload-probe"))]
    pub(super) fn queued_contents(&self) -> Vec<Vec<u8>> {
        self.queue()
            .bodies
            .iter()
            .map(|b| b.body.to_vec())
            .collect()
    }

    pub(super) fn alive(&self) -> bool {
        let q = self.queue();
        !matches!(q.at, At::Closed) && q.end.is_none()
    }

    pub(super) fn publish(&self, body: Vec<u8>, cost: usize) -> bool {
        let packet = Queued {
            body: body.into(),
            cost,
            prepared: true,
            pending: self.pending.clone(),
        };
        let mut q = self.queue();
        if matches!(q.at, At::Closed) || q.end.is_some() {
            return false;
        }
        q.bodies.push(packet);
        #[cfg(feature = "test-support")]
        {
            q.test_published += 1;
        }
        self.list(q);
        true
    }

    /// Publish several pre-encoded packets (e.g. a complete payload bundle including both
    /// delimiters) under one queue lock so nothing can interleave between them.
    pub(super) fn publish_many(&self, packets: Vec<(Vec<u8>, usize)>) -> bool {
        let packets: Vec<Queued> = packets
            .into_iter()
            .map(|(body, cost)| Queued {
                body: body.into(),
                cost,
                prepared: true,
                pending: self.pending.clone(),
            })
            .collect();
        let mut q = self.queue();
        if matches!(q.at, At::Closed) || q.end.is_some() {
            return false;
        }
        #[cfg(feature = "test-support")]
        {
            q.test_published += packets.len();
        }
        if q.bodies.is_empty() {
            q.bodies = packets;
        } else {
            q.bodies.extend(packets);
        }
        self.list(q);
        true
    }

    /// Have the worker look at this outbox, if it is not listed already.
    fn list(&self, mut q: MutexGuard<'_, Queue>) {
        let At::Slot(_slot) = q.at else {
            return;
        };
        if std::mem::replace(&mut q.listed, true) {
            return;
        }
        drop(q);
        if self.worker.post() {
            self.worker.wake();
        }
    }

    /// Serve `queue`'s `Droppable` sends on this connection's thread.
    pub(super) fn attach_droppable(
        self: &Arc<Self>,
        queue: Arc<crate::raw_payloads::droppable::Queue>,
    ) {
        let this = Arc::downgrade(self);
        queue.set_wake(Box::new(move || {
            if let Some(outbox) = this.upgrade() {
                let q = outbox.queue();
                if !matches!(q.at, At::Closed) && q.end.is_none() {
                    outbox.list(q);
                }
            }
        }));
        let _ = self.droppable.set(queue);
    }

    fn attach(&self, slot: usize) {
        let mut q = self.queue();
        q.at = At::Slot(slot);
        q.listed = false;
    }

    fn closed(&self) {
        let mut q = self.queue();
        q.at = At::Closed;
        q.bodies = Vec::new();
        q.end = None;
    }

    /// Take the whole queue: the bodies to frame and write, and the queue's end.
    fn take(&self) -> (Vec<Queued>, Option<End>) {
        let mut q = self.queue();
        q.listed = false;
        (std::mem::take(&mut q.bodies), q.end)
    }

    /// A `Droppable` send to frame now, if one waits (taken and returned).
    fn pop_droppable(&self) -> Option<Vec<u8>> {
        self.droppable
            .get()
            .and_then(|queue| queue.pop(Instant::now()))
    }
}

/// A serve thread's waker: it waits on this between sweeps; pushes, publishes
/// and droppable sends raise it. (`Worker` keeps the native pool's shape: the
/// game thread collects workers from `push` and wakes them together.)
struct Wake {
    pending: Mutex<bool>,
    cv: Condvar,
}
impl Wake {
    fn signal(&self) {
        *self.pending.lock().unwrap_or_else(PoisonError::into_inner) = true;
        self.cv.notify_all();
    }
    /// Wait for a signal or the sweep: returns with the flag cleared.
    fn wait(&self, dur: Duration) {
        let mut pending = self.pending.lock().unwrap_or_else(PoisonError::into_inner);
        if !*pending {
            // wait_timeout takes the guard by value and hands it back.
            let (guard, _) = self
                .cv
                .wait_timeout(pending, dur)
                .unwrap_or_else(PoisonError::into_inner);
            let mut guard = guard;
            *guard = false;
            return;
        }
        *pending = false;
    }
}

/// What a serve thread is told between sweeps.
#[derive(Default)]
struct Inbox {
    serve: usize,
}

/// One network worker, as the others see it.
pub(super) struct Worker {
    inner: Mutex<Inbox>,
    wake: OnceLock<Arc<Wake>>,
    /// Its connections, to give a new one to the least busy.
    load: AtomicUsize,
}
impl Worker {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(Inbox::default()),
            wake: OnceLock::new(),
            load: AtomicUsize::new(0),
        })
    }

    /// Whether a wake is worth raising (nothing waited since the last drain).
    fn post(&self) -> bool {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        let empty = inner.serve == 0;
        inner.serve += 1;
        empty
    }

    fn drain(&self) {
        let mut inner = self.inner.lock().unwrap_or_else(PoisonError::into_inner);
        inner.serve = 0;
    }

    pub(super) fn wake(&self) {
        // No serve thread yet (before adopt): the inbox keeps the news, and
        // adopt's thread drains it when it starts.
        if let Some(wake) = self.wake.get() {
            wake.signal();
        }
    }
}

/// The per-connection state a serve thread walks to its end: the reason the
/// connection ended, once known (`session.left` runs once), and the kick's
/// disconnect body, written just before the shutdown.
struct Served {
    left: Option<String>,
    kick: Option<Vec<u8>>,
}
impl Served {
    fn end(&mut self, reason: impl Into<String>) {
        if self.left.is_none() {
            self.left = Some(reason.into());
        }
    }
    fn ended(&self) -> bool {
        self.left.is_some()
    }
}

/// Serve a connection from now on: for the in-process pipe, one blocking serve
/// thread per connection (its reads wait for bytes or the sweep; its writes
/// wait for the peer to take the flow-controlled bytes). A `Socket::Tcp` adopt
/// is refused: the patched std's sockets cannot leave the tab, so the browser
/// LAN path has no transport to serve yet.
pub(super) fn adopt(
    socket: Socket,
    (reader, writer): (ConnReader, ConnWriter),
    outbox: Arc<Outbox>,
    mut session: Box<dyn Session>,
    timeout: Duration,
) {
    let pipe = match socket {
        Socket::Memory(pipe) => pipe,
        Socket::Tcp(_) | Socket::WasmTcp(_) => {
            outbox.closed();
            session.left("the browser build does not serve network connections yet".into());
            session.closed();
            return;
        }
    };
    outbox.attach(0);
    let wake = Arc::new(Wake {
        pending: Mutex::new(false),
        cv: Condvar::new(),
    });
    let _ = outbox.worker.wake.set(Arc::clone(&wake));
    outbox.worker.load.fetch_add(1, Ordering::Relaxed);
    if let Err(e) = std::thread::Builder::new()
        .stack_size(SERVE_STACK)
        .spawn(move || {
            // The news pushes left before the thread existed sits in the queue
            // itself; the inbox counter is bookkeeping only.
            outbox.worker.drain();
            serve_connection(pipe, reader, writer, outbox, wake, session, timeout);
        })
    {
        // The spawn refused (no worker for the serve thread): the connection's
        // session went with the closure, so nobody serves it and the hub sees
        // the end of the stream. This should not happen (a worker spawn is the
        // same path every engine thread took); the log names it.
        log::warn!("Sunrise: could not spawn a serve thread for a pipe connection: {e}");
    }
}

/// The serve loop: the native pool's per-connection duties (read packets,
/// frame the outbox, keep-alives, closes) over a pipe that blocks on both ends.
fn serve_connection(
    mut pipe: Pipe,
    mut reader: ConnReader,
    mut writer: ConnWriter,
    outbox: Arc<Outbox>,
    wake: Arc<Wake>,
    mut session: Box<dyn Session>,
    timeout: Duration,
) {
    let _ = timeout; // the sweep bounds the waits; the pipe blocks in between
    pipe.set_nonblocking(false);
    let _ = pipe.set_read_timeout(Some(SWEEP));
    log::info!("[wasm-net] io_pool_wasm serve_connection started");
    let mut state = Served { left: None, kick: None };
    loop {
        // Outbox first: the hub queues the login reply right after adopt.
        let wrote = serve_outbox(&mut pipe, &mut writer, &outbox, &mut state);
        if state.ended() {
            break;
        }
        // Read what arrived; a packet may end the connection (a Close/Kick).
        let read_any = read_incoming(&mut pipe, &mut reader, &outbox, &mut session, &mut state);
        if state.ended() {
            break;
        }
        sweep(&mut pipe, &mut writer, &outbox, &mut session, &mut state);
        if state.ended() {
            break;
        }
        // Only sleep on wake when neither direction made progress (read_incoming already waited SWEEP).
        if !wrote && !read_any && outbox.queued() == 0 {
            wake.wait(Duration::from_millis(10));
        }
    }
    log::info!(
        "[wasm-net] io_pool_wasm serve_connection ended: {}",
        state.left.as_deref().unwrap_or("Disconnected")
    );
    // A kick's disconnect body goes out ahead of the shutdown, after what the
    // outbox still queued.
    if let Some(body) = state.kick.take() {
        serve_outbox(&mut pipe, &mut writer, &outbox, &mut state);
        let mut out = Vec::new();
        if super::conn::frame_body(&mut writer, &body, &mut out).is_ok() {
            // A write failure here keeps the kick's reason: `end` is once-guarded.
            let _ = write_failed(&mut pipe, &out, &mut state);
        }
    }
    // The client's reads see the end of the stream the moment both directions
    // close; bytes already in the channels stay readable first.
    pipe.on_ready(|| {});
    pipe.shutdown();
    outbox.closed();
    session.left(state.left.unwrap_or_else(|| "Disconnected".into()));
    session.closed();
    outbox.worker.load.fetch_sub(1, Ordering::Relaxed);
}

/// Frame and write the queued bodies (droppable sends first); the queue's end
/// closes the connection after them (a disconnect is one of the queued bodies).
fn serve_outbox(pipe: &mut Pipe, writer: &mut ConnWriter, outbox: &Arc<Outbox>, state: &mut Served) -> bool {
    let mut out = Vec::new();
    let mut wrote = false;
    if state.ended() {
        return false;
    }
    // Droppable sends go first: they are small, and late is worthless;
    // vanilla's packets keep their own order.
    while let Some(raw) = outbox.pop_droppable() {
        out.clear();
        if super::conn::frame_body(writer, &Body::from(raw), &mut out).is_err() {
            state.end("frame failed");
            return wrote;
        }
        if write_failed(pipe, &out, state) {
            return wrote;
        }
        wrote = true;
    }
    let (bodies, end) = outbox.take();
    if end == Some(End::Close) {
        state.end("Disconnected");
        return wrote;
    }
    let disconnecting = end == Some(End::Disconnect);
    for body in bodies {
        out.clear();
        if super::conn::frame_body(writer, &body.body, &mut out).is_err() {
            state.end("frame failed");
            return wrote;
        }
        if write_failed(pipe, &out, state) {
            return wrote;
        }
        wrote = true;
    }
    if disconnecting {
        state.end("Disconnected");
    }
    wrote
}

/// Write `out` to the pipe, all of it: false once written, true once the
/// connection failed (the peer closed while a write waited).
fn write_failed(pipe: &mut Pipe, mut out: &[u8], state: &mut Served) -> bool {
    while !out.is_empty() {
        match pipe.write(out) {
            Ok(0) => {
                state.end("Disconnected");
                return true;
            }
            Ok(n) => out = &out[n..],
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(_) => {
                state.end("Disconnected");
                return true;
            }
        }
    }
    false
}

/// The sweep: one keep-alive due, if the session makes one.
fn sweep(
    pipe: &mut Pipe,
    writer: &mut ConnWriter,
    outbox: &Arc<Outbox>,
    session: &mut Box<dyn Session>,
    state: &mut Served,
) {
    if state.ended() {
        return;
    }
    let Some(body) = session.tick(Instant::now()) else {
        return;
    };
    let mut out = Vec::new();
    if super::conn::frame_body(writer, &body, &mut out).is_err() {
        state.end("frame failed");
        return;
    }
    let _ = outbox;
    write_failed(pipe, &out, state);
}

/// Hand every arrived packet to the session, then pull more bytes in: `Ok(0)`
/// is the peer's end of the stream ("Disconnected"); the read's sweep timeout
/// (`TimedOut`) returns for the caller's sweep.
fn read_incoming(
    pipe: &mut Pipe,
    reader: &mut ConnReader,
    outbox: &Arc<Outbox>,
    session: &mut Box<dyn Session>,
    state: &mut Served,
) -> bool {
    let _ = outbox;
    let mut read_any = false;
    loop {
        match reader.buffered() {
            Ok(Some((id, payload))) => {
                read_any = true;
                match session.packet(id, payload) {
                    Verdict::Go => {}
                    Verdict::Close(reason) => {
                        state.end(reason);
                        return read_any;
                    }
                    Verdict::Kick(reason, body) => {
                        // The session is leaving for `reason`: say so first (the
                        // shutdown's "Disconnected" must not override it), and the
                        // disconnect body goes out just before the shutdown.
                        state.end(reason);
                        state.kick = Some(body);
                        return read_any;
                    }
                }
            }
            Ok(None) => {}
            Err(e) => {
                state.end(e.to_string());
                return read_any;
            }
        }
        match reader.read_from(pipe) {
            Ok(0) => {
                state.end("Disconnected");
                return read_any;
            }
            Ok(_) => {
                read_any = true;
            }
            Err(e) if e.kind() == ErrorKind::TimedOut || e.kind() == ErrorKind::WouldBlock => {
                return read_any;
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => {
                state.end(e.to_string());
                return read_any;
            }
        }
    }
}
