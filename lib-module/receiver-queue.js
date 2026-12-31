// Each receiver owns its queue. Admission and completion are separate promises.
export class ReceiverCancelled extends Error {
}
export function limits(options) {
    const { concurrency = 1, capacity = 32, waiters = 32 } = options;
    if (![concurrency, capacity, waiters].every(Number.isSafeInteger) ||
        concurrency < 1 || concurrency > 64 || capacity < 0 || capacity > 1024 ||
        waiters < 0 || waiters > 1024)
        return;
    return { concurrency, capacity, waiters };
}
function deferred() {
    let resolve;
    const promise = new Promise(accept => { resolve = accept; });
    return { promise, resolve };
}
export class Execution {
    constructor(run, queue, origin) {
        this.run = run;
        this.queue = queue;
        this.origin = origin;
        this.controller = new AbortController();
        this.waiting = new Set();
        this.accepted = deferred();
        this.finished = deferred();
    }
}
// A queued job can make progress as soon as any one of the active slots opens.
// An active job awaiting multiple deliveries needs every one of them to finish.
function dependsOn(job, caller, path) {
    if (job === caller)
        return true;
    if (path.has(job))
        return false;
    path.add(job);
    const result = job.queue.active.has(job)
        ? [...job.waiting].some(child => dependsOn(child, caller, path))
        : job.queue.blockedBy(caller, path);
    path.delete(job);
    return result;
}
export class ReceiverQueue {
    constructor(limits) {
        this.limits = limits;
        this.active = new Set();
        this.pending = [];
        this.waiting = [];
        this.closed = false;
    }
    get full() {
        return this.active.size >= this.limits.concurrency && this.pending.length >= this.limits.capacity;
    }
    blockedBy(caller, path = new Set()) {
        return this.active.size >= this.limits.concurrency &&
            [...this.active].every(job => dependsOn(job, caller, path));
    }
    // Preflight the entire snapshot before reserving any slots.
    refusal(caller, waitForFinish, canWait) {
        if (this.closed || caller?.controller.signal.aborted)
            return 'CANCELLED';
        if (caller && (waitForFinish || this.full) && this.blockedBy(caller))
            return 'CIRCULAR_WAIT';
        if (this.full && (!canWait || this.waiting.length >= this.limits.waiters))
            return 'FULL';
        return undefined;
    }
    submit(origin, run, caller, waitForFinish = false) {
        const job = new Execution(run, this, origin);
        if (caller && (waitForFinish || this.full)) {
            caller.waiting.add(job);
            const release = () => { caller.waiting.delete(job); };
            if (waitForFinish)
                void job.finished.promise.then(release);
            else
                void job.accepted.promise.then(release);
        }
        if (this.full)
            this.waiting.push(job);
        else
            this.admit(job);
        return { accepted: job.accepted.promise, finished: job.finished.promise };
    }
    admit(job) {
        job.accepted.resolve(true);
        if (this.active.size < this.limits.concurrency)
            this.start(job);
        else
            this.pending.push(job);
    }
    start(job) {
        this.active.add(job);
        // Never call a receiver synchronously inside a sender or an input callback.
        void Promise.resolve().then(() => job.controller.signal.aborted ? 'cancelled' : job.run(job))
            .then(outcome => this.finish(job, outcome), error => this.finish(job, error instanceof ReceiverCancelled ? 'cancelled' : 'failed'));
    }
    finish(job, outcome) {
        if (!this.active.delete(job))
            return;
        job.finished.resolve(outcome);
        job.waiting.clear();
        this.drain();
    }
    drain() {
        while (this.pending.length && this.active.size < this.limits.concurrency) {
            this.start(this.pending.shift());
        }
        while (this.waiting.length && !this.full)
            this.admit(this.waiting.shift());
    }
    cancelFrom(origin) {
        this.cancel(job => job.origin === origin);
    }
    cancelAll() {
        this.cancel(() => true);
    }
    close() {
        if (this.closed)
            return;
        this.closed = true;
        this.cancelAll();
    }
    cancel(matches) {
        const jobs = [...this.active].filter(matches);
        for (const job of jobs)
            this.active.delete(job);
        for (const list of [this.pending, this.waiting]) {
            for (let i = list.length - 1; i >= 0; i--) {
                if (matches(list[i]))
                    jobs.push(...list.splice(i, 1));
            }
        }
        // Restore FIFO invariants before abort listeners can enqueue new work.
        this.drain();
        for (const job of jobs) {
            job.accepted.resolve(false);
            job.finished.resolve('cancelled');
            job.waiting.clear();
            job.controller.abort();
        }
    }
}
