import {EventEmitter} from 'node:events';
import {expect, it, vi} from 'vitest';
import {EVENTS_PORT, installEvents, type Context, type Result} from '../src/bundle-module.js';
import {connectHats} from '../src/vm-hats.js';

const key = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const event = {symbolId: 'hit'};
const targeted = {targeted: true, capacity: 0};

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.code);
  return result.value;
}

function fixture(size = 3) {
  const sender = {id: 'sender'};
  const sprite = {};
  const original = {id: 'sprite', sprite};
  const destination = {id: 'destination', isOriginal: false, sprite};
  const targets = [sender, original, ...Array.from({length: size - 3}, (_, i) => ({id: String(i)})), destination];
  const stats = {reads: 0, resolutions: 0};
  const host = Object.assign(new EventEmitter(), {
    targets: new Proxy(targets, {
      get(list, name, receiver) {
        if (typeof name === 'string' && /^\d+$/.test(name)) stats.reads++;
        return Reflect.get(list, name, receiver);
      }
    })
  });
  const provider = {
    resolveFor(value: {$symbol: string}, {use}: {use: string}) {
      stats.resolutions++;
      return {ok: true, value: {id: value.$symbol, use, kind: 'symbol'}};
    }
  };
  Reflect.set(host, key, provider);
  const service = installEvents(host);
  const first = service.forTarget(sender);
  const last = service.forTarget(destination);
  return {host, targets, sender, original, destination, first, last, service, stats, provider};
}

it('limits a targeted snapshot to the requested Target, symbol and hats at 10, 100 and 1000 targets', async () => {
  const results = [];
  for (const size of [10, 100, 1000]) {
    const {service, first, last, targets, destination, stats} = fixture(size);
    const unrelated = vi.fn();
    const received: string[] = [];
    for (const target of targets) {
      const port = service.forTarget(target);
      unwrap(port.receive(event, 'normal', unrelated));
      if (target !== destination) unwrap(port.receive(event, 'receiver', unrelated, targeted));
      unwrap(last.receive({symbolId: target.id}, 'other', unrelated, targeted));
    }
    const fn = ({receiverId}: Context) => { received.push(receiverId); };
    unwrap(last.receive(event, 'Z', fn, targeted));
    unwrap(last.receive(event, 'A', fn, targeted));
    expect(last.receive(event, 'A', fn, targeted)).toMatchObject({code: 'DUPLICATE'});
    stats.reads = stats.resolutions = 0;
    expect(unwrap(await first.deliverTo(destination, event, 0)).accepted).toBe(2);
    expect(received).toEqual(['Z', 'A']);
    expect(unrelated).not.toHaveBeenCalled();
    // Count actual accesses including the permission checks performed by queued jobs.
    results.push({...stats});
    service.dispose();
  }
  expect(results[0]!.reads).toBeLessThanOrEqual(9);
  expect(results[0]!.resolutions).toBe(6);
  expect(results).toEqual([results[0], results[0], results[0]]);
});

it('invalidates live ports on explicit disposal without rescanning peers after clone deletion', () => {
  const {host, service, destination, first} = fixture();
  const epoch = service.registrationEpoch;
  host.emit('targetWasRemoved', destination);
  host.targets.pop();
  expect(service.registrationEpoch).toBe(epoch);
  first.dispose();
  expect(service.registrationEpoch).not.toBe(epoch);
});

