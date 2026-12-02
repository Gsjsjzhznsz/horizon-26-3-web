//! The wasm32 stand-in for [`super::io_pool`]: the same surface (outboxes,
//! workers, adoption) the play state's connection code is written against, with
//! the pool machinery itself parked. mio has no `wasm32-unknown-unknown`
//! backend, and the patched std's sockets cannot leave the tab, so there is no
//! poll loop to run here yet: outboxes queue, [`adopt`] acknowledges the
//! session's end, and the memory-pipe path will take over this module's serve
//! loop once the browser LAN work resumes. Everything the rest of `lan`
//! touches keeps its native signature and semantics.
use super::Body;
use std::{
    sync::{
        Arc, Mutex, MutexGuard, OnceLock, PoisonError,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};
#[cfg(feature = "net-trace")]
use std::sync::atomic::AtomicI64;
use sunrise_protocol::connection::{ConnReader, ConnWriter, Socket};

/// Packets queued for one network client beyond this many bytes disconnect it
/// (identical to the native pool's budget; the hub charges against it).
pub(super) const MAX_PENDING: usize = 96 << 20;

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

/// Where an outbox's connection is.
#[derive(Clone, Copy, PartialEq, Eq, Default)]
enum At {
    /// Not on its thread yet.
    #[default]
    Coming,
    /// Served by the single parked wasm worker.
    Slot(usize),
    Closed,
}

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
    #[cfg(feature = "test-support")]
    // The framed outbox prefix and its endpoint in the complete connection stream.
    test_framed: (usize, i64),
}

// Include allocation capacity and geometric queue growth, even for empty bodies.
pub(super) fn charge(retained: usize) -> usize {
    retained.saturating_add(std::mem::size_of::<Queued>() * 2)
}

/// A pairing payload carries its own prepaid charge until the queued body is dropped.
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

/// One player's packets on their way to its (parked) network worker.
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
        // Nothing frames packets yet, so no capture is wired; the writer is kept
        // only so callers' ownership shapes stay the same.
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
        Ok(self.worker.post(|i| i.serve.push(0)))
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
        if self.worker.post(|i| i.serve.push(0)) {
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
}

/// What a network worker is told between polls.
#[derive(Default)]
struct Inbox {
    /// Connections with something in their outbox.
    serve: Vec<usize>,
    /// Pipes with bytes to read.
    read: Vec<usize>,
}

/// One network worker, as the others see it.
pub(super) struct Worker {
    inbox: Mutex<Inbox>,
    /// Its connections, to give a new one to the least busy.
    load: AtomicUsize,
}
impl Worker {
    fn new() -> Arc<Self> {
        Arc::new(Self {
            inbox: Mutex::new(Inbox::default()),
            load: AtomicUsize::new(0),
        })
    }

    /// Change the inbox: whether the worker needs waking for it (it was empty).
    fn post(&self, f: impl FnOnce(&mut Inbox)) -> bool {
        let mut inbox = self.inbox.lock().unwrap_or_else(PoisonError::into_inner);
        let empty = inbox.serve.is_empty() && inbox.read.is_empty();
        f(&mut inbox);
        empty
    }

    pub(super) fn wake(&self) {
        // The serve loop that would answer is parked; drained below so the inbox
        // cannot grow without bound while the module has no thread to drain it.
        let _ = self.inbox.lock().unwrap_or_else(PoisonError::into_inner);
    }
}

/// Serve a connection from now on, on its outbox's worker: `timeout` is how
/// long it may read nothing, or have a write wait. wasm32 has no serve loop
/// yet (no mio, no working sockets), so the session is told its connection
/// ended instead of being hung on a worker that would never answer.
pub(super) fn adopt(
    _socket: Socket,
    (_reader, _writer): (ConnReader, ConnWriter),
    outbox: Arc<Outbox>,
    mut session: Box<dyn Session>,
    _timeout: Duration,
) {
    outbox.closed();
    session.left("the browser build does not serve network connections yet".into());
    session.closed();
}
