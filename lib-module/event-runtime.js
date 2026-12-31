import { error, functions, invoke, resolve, success, symbols } from './providers.js';
import { TargetIndex } from './target-index.js';
import { limits, ReceiverQueue } from './receiver-queue.js';
export const EVENTS_PORT = Symbol.for('@kubohiroya/turbowarp-events/events/v1');
/** Install once per VM. Independent bundles discover the same service via EVENTS_PORT. */
export function installEvents(host) {
    if (Reflect.has(host, EVENTS_PORT))
        throw new Error('Event provider already installed');
    const targets = new TargetIndex(host);
    const entries = new Set();
    const targeted = new Map();
    let targetedProvider = symbols(host);
    const bindings = new Set();
    const ports = new Map();
    const observers = new Set();
    let contexts = new WeakMap();
    let pending = false;
    // Coalesce invalidations; observers cannot re-enter a partially changed registry.
    function changed() {
        if (pending || !observers.size)
            return;
        pending = true;
        void Promise.resolve().then(() => {
            pending = false;
            for (const listener of [...observers]) {
                if (!observers.has(listener))
                    continue;
                try {
                    listener();
                }
                catch { /* An observer cannot break delivery. */ }
            }
        });
    }
    let sequence = 0;
    let registrationEpoch = 0;
    let disposed = false;
    let resetting = false;
    function checkProvider() {
        // Cached ports may outlive the VM's link to this service. Local sends still work.
        const current = Reflect.get(host, EVENTS_PORT) === events ? symbols(host) : undefined;
        if (current === targetedProvider)
            return;
        targetedProvider = current;
        changed();
        // Preserve host callbacks, but never replay old work under a new authority.
        for (const bySymbol of targeted.values()) {
            for (const hats of bySymbol.values()) {
                for (const entry of hats.values())
                    entry.queue.cancelAll();
            }
        }
    }
    function forTarget(owner) {
        const existing = ports.get(owner);
        if (existing)
            return existing;
        const owned = new Set();
        const outgoing = new Map();
        const live = () => !disposed && !resetting && ports.get(owner) === port && targets.has(owner);
        function lookup(input) {
            checkProvider();
            return live() ? resolve(host, targets, owner, input) : error('NO_TARGET');
        }
        function remove(entry) {
            if (!owned.delete(entry))
                return false;
            entries.delete(entry);
            const { kind, symbolId, receiverId } = entry.info;
            if (kind === 'targeted') {
                const bySymbol = targeted.get(owner);
                const hats = bySymbol.get(symbolId);
                hats.delete(receiverId);
                if (!hats.size)
                    bySymbol.delete(symbolId);
                if (!bySymbol.size)
                    targeted.delete(owner);
            }
            entry.queue.close();
            changed();
            return true;
        }
        function register(symbolId, receiverId, kind, options, handle) {
            const settings = limits(options);
            if (!settings)
                return error('INVALID_LIMIT');
            const info = Object.freeze({ symbolId, ownerId: owner.id, receiverId, kind });
            const entry = { owner, info, queue: new ReceiverQueue(settings), handle };
            if (kind === 'targeted') {
                const bySymbol = targeted.get(owner) ?? new Map();
                const hats = bySymbol.get(symbolId) ?? new Map();
                if (hats.has(receiverId))
                    return error('DUPLICATE');
                hats.set(receiverId, entry);
                bySymbol.set(symbolId, hats);
                targeted.set(owner, bySymbol);
            }
            owned.add(entry);
            entries.add(entry);
            changed();
            return success(entry);
        }
        function matches(entry, symbolId) {
            if (entry.info.symbolId !== symbolId)
                return false;
            const resolved = resolve(host, targets, entry.owner, { symbolId });
            return resolved.ok && resolved.value === symbolId;
        }
        function candidates(id, target) {
            if (target) {
                // dispatch validated target visibility once for this entire bucket.
                const hats = targeted.get(target)?.get(id);
                return hats ? Array.from(hats.values()) : [];
            }
            return [...entries].filter(entry => entry.info.kind !== 'targeted' && matches(entry, id));
        }
        function work(entry, deliveryId, data) {
            return (job) => {
                const symbolId = entry.info.symbolId;
                // Check both parties again after a capacity wait.
                const sender = lookup({ symbolId });
                if (!sender.ok || sender.value !== symbolId || !matches(entry, symbolId) ||
                    job.controller.signal.aborted)
                    return 'cancelled';
                return entry.handle(Object.freeze({
                    ...entry.info, deliveryId, data, signal: job.controller.signal,
                    sender: Object.freeze(makeSender(entry.owner, job))
                }));
            };
        }
        // Index outgoing work too, so removing a sender never enumerates unrelated receivers.
        function submit(entry, id, data, caller, wait = false) {
            const queue = entry.queue;
            const ticket = queue.submit(port, work(entry, id, data), caller, wait);
            outgoing.set(queue, (outgoing.get(queue) ?? 0) + 1);
            void ticket.finished.then(() => {
                const remaining = outgoing.get(queue) - 1;
                if (remaining)
                    outgoing.set(queue, remaining);
                else
                    outgoing.delete(queue);
            });
            return ticket;
        }
        async function dispatch(event, data, wait, caller, target) {
            if (caller && !caller.queue.active.has(caller))
                return error('CANCELLED');
            const symbol = lookup(event);
            if (!symbol.ok)
                return symbol;
            if (target) {
                if (!targetedProvider)
                    return error('UNAVAILABLE');
                const dest = resolve(host, targets, target, { symbolId: symbol.value });
                if (!dest.ok)
                    return dest;
                if (dest.value !== symbol.value)
                    return error('INVALID_SYMBOL');
            }
            const snapshot = candidates(symbol.value, target);
            for (const { queue } of snapshot) {
                const reason = queue.refusal(caller, wait, true);
                if (reason)
                    return error(reason);
            }
            const id = 'delivery-' + ++sequence;
            const tickets = snapshot.map(entry => submit(entry, id, data, caller, wait));
            const admitted = await Promise.all(tickets.map(ticket => ticket.accepted));
            const result = { id, accepted: 0, completed: 0, failed: 0, cancelled: 0 };
            for (const accepted of admitted) {
                if (accepted)
                    result.accepted++;
                else
                    result.cancelled++;
            }
            if (wait) {
                const outcomes = await Promise.all(tickets.map(ticket => ticket.finished));
                outcomes.forEach((outcome, i) => { if (admitted[i])
                    result[outcome]++; });
            }
            return success(result);
        }
        function inspect(event, dynamic) {
            const symbol = lookup(event);
            if (!symbol.ok)
                return symbol;
            if (dynamic && !functions(host))
                return error('UNAVAILABLE');
            return success(Object.freeze([...entries].filter(entry => matches(entry, symbol.value) &&
                (entry.info.kind === 'subscription') === dynamic).map(entry => entry.info)));
        }
        const port = {
            send: (event, data) => dispatch(event, data, false),
            sendAndWait: (event, data) => dispatch(event, data, true),
            deliverTo: (target, event, data) => target
                ? dispatch(event, data, false, undefined, target) : Promise.resolve(error('NO_TARGET')),
            receive(event, blockId, receiver, options = {}) {
                const symbol = lookup(event);
                if (!symbol.ok)
                    return symbol;
                if (options.targeted && !targetedProvider)
                    return error('UNAVAILABLE');
                const kind = options.targeted ? 'targeted' : 'hat';
                if (kind === 'hat') {
                    for (const { info } of owned) {
                        if (info.kind === kind && info.receiverId === blockId &&
                            info.symbolId === symbol.value)
                            return error('DUPLICATE');
                    }
                }
                const entry = register(symbol.value, blockId, kind, options, async (context) => {
                    await receiver(context);
                    return 'completed';
                });
                return entry.ok ? success(() => { remove(entry.value); }) : entry;
            },
            receivers: event => inspect(event, false),
            subscriptions: event => inspect(event, true),
            subscribe(event, handler, options = {}) {
                const symbol = lookup(event);
                if (!symbol.ok)
                    return symbol;
                const calls = functions(host);
                if (!calls)
                    return error('UNAVAILABLE');
                if (typeof handler !== 'string')
                    return error('INVALID_FUNCTION');
                let origin;
                try {
                    const source = calls.resolve(handler, owner.id);
                    if (!source)
                        return error('NOT_FOUND');
                    const { targetId, blockId } = source;
                    origin = { targetId, blockId };
                }
                catch {
                    return error('INVALID_FUNCTION');
                }
                const id = 'subscription-' + ++sequence;
                const entry = register(symbol.value, id, 'subscription', options, context => {
                    if (functions(host) !== calls)
                        return Promise.resolve('cancelled');
                    return invoke(calls, handler, origin, owner, context, thread => events.attachContext(thread, context), thread => host._stopThread?.(thread));
                });
                if (!entry.ok)
                    return entry;
                // The public registration ID cannot be used to cancel a subscription.
                const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
                const registered = entry.value;
                registered.subscriptionKey = key;
                return success(Object.freeze({ id: key }));
            },
            unsubscribe(id) {
                if (!live())
                    return false;
                for (const entry of owned) {
                    if (entry.info.kind === 'subscription' &&
                        entry.subscriptionKey === id)
                        return remove(entry);
                }
                return false;
            },
            sources(event) {
                const symbol = lookup(event);
                if (!symbol.ok)
                    return symbol;
                return success(Object.freeze([...bindings].filter(b => b.symbolId === symbol.value &&
                    resolve(host, targets, b.owner, { symbolId: b.symbolId }).ok).map(b => Object.freeze({ sourceId: b.sourceId, ownerId: b.owner.id, symbolId: b.symbolId }))));
            },
            bind(source, event) {
                const symbol = lookup(event);
                if (!symbol.ok)
                    return symbol;
                for (const binding of bindings) {
                    if (binding.source === source && binding.owner === owner &&
                        binding.symbolId === symbol.value)
                        return success(binding.release);
                }
                const release = () => { if (bindings.delete(binding))
                    changed(); };
                const binding = { owner, source, sourceId: 'source-' + ++sequence, symbolId: symbol.value, release };
                bindings.add(binding);
                changed();
                return success(release);
            },
            tryEmit(source, data) {
                const result = { accepted: 0, full: 0, unavailable: 0 };
                const found = live() ? [...bindings].filter(b => b.owner === owner && b.source === source) : [];
                if (!found.length)
                    return { ...result, unavailable: 1 };
                // Producers must supply only their public fields. Snapshot them before returning.
                let payload;
                try {
                    payload = structuredClone(data);
                }
                catch {
                    return { ...result, unavailable: found.length };
                }
                for (const binding of found) {
                    const { symbolId } = binding;
                    if (!bindings.has(binding) || !lookup({ symbolId }).ok) {
                        result.unavailable++;
                        continue;
                    }
                    const id = 'delivery-' + ++sequence;
                    for (const entry of candidates(symbolId)) {
                        if (entry.queue.refusal(undefined, false, false)) {
                            result.full++;
                            continue;
                        }
                        submit(entry, id, payload);
                        result.accepted++;
                    }
                }
                return result;
            },
            dispose() {
                if (ports.get(owner) !== port)
                    return;
                ports.delete(owner);
                // Removed clones need no rebinding and must not invalidate surviving hats.
                if (!resetting && !targets.isRemoved(owner))
                    registrationEpoch++;
                for (const binding of bindings)
                    if (binding.owner === owner)
                        binding.release();
                for (const entry of owned)
                    remove(entry);
                if (!resetting)
                    for (const queue of outgoing.keys())
                        queue.cancelFrom(port);
            }
        };
        // Invalidated ports must never gain authority if a target is subsequently added.
        if (!disposed && !resetting && targets.has(owner)) {
            ports.set(owner, port);
            dispatchers.set(owner, dispatch);
        }
        return Object.freeze(port);
    }
    const dispatchers = new WeakMap();
    function makeSender(target, job) {
        const dispatch = dispatchers.get(target);
        return {
            send: (event, data) => dispatch(event, data, false, job),
            sendAndWait: (event, data) => dispatch(event, data, true, job)
        };
    }
    function reset() {
        if (resetting)
            return;
        resetting = true;
        registrationEpoch++;
        targets.reset();
        contexts = new WeakMap();
        changed();
        try {
            for (const port of [...ports.values()])
                port.dispose();
        }
        finally {
            resetting = false;
        }
    }
    const removeTarget = (target) => {
        if (!target)
            return;
        targets.remove(target);
        ports.get(target)?.dispose();
    };
    const listeners = [
        ['PROJECT_STOP_ALL', reset], ['PROJECT_LOADED', reset], ['PROJECT_START', reset],
        ['targetWasRemoved', removeTarget], ['BEFORE_EXECUTE', checkProvider]
    ];
    const events = {
        version: 1, forTarget, reset,
        get registrationEpoch() { return registrationEpoch; },
        onChange(listener) {
            if (!disposed)
                observers.add(listener);
            return () => { observers.delete(listener); };
        },
        attachContext(thread, context) {
            if (disposed || context.signal.aborted || contexts.has(thread))
                throw Error('Invalid event thread');
            contexts.set(thread, context);
            return () => { if (contexts.get(thread) === context)
                contexts.delete(thread); };
        },
        contextFor(thread) {
            const context = contexts.get(thread);
            return context?.signal.aborted ? undefined : context;
        },
        capabilities() {
            checkProvider();
            const events = !disposed && !!symbols(host);
            return { events, targeted: events && !!targetedProvider, dynamicSubscription: events && !!functions(host) };
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
            observers.clear();
            reset();
            const off = host.off ?? host.removeListener;
            for (const [name, listener] of listeners)
                off?.call(host, name, listener);
            if (Reflect.get(host, EVENTS_PORT) === events)
                Reflect.deleteProperty(host, EVENTS_PORT);
        }
    };
    Object.freeze(events);
    Object.defineProperty(host, EVENTS_PORT, { value: events, configurable: true });
    if (host.off || host.removeListener) {
        for (const [name, listener] of listeners)
            host.on?.(name, listener);
    }
    return events;
}