it('keeps ordinary hats, subscriptions and inspection separate from direct delivery', async () => {
  const {host, first, last, destination} = fixture();
  const call = vi.fn(async () => ({ok: true, value: 1}));
  Reflect.set(host, Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1'),
    {resolve: () => ({targetId: destination.id, blockId: 'fn'}), callResult: call});
  const normal = vi.fn(), direct = vi.fn();
  unwrap(last.receive(event, 'hat', normal));
  const release = unwrap(last.receive(event, 'hat', direct, targeted));
  unwrap(last.subscribe(event, 'fn'));
  expect(unwrap(first.receivers(event)).map(item => item.kind)).toEqual(['hat', 'targeted']);
  expect(unwrap(first.subscriptions(event))).toHaveLength(1);
  expect(unwrap(await first.deliverTo(destination, event, 0)).accepted).toBe(1);
  expect(normal).not.toHaveBeenCalled();
  expect(call).not.toHaveBeenCalled();
  expect(unwrap(await first.sendAndWait(event, 1)).completed).toBe(2);
  expect(direct).toHaveBeenCalledOnce();
  expect(normal).toHaveBeenCalledOnce();
  expect(call).toHaveBeenCalledOnce();
  release();
  expect(unwrap(first.receivers(event)).map(item => item.kind)).toEqual(['hat']);
  expect(unwrap(await first.deliverTo(destination, event, 2)).accepted).toBe(0);
});

it('asks for the target that receives and accepts appended targets only after insertion', async () => {
  const {host, destination, original, service, last, first, stats} = fixture(1000);
  const next = {...destination, id: 'next'};
  // The symbol is only for the sprite of `original`.
  const own = new Set([original.id, destination.id, next.id]);
  Reflect.set(host, key, {resolveFor: (_: unknown, {callerTargetId}: {callerTargetId: string}) =>
    own.has(callerTargetId) ? {ok: true, value: {id: 'hit'}} : {ok: false, code: 'OUT_OF_SCOPE'}});
  host.emit('targetWasCreated', next);
  expect(await last.deliverTo(next, event, 0)).toMatchObject({code: 'NO_TARGET'});
  host.targets.push(next);
  const received = vi.fn();
  unwrap(service.forTarget(next).receive(event, 'hat', received, targeted));
  stats.reads = 0;
  expect(await first.deliverTo(next, event, 0)).toMatchObject({code: 'OUT_OF_SCOPE'});
  expect(unwrap(await last.deliverTo(next, event, 0)).accepted).toBe(1);
  expect(stats.reads).toBeLessThan(20);
  expect(received).toHaveBeenCalledOnce();
  own.clear();
  expect(await last.deliverTo(next, event, 0)).toMatchObject({code: 'OUT_OF_SCOPE'});
});

it.each(['release', 'delete', 'sender', 'replace', 'stop', 'load', 'detach'] as const)(
  'cancels blocked deliveries on %s and never moves them to a new registration', async change => {
    const {host, destination, first, last, service, sender, provider} = fixture();
    const seen: unknown[] = [];
    const receive = ({signal, data}: Context) => {
      seen.push(data);
      if (data === 1) return new Promise<void>(done => signal.addEventListener('abort', () => done(), {once: true}));
    };
    const remove = unwrap(last.receive(event, 'hat', receive, targeted));
    expect(unwrap(await first.deliverTo(destination, event, 1)).accepted).toBe(1);
    const waiting = first.deliverTo(destination, event, 2);
    let target = destination, source = sender;
    if (change === 'release') remove();
    if (change === 'delete') {
      host.emit('targetWasRemoved', destination);
      target = {...destination};
      host.targets[host.targets.length - 1] = target;
    }
    if (change === 'sender') {
      host.emit('targetWasRemoved', sender);
      source = {...sender};
      host.targets[0] = source;
    }
    if (change === 'replace') {
      Reflect.set(host, key, {...provider});
      host.emit('BEFORE_EXECUTE');
    }
    if (change === 'stop') host.emit('PROJECT_START');
    if (change === 'load') host.emit('PROJECT_LOADED');
    if (change === 'detach') {
      Reflect.deleteProperty(host, EVENTS_PORT);
      host.emit('BEFORE_EXECUTE');
      Object.defineProperty(host, EVENTS_PORT, {value: service, configurable: true});
    }
    expect(unwrap(await waiting)).toMatchObject({accepted: 0, cancelled: 1});
    if (change !== 'replace' && change !== 'sender' && change !== 'detach') {
      unwrap(service.forTarget(target).receive(event, 'hat', receive, targeted));
      remove();
    }
    expect(unwrap(await service.forTarget(source).deliverTo(target, event, 3)).accepted).toBe(1);
    expect(seen).toEqual([1, 3]);
  });

