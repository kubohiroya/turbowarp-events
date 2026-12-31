import { error, functions, resolve, success, symbols } from './providers.js';
import { limits, ReceiverQueue } from './receiver-queue.js';
export const EVENTS_PORT = Symbol.for('@kubohiroya/turbowarp-events/events/v1');
/** Install once per VM. Independent bundles discover the same service via EVENTS_PORT. */
export function installEvents(host) {
    if (Reflect.has(host, EVENTS_PORT))
        throw new Error('Event provider already installed');
    const entries = new Set();
    const bindings = new Set();
    const ports = new Map();
    let sequence = 0;
    let disposed = false;
    let resetting = false;
    function remove(entry) {
        if (!entries.delete(entry))
            return false;
        entry.queue.close();
        return true;
    }
    function forTarget(owner) {
        const existing = ports.get(owner);
        if (existing)
            return existing;
        const live = () => !disposed && !resetting && ports.get(owner) === port && host.targets.includes(owner);
        function lookup(input) {
            return live() ? resolve(host, owner, input) : error('NO_TARGET');
        }
        function register(symbolId, receiverId, kind, options, handle) {
            const settings = limits(options);
            if (!settings)
                return error('INVALID_LIMIT');
            const info = Object.freeze({ symbolId, ownerId: owner.id, receiverId, kind });
            const entry = { owner, info, queue: new ReceiverQueue(settings), handle };
            entries.add(entry);
            return success(entry);
        }
        function matches(entry, symbolId) {
            if (entry.info.symbolId !== symbolId)
                return false;
            const resolved = resolve(host, entry.owner, { symbolId });
            return resolved.ok && resolved.value === symbolId;
        }
        function candidates(id, target) {
            return [...entries].filter(entry => matches(entry, id) && (target
                ? entry.owner === target && entry.info.kind === 'targeted'
                : entry.info.kind !== 'targeted'));
        }
        function work(entry, deliveryId, data) {
            return (job) => {
                const symbolId = entry.info.symbolId;
                // Check both parties again after a capacity wait.
                const sender = lookup({ symbolId });
                if (!sender.ok || sender.value !== symbolId || !matches(entry, symbolId))
                    return 'cancelled';
                return entry.handle(Object.freeze({
                    ...entry.info, deliveryId, data, signal: job.controller.signal,
                    sender: Object.freeze(makeSender(entry.owner, job))
                }));
            };
        }
        async function dispatch(event, data, wait, caller, target) {
            if (caller && !caller.queue.active.has(caller))
                return error('CANCELLED');
            const symbol = lookup(event);
            if (!symbol.ok)
                return symbol;
            if (target) {
                const dest = resolve(host, target, { symbolId: symbol.value });
                if (!dest.ok)
                    return dest;
            }
            const snapshot = candidates(symbol.value, target);
            for (const { queue } of snapshot) {
                const reason = queue.refusal(caller, wait, true);
                if (reason)
                    return error(reason);
            }
            const id = 'delivery-' + ++sequence;
            const tickets = snapshot.map(entry => entry.queue.submit(port, work(entry, id, data), caller, wait));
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
            return success([...entries].filter(entry => matches(entry, symbol.value) &&
                (entry.info.kind === 'subscription') === dynamic).map(entry => entry.info));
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
                const kind = options.targeted ? 'targeted' : 'hat';
                for (const entry of entries) {
                    const { receiverId, symbolId } = entry.info;
                    if (entry.owner === owner && entry.info.kind === kind && receiverId === blockId &&
                        symbolId === symbol.value)
                        return error('DUPLICATE');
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
                try {
                    if (!calls.resolve(handler, owner.id))
                        return error('NOT_FOUND');
                }
                catch {
                    return error('INVALID_FUNCTION');
                }
                const id = 'subscription-' + ++sequence;
                const entry = register(symbol.value, id, 'subscription', options, async ({ data, signal }) => {
                    if (functions(host) !== calls)
                        return 'cancelled';
                    const result = await calls.callResult(handler, [data], owner.id, { signal });
                    return result.ok ? 'completed' : result.code === 'CANCELLED' ? 'cancelled' : 'failed';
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
                for (const entry of entries) {
                    if (entry.owner === owner && entry.info.kind === 'subscription' &&
                        entry.subscriptionKey === id)
                        return remove(entry);
                }
                return false;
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
                const release = () => { bindings.delete(binding); };
                const binding = { owner, source, symbolId: symbol.value, release };
                bindings.add(binding);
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
                        entry.queue.submit(port, work(entry, id, payload));
                        result.accepted++;
                    }
                }
                return result;
            },
            dispose() {
                if (ports.get(owner) !== port)
                    return;
                ports.delete(owner);
                for (const binding of bindings)
                    if (binding.owner === owner)
                        binding.release();
                for (const entry of [...entries]) {
                    if (entry.owner === owner)
                        remove(entry);
                    else if (!resetting)
                        entry.queue.cancelFrom(port);
                }
            }
        };
        // Invalidated ports must never gain authority if a target is subsequently added.
        if (!disposed && !resetting && host.targets.includes(owner)) {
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
        try {
            for (const port of [...ports.values()])
                port.dispose();
        }
        finally {
            resetting = false;
        }
    }
    const removeTarget = (target) => { if (target)
        ports.get(target)?.dispose(); };
    const listeners = [
        ['PROJECT_STOP_ALL', reset], ['PROJECT_LOADED', reset], ['targetWasRemoved', removeTarget]
    ];
    const events = {
        version: 1, forTarget, reset,
        capabilities() {
            const events = !disposed && !!symbols(host);
            return { events, targeted: events, dynamicSubscription: events && !!functions(host) };
        },
        dispose() {
            if (disposed)
                return;
            disposed = true;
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
