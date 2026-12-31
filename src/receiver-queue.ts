// Each receiver owns its queue. Admission and completion are separate promises.
export class ReceiverCancelled extends Error {}
export type Outcome = 'completed' | 'failed' | 'cancelled';
export type Ticket = {accepted: Promise<boolean>; finished: Promise<Outcome>};
export type Work = (execution: Execution) => Outcome | Promise<Outcome>;
export type Limits = {concurrency: number; capacity: number; waiters: number};

export function limits(options: Partial<Limits>): Limits | undefined {
  const {concurrency = 1, capacity = 32, waiters = 32} = options;
  if (![concurrency, capacity, waiters].every(Number.isSafeInteger) ||
      concurrency < 1 || concurrency > 64 || capacity < 0 || capacity > 1024 ||
      waiters < 0 || waiters > 1024) return;
  return {concurrency, capacity, waiters};
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(accept => { resolve = accept; });
  return {promise, resolve};
}

export class Execution {
  readonly controller = new AbortController();
  readonly waiting = new Set<Job>();
  readonly accepted = deferred<boolean>();
  readonly finished = deferred<Outcome>();
  constructor(readonly run: Work, readonly queue: ReceiverQueue, readonly origin: object) {}
}
type Job = Execution;

// A queued job can make progress as soon as any one of the active slots opens.
// An active job awaiting multiple deliveries needs every one of them to finish.
function dependsOn(job: Job, caller: Job, path: Set<Job>): boolean {
  if (job === caller) return true;
  if (path.has(job)) return false;
  path.add(job);
  const result = job.queue.active.has(job)
    ? [...job.waiting].some(child => dependsOn(child, caller, path))
    : job.queue.blockedBy(caller, path);
  path.delete(job);
  return result;
}

export class ReceiverQueue {
  readonly active = new Set<Job>();
  private readonly pending: Job[] = [];
  private readonly waiting: Job[] = [];
  private closed = false;

  constructor(private readonly limits: Limits) {}

  private get full() {
    return this.active.size >= this.limits.concurrency && this.pending.length >= this.limits.capacity;
  }

  blockedBy(caller: Job, path = new Set<Job>()): boolean {
    return this.active.size >= this.limits.concurrency &&
      [...this.active].every(job => dependsOn(job, caller, path));
  }

  // Preflight the entire snapshot before reserving any slots.
  refusal(caller: Execution | undefined, waitForFinish: boolean, canWait: boolean) {
    if (this.closed || caller?.controller.signal.aborted) return 'CANCELLED';
    if (caller && (waitForFinish || this.full) && this.blockedBy(caller)) return 'CIRCULAR_WAIT';
    if (this.full && (!canWait || this.waiting.length >= this.limits.waiters)) return 'FULL';
    return undefined;
  }

  submit(origin: object, run: Work, caller?: Execution, waitForFinish = false): Ticket {
    const job = new Execution(run, this, origin);
    if (caller && (waitForFinish || this.full)) {
      caller.waiting.add(job);
      const release = () => { caller.waiting.delete(job); };
      if (waitForFinish) void job.finished.promise.then(release);
      else void job.accepted.promise.then(release);
    }
    if (this.full) this.waiting.push(job);
    else this.admit(job);
    return {accepted: job.accepted.promise, finished: job.finished.promise};
  }

  private admit(job: Job) {
    job.accepted.resolve(true);
    if (this.active.size < this.limits.concurrency) this.start(job);
    else this.pending.push(job);
  }

  private start(job: Job) {
    this.active.add(job);
    // Never call a receiver synchronously inside a sender or an input callback.
    void Promise.resolve().then(() => job.controller.signal.aborted ? 'cancelled' as const : job.run(job))
      .then(outcome => this.finish(job, outcome),
        error => this.finish(job, error instanceof ReceiverCancelled ? 'cancelled' : 'failed'));
  }

  private finish(job: Job, outcome: Outcome) {
    if (!this.active.delete(job)) return;
    job.finished.resolve(outcome);
    job.waiting.clear();
    this.drain();
  }

  private drain() {
    while (this.pending.length && this.active.size < this.limits.concurrency) {
      this.start(this.pending.shift()!);
    }
    while (this.waiting.length && !this.full) this.admit(this.waiting.shift()!);
  }

  cancelFrom(origin: object) {
    this.cancel(job => job.origin === origin);
  }

  cancelAll() {
    this.cancel(() => true);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.cancelAll();
  }

  private cancel(matches: (job: Job) => boolean) {
    const jobs = [...this.active].filter(matches);
    for (const job of jobs) this.active.delete(job);
    for (const list of [this.pending, this.waiting]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (matches(list[i]!)) jobs.push(...list.splice(i, 1));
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