it.each(['missing', 'replacement'])('disables only targeted delivery for cached ports when the service is %s', async change => {
  const {host, destination, first, last, service} = fixture();
  const direct = vi.fn(), ordinary = vi.fn();
  unwrap(last.receive(event, 'direct', direct, targeted));
  unwrap(last.receive(event, 'hat', ordinary));
  unwrap(first.receive(event, 'hat', ordinary));
  const inFlight = first.deliverTo(destination, event, 'before detach');
  Reflect.deleteProperty(host, EVENTS_PORT);
  const replacement = change === 'replacement' ? installEvents(host) : undefined;
  await inFlight;
  expect(direct).not.toHaveBeenCalled();
  expect(service.capabilities()).toMatchObject({events: true, targeted: false});
  expect(last.receive(event, 'late', direct, targeted)).toMatchObject({code: 'UNAVAILABLE'});
  expect(await first.deliverTo(destination, event, 'detached')).toMatchObject({code: 'UNAVAILABLE'});
  expect(unwrap(await first.sendAndWait(event, 'ordinary')).completed).toBe(2);
  expect(ordinary.mock.calls.map(([context]) => context.data)).toEqual(['ordinary', 'ordinary']);
  replacement?.dispose();
  Object.defineProperty(host, EVENTS_PORT, {value: service, configurable: true});
  expect(unwrap(await first.deliverTo(destination, event, 'restored')).accepted).toBe(1);
  expect(direct.mock.calls.map(([context]) => context.data)).toEqual(['restored']);
});

it('revalidates the symbol before running and distinguishes missing support from zero recipients', async () => {
  const {host, destination, first, last, provider} = fixture();
  expect(unwrap(await first.deliverTo(destination, event, 1)).accepted).toBe(0);
  const fn = vi.fn();
  unwrap(last.receive(event, 'hat', fn, targeted));
  const sent = first.deliverTo(destination, event, 2);
  const old = provider.resolveFor;
  Reflect.set(provider, 'resolveFor', () => ({ok: false, code: 'OUT_OF_SCOPE'}));
  await sent;
  expect(fn).not.toHaveBeenCalled();
  expect(await first.deliverTo(destination, event, 3)).toMatchObject({code: 'OUT_OF_SCOPE'});
  Reflect.set(provider, 'resolveFor', old);
  Reflect.deleteProperty(host, key);
  expect(await first.deliverTo(destination, event, 4)).toMatchObject({code: 'UNAVAILABLE'});
});

it('does not scan VM hats on idle steps and rebinds after edits, reset or port disposal', () => {
  const getScripts = vi.fn(() => ['hat']);
  const field = {value: 'a'};
  const target = {id: 'target', blocks: {
    getScripts, getBlock: () => ({opcode: 'whenReceived', fields: {EVENT: field}})
  }};
  const host = Object.assign(new EventEmitter(), {targets: [target], threads: [], getThreadExecutionPort: () => undefined});
  Reflect.set(host, key, {resolveFor: (input: string | {$symbol: string}) => ({
    ok: true, value: {kind: 'symbol', id: typeof input === 'string' ? input : input.$symbol, use: 'event'}
  })});
  const service = installEvents(host);
  const hats = connectHats(host, service, opcode => opcode);
  for (let i = 0; i < 100; i++) host.emit('BEFORE_EXECUTE');
  expect(getScripts).toHaveBeenCalledOnce();
  expect(unwrap(service.forTarget(target).receivers('a'))).toHaveLength(1);
  field.value = 'b';
  host.emit('PROJECT_CHANGED');
  for (const update of [() => {}, () => service.reset(), () => service.forTarget(target).dispose()]) {
    update();
    host.emit('BEFORE_EXECUTE');
    expect(unwrap(service.forTarget(target).receivers('b'))).toHaveLength(1);
    expect(unwrap(service.forTarget(target).receivers('a'))).toHaveLength(0);
  }
  hats.dispose();
  service.dispose();
  expect(host.listenerCount('PROJECT_CHANGED')).toBe(0);
});
