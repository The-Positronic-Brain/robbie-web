//! Which change stream is wanted, which one is running, and when one may take another's place.
//!
//! Every part of the interface that listens asks for the stream. One is shared per session and
//! scope: asking again for what is already running or on its way changes nothing, and a
//! replacement takes over only once it is connected, so one that fails leaves the old one up.

/// The connection that does the reading.
pub trait Running {
    fn finished(&self) -> bool;
    fn stop(self);
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Scope {
    pub session: u64,
    spaces: Vec<String>,
}

impl Scope {
    pub fn new(session: u64, mut spaces: Vec<String>) -> Self {
        spaces.sort();
        spaces.dedup();
        Self { session, spaces }
    }
}

pub struct Shared<H> {
    attempts: u64,
    live: Option<(Scope, H)>,
    pending: Option<(Scope, u64)>,
}

impl<H> Default for Shared<H> {
    fn default() -> Self {
        Self {
            attempts: 0,
            live: None,
            pending: None,
        }
    }
}

impl<H: Running> Shared<H> {
    /// The number of the connection to make for `scope`, or `None` when none is needed.
    pub fn begin(&mut self, scope: &Scope) -> Option<u64> {
        // Another person's stream never stays up while theirs is replaced.
        if self
            .live
            .as_ref()
            .is_some_and(|(live, _)| live.session != scope.session)
        {
            self.stop_live();
        }
        if self.pending.as_ref().is_some_and(|(next, _)| next == scope) {
            return None;
        }
        if self
            .live
            .as_ref()
            .is_some_and(|(live, handle)| live == scope && !handle.finished())
        {
            // What was on its way is no longer wanted.
            self.pending = None;
            return None;
        }
        self.attempts += 1;
        self.pending = Some((scope.clone(), self.attempts));
        Some(self.attempts)
    }

    /// A connection is up. It replaces the old one if it is still the one wanted.
    pub fn install(&mut self, attempt: u64, handle: H) {
        match self.pending.take() {
            Some((scope, wanted)) if wanted == attempt => {
                self.stop_live();
                self.live = Some((scope, handle));
            }
            other => {
                self.pending = other;
                handle.stop();
            }
        }
    }

    /// A connection could not be made: the next request tries again.
    pub fn failed(&mut self, attempt: u64) {
        if self.pending.as_ref().is_some_and(|(_, n)| *n == attempt) {
            self.pending = None;
        }
    }

    pub fn stop(&mut self) {
        self.pending = None;
        self.stop_live();
    }

    fn stop_live(&mut self) {
        if let Some((_, handle)) = self.live.take() {
            handle.stop();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::rc::Rc;

    #[derive(Clone, Default)]
    struct Fake {
        stopped: Rc<Cell<bool>>,
        finished: Rc<Cell<bool>>,
    }

    impl Running for Fake {
        fn finished(&self) -> bool {
            self.finished.get()
        }
        fn stop(self) {
            self.stopped.set(true);
        }
    }

    fn scope(session: u64, spaces: &[&str]) -> Scope {
        Scope::new(session, spaces.iter().map(|s| s.to_string()).collect())
    }

    fn running(shared: &mut Shared<Fake>, wanted: &Scope) -> Fake {
        let handle = Fake::default();
        let attempt = shared.begin(wanted).expect("a connection is needed");
        shared.install(attempt, handle.clone());
        handle
    }

    #[test]
    fn one_stream_serves_every_listener_of_a_session_and_scope() {
        let mut shared = Shared::default();
        let first = shared.begin(&scope(1, &["a", "b"])).expect("needed");
        assert_eq!(shared.begin(&scope(1, &["b", "a"])), None, "on its way");
        let handle = Fake::default();
        shared.install(first, handle.clone());
        assert_eq!(shared.begin(&scope(1, &["a", "b"])), None, "running");
        assert!(!handle.stopped.get());
    }

    #[test]
    fn a_replacement_that_fails_leaves_the_old_stream_up() {
        let mut shared = Shared::default();
        let old = running(&mut shared, &scope(1, &["a"]));
        let attempt = shared.begin(&scope(1, &["a", "b"])).expect("new scope");
        assert!(!old.stopped.get());
        shared.failed(attempt);
        assert!(!old.stopped.get());
        let new = running(&mut shared, &scope(1, &["a", "b"]));
        assert!(old.stopped.get());
        assert!(!new.stopped.get());
    }

    #[test]
    fn a_stream_that_ended_is_made_again() {
        let mut shared = Shared::default();
        let old = running(&mut shared, &scope(1, &["a"]));
        old.finished.set(true);
        assert!(shared.begin(&scope(1, &["a"])).is_some());
    }

    #[test]
    fn a_stop_and_another_session_leave_nothing_behind() {
        let mut shared = Shared::default();
        let old = running(&mut shared, &scope(1, &["a"]));
        let attempt = shared.begin(&scope(2, &["a"])).expect("another session");
        assert!(old.stopped.get(), "not kept for the next person");
        shared.stop();
        let late = Fake::default();
        shared.install(attempt, late.clone());
        assert!(late.stopped.get());
    }
}
