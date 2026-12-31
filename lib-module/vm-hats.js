import { ReceiverCancelled } from './receiver-queue.js';
import { TargetIndex } from './target-index.js';
import { resolve, symbols } from './providers.js';
/** Index top-level event hats without evaluating a script or restarting an existing thread. */
export function connectHats(vm, service, opcode) {
    const hats = new Map();
    const running = new Map();
    const targets = new TargetIndex(vm);
    let provider;
    let stopWatching;
    let dirty = true;
    let previous;
    let count = 0;
    let epoch;
    let launchable = false;
    const invalidate = () => { dirty = true; };
    const hat = opcode('whenReceived');
    function registerMenus() {
        const next = symbols(vm);
        if (provider === next)
            return;
        stopWatching?.();
        provider = next;
        dirty = true;
        stopWatching = next?.onChange?.(invalidate);
        // Literal menu fields and the shadow of a reporter-capable input have different opcodes.
        next?.registerMenu?.({ opcode: hat, field: 'EVENT', use: 'event' });
        next?.registerMenu?.({ opcode: opcode('menu_events'), field: 'events', use: 'event' });
    }
    function launch(target, blockId, context) {
        const engine = vm.getThreadExecutionPort?.();
        if (!engine || !vm.threads)
            throw Error('UNAVAILABLE');
        const thread = engine.startScript(blockId, target);
        const detach = service.attachContext(thread, context);
        return new Promise((done, fail) => {
            const finish = () => {
                if (!running.delete(thread))
                    return;
                context.signal.removeEventListener('abort', abort);
                detach();
                if (thread.isKilled)
                    fail(new ReceiverCancelled());
                else
                    done();
            };
            const abort = () => {
                try {
                    vm._stopThread?.(thread);
                }
                finally {
                    finish();
                }
            };
            running.set(thread, finish);
            context.signal.addEventListener('abort', abort, { once: true });
            if (context.signal.aborted)
                abort();
        });
    }
    function sync() {
        registerMenus();
        // Changes to the project or the symbol table can affect every hat. In a stable
        // VM only newly appended clones need indexing; an idle step reads no target.
        const current = vm.targets;
        const ready = !!vm.threads && !!vm.getThreadExecutionPort;
        const rebuild = dirty || previous !== current || count > current.length || launchable !== ready ||
            epoch !== service.registrationEpoch || service.registrationEpoch === undefined;
        if (!rebuild && count === current.length)
            return;
        const start = rebuild ? 0 : count;
        dirty = false;
        epoch = service.registrationEpoch;
        launchable = ready;
        previous = current;
        count = current.length;
        if (rebuild) {
            targets.reset();
            for (const [target, registrations] of hats) {
                if (targets.has(target))
                    continue;
                hats.delete(target);
                for (const entry of registrations.values())
                    entry.remove();
            }
        }
        for (let i = start; i < count; i++) {
            const target = current[i];
            const blocks = target.blocks;
            const registrations = hats.get(target) ?? new Map();
            const seen = new Set();
            if (provider && blocks?.getScripts && launchable) {
                for (const blockId of blocks.getScripts()) {
                    const block = blocks.getBlock(blockId);
                    if (block?.opcode !== hat)
                        continue;
                    const value = block.fields?.EVENT?.value;
                    const concurrency = Number(block.fields?.N?.value ?? 1);
                    if (typeof value !== 'string')
                        continue;
                    const result = resolve(vm, targets, target, value);
                    if (!result.ok)
                        continue;
                    const port = service.forTarget(target);
                    const before = registrations.get(blockId);
                    seen.add(blockId);
                    if (before?.port === port && before.id === result.value && before.concurrency === concurrency)
                        continue;
                    before?.remove();
                    registrations.delete(blockId);
                    const registration = port.receive({ symbolId: result.value }, blockId, context => launch(target, blockId, context), { concurrency });
                    if (registration.ok)
                        registrations.set(blockId, { port, id: result.value, concurrency, remove: registration.value });
                }
            }
            for (const [blockId, entry] of registrations) {
                if (seen.has(blockId))
                    continue;
                registrations.delete(blockId);
                entry.remove();
            }
            if (registrations.size)
                hats.set(target, registrations);
            else
                hats.delete(target);
        }
    }
    function step() {
        if (!running.size)
            return;
        const active = new Set(vm.threads);
        for (const [thread, finish] of running)
            if (thread.isKilled || !active.has(thread))
                finish();
    }
    const listeners = [
        ['BEFORE_EXECUTE', sync], ['AFTER_EXECUTE', step], ['PROJECT_CHANGED', invalidate],
        ['PROJECT_LOADED', invalidate], ['PROJECT_STOP_ALL', invalidate], ['PROJECT_START', invalidate],
        ['targetWasRemoved', invalidate]
    ];
    for (const [name, listener] of listeners)
        vm.on?.(name, listener);
    sync();
    return {
        sync, registerMenus,
        dispose() {
            const off = vm.off ?? vm.removeListener;
            for (const [name, listener] of listeners)
                off?.call(vm, name, listener);
            stopWatching?.();
            for (const registrations of hats.values())
                for (const entry of registrations.values())
                    entry.remove();
            hats.clear();
        }
    };
}
