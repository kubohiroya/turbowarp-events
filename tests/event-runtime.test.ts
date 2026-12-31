import {EventEmitter} from 'node:events';
import {expect, it, vi} from 'vitest';
import {EVENTS_PORT, installEvents, type Context, type Result} from '../src/bundle-module.js';

const symbols = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const functions = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');
const event = {symbolId: 'a'};

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) throw Error(result.code);
  return result.value;
}

function latch() {
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  return {pending, release};
}

function setup() {
  const a = {id: 'cat'}, b = {id: 'mouse'};
  const host = Object.assign(new EventEmitter(), {targets: [a, b]});
  const events = installEvents(host);
  const first = events.forTarget(a), second = events.forTarget(b);
  const ids = new Set(['a', 'b', 'private']);
  const provider = {
    resolveFor(value: {$symbol: string} | string, {callerTargetId, use}: {callerTargetId: string; use: string}) {
      const id = typeof value === 'string' ? value.split(':')[0]! : value.$symbol;
      if (id === 'private' && callerTargetId !== a.id) return {ok: false, code: 'OUT_OF_SCOPE'};
      if (!ids.has(id)) return {ok: false, code: 'NOT_FOUND'};
      return {ok: true, value: {id, use, kind: 'symbol'}};
    }
  };
  Reflect.set(host, symbols, provider);
  return {host, events, a, b, first, second, ids, provider};
}

it('isolates VMs and symbol IDs, resolves the real caller and supports a late provider', async () => {
  const {host, events, first, second, ids, provider} = setup();
  expect(Reflect.get(host, EVENTS_PORT)).toBe(events);
  expect(() => installEvents(host)).toThrow();
  Reflect.set(host, symbols, {resolve: () => event});
  expect(events.capabilities().events).toBe(false);
  expect(await first.send(event, 1)).toEqual({ok: false, code: 'UNAVAILABLE'});
  Reflect.set(host, symbols, provider);
  expect(events.capabilities()).toEqual({events: true, dynamicSubscription: false, targeted: true});
  expect(second.receive('private:x', 'hat', vi.fn())).toMatchObject({code: 'OUT_OF_SCOPE'});
  expect(await events.forTarget({id: 'cat'}).send('private:x', 1)).toMatchObject({code: 'NO_TARGET'});
  const handler = vi.fn();
  const remove = unwrap(second.receive('a:name', 'hat', handler));
  expect(second.receive(event, 'hat', handler)).toMatchObject({code: 'DUPLICATE'});
  expect(unwrap(await first.send('b:name', 2)).accepted).toBe(0);
  expect(unwrap(await setup().first.send(event, 3)).accepted).toBe(0);
  expect(unwrap(await first.sendAndWait('a:new name', 4)).completed).toBe(1);
  ids.delete('a');
  expect(await first.send(event, 5)).toMatchObject({code: 'NOT_FOUND'});
  expect(handler).toHaveBeenCalledTimes(1);
  remove();
  events.dispose();
  expect(Reflect.has(host, EVENTS_PORT)).toBe(false);
  expect(host.listenerCount('PROJECT_STOP_ALL')).toBe(0);
});

it('bounds active work, FIFO and blocked senders separately, including parallel completion out of order', async () => {
  const {first, second} = setup();
  const starts: unknown[] = [];
  const a = latch(), b = latch();
  unwrap(second.receive(event, 'hat', async ({data}) => {
    starts.push(data);
    if (data === 'a') await a.pending;
    if (data === 'b') await b.pending;
  }, {concurrency: 2, capacity: 1, waiters: 1}));
  const running = first.sendAndWait(event, 'a');
  await first.send(event, 'b');
  const queued = first.sendAndWait(event, 'c');
  const blocked = first.sendAndWait(event, 'd');
  expect(await first.send(event, 'e')).toMatchObject({code: 'FULL'});
  expect(starts).toEqual(['a','b']);
  b.release();
  expect(unwrap(await blocked).completed).toBe(1);
  expect(starts).toEqual(['a','b','c','d']);
  a.release();
  await Promise.all([running, queued]);
});

it('rejects invalid limits and prevents overflowing a blocked queue during a burst', async () => {
  const {events, first} = setup();
  for (const concurrency of [0, -1, 1.1, NaN, Infinity, 65]) {
    expect(first.receive(event, 'hat', vi.fn(), {concurrency})).toMatchObject({code: 'INVALID_LIMIT'});
  }
  const hold = latch();
  unwrap(first.receive(event, 'hat', () => hold.pending, {capacity: 2, waiters: 3}));
  const sends = Array.from({length: 1000}, () => first.sendAndWait(event, 0));
  events.reset();
  const results = await Promise.all(sends);
  expect(results.filter(r => !r.ok && r.code === 'FULL')).toHaveLength(994);
  expect(results.filter(r => r.ok && r.value.cancelled === 1)).toHaveLength(6);
  hold.release();
});

it('breaks self waits, mutual waits and capacity cycles without preventing other nested sends', async () => {
  const {first} = setup();
  const reports: Result<unknown>[] = [];
  unwrap(first.receive(event, 'A', async ({sender}) => {
    reports.push(await sender.sendAndWait(event, 1));
    reports.push(await sender.send(event, 1));
    reports.push(await sender.sendAndWait({symbolId: 'b'}, 1));
  }, {capacity: 0}));
  unwrap(first.receive('b:B', 'B', async ({sender}) => {
    reports.push(await sender.sendAndWait(event, 2));
  }));
  expect(unwrap(await first.sendAndWait(event, 0)).completed).toBe(1);
  expect(reports.slice(0, 3)).toEqual(Array(3).fill({ok: false, code: 'CIRCULAR_WAIT'}));
  expect(reports[3]).toMatchObject({ok: true, value: {completed: 1}});
});

it('keeps data by reference, reports failures and binds nested sends to the receiver', async () => {
  const {first, second} = setup();
  const payload = {value: 1};
  let seen: Context | undefined;
  unwrap(second.receive(event, 'hat', async context => {
    seen = context;
    expect(await context.sender.send('private:x', null)).toMatchObject({code: 'OUT_OF_SCOPE'});
  }));
  unwrap(first.receive(event, 'broken', () => { throw Error('failed'); }));
  const result = unwrap(await first.sendAndWait(event, payload));
  expect(result).toMatchObject({accepted: 2, completed: 1, failed: 1});
  expect(seen?.data).toBe(payload);
  expect(Object.isFrozen(seen)).toBe(true);
  expect(await seen?.sender.send(event, 1)).toMatchObject({code: 'CANCELLED'});
});

it('restricts actor notifications to the original live target and never falls back to broadcast', async () => {
  const {host, first, second, b} = setup();
  const normal = vi.fn(), targeted = vi.fn();
  unwrap(second.receive(event, 'hat', normal));
  unwrap(second.receive(event, 'actor', targeted, {targeted: true}));
  await first.deliverTo(b, event, 'only');
  expect(targeted).toHaveBeenCalledOnce();
  expect(normal).not.toHaveBeenCalled();
  host.targets[1] = {id: b.id};
  host.emit('targetWasRemoved', b);
  expect(await first.deliverTo(b, event, 'gone')).toMatchObject({code: 'NO_TARGET'});
  expect(unwrap(await first.deliverTo(host.targets[1]!, event, 0)).accepted).toBe(0);
  expect(unwrap(await first.send(event, 'new')).accepted).toBe(0);
});

it('does not block a producer or retry other receivers when one is full', async () => {
  const {first, second} = setup();
  const hold = latch(), source = {}, seen: unknown[] = [];
  unwrap(first.receive(event, 'slow', () => hold.pending, {capacity: 0}));
  unwrap(second.receive(event, 'fast', ({data}) => { seen.push(data); }));
  expect(first.tryEmit(source, 1).unavailable).toBe(1);
  const old = unwrap(first.bind(source, event));
  const payload = {version: 1};
  expect(unwrap(first.bind(source, event))).toBe(old);
  expect(first.tryEmit(source, payload)).toEqual({accepted: 2, full: 0, unavailable: 0});
  expect(seen).toEqual([]);
  payload.version = 2;
  old();
  unwrap(first.bind(source, event));
  old();
  expect(first.tryEmit(source, payload)).toEqual({accepted: 1, full: 1, unavailable: 0});
  await vi.waitFor(() => expect(seen).toEqual([{version: 1}, {version: 2}]));
  hold.release();
});

it('uses one argument for array payloads and cancels just the removed subscription', async () => {
  const {host, first, second} = setup();
  expect(second.subscribe(event, 'fn')).toMatchObject({code: 'UNAVAILABLE'});
  const hold = latch();
  const callResult = vi.fn(async () => { await hold.pending; return {ok: true, value: 1}; });
  Reflect.set(host, functions, {resolve: () => ({}), callResult});
  const sub = unwrap(second.subscribe(event, 'fn'));
  const registration = unwrap(first.subscriptions(event))[0]!;
  expect(second.unsubscribe(registration.receiverId)).toBe(false);
  const data = [1,2];
  const waiting = first.sendAndWait(event, data);
  await Promise.resolve();
  expect(callResult).toHaveBeenCalledWith('fn', [data], 'mouse', {signal: expect.any(AbortSignal)});
  expect(first.unsubscribe(sub.id)).toBe(false);
  expect(second.unsubscribe(sub.id)).toBe(true);
  expect(second.unsubscribe(sub.id)).toBe(false);
  expect(unwrap(await waiting).cancelled).toBe(1);
  hold.release();
  expect(unwrap(first.subscriptions(event))).toEqual([]);
});

it('releases running, queued and unadmitted work on stop without reviving old handles', async () => {
  const {host, first, events, a} = setup();
  const hold = latch();
  let signal: AbortSignal | undefined;
  unwrap(first.receive(event, 'hat', ctx => { signal = ctx.signal; return hold.pending; }, {capacity: 1}));
  const all = [1, 2, 3].map(value => first.sendAndWait(event, value));
  await Promise.resolve();
  host.emit('PROJECT_STOP_ALL');
  expect(signal?.aborted).toBe(true);
  const results = (await Promise.all(all)).map(unwrap);
  expect(results.map(x => x.accepted)).toEqual([1,1,0]);
  expect(results.map(x => x.cancelled)).toEqual([1,1,1]);
  expect(unwrap(await events.forTarget(a).send(event, 4)).accepted).toBe(0);
  expect((await first.send(event, 5)).ok).toBe(false);
  hold.release();
});

it('removes a deleted sender from a live receiver queue without cancelling other work', async () => {
  const {host, first, second, a} = setup();
  const hold = latch();
  const seen: unknown[] = [];
  unwrap(second.receive(event, 'hat', async ({data}) => {
    seen.push(data);
    if (data === 1) await hold.pending;
  }, {capacity: 1}));
  const other = second.sendAndWait(event, 1);
  const pending = first.sendAndWait(event, 2);
  const waiting = first.sendAndWait(event, 3);
  await Promise.resolve();
  host.targets.shift();
  host.emit('targetWasRemoved', a);
  expect(unwrap(await pending).cancelled).toBe(1);
  expect(unwrap(await waiting).cancelled).toBe(1);
  const after = second.sendAndWait(event, 4);
  hold.release();
  expect(unwrap(await other).completed).toBe(1);
  expect(unwrap(await after).completed).toBe(1);
  expect(seen).toEqual([1,4]);
});

it('coalesces updates and exposes source identity without private state', async () => {
  const {first, second, events} = setup();
  const observer = vi.fn();
  const off = events.onChange(observer);
  const release = unwrap(first.bind({secret: 5}, event));
  unwrap(first.bind({}, 'private'));
  await Promise.resolve();
  expect(observer).toHaveBeenCalledTimes(1);
  expect(unwrap(second.sources(event))).toEqual([
    {sourceId: expect.any(String), ownerId: 'cat', symbolId: 'a'}
  ]);
  expect(second.sources('private')).toMatchObject({code: 'OUT_OF_SCOPE'});
  off();
  release();
  await Promise.resolve();
  expect(observer).toHaveBeenCalledTimes(1);
  expect(unwrap(second.sources(event))).toEqual([]);
});

it('detaches the original context only once and cannot overwrite a live thread', async () => {
  const {events, first} = setup();
  const thread = {};
  unwrap(first.receive(event, 'hat', context => {
    const release = events.attachContext(thread, context);
    expect(events.contextFor(thread)).toBe(context);
    expect(() => events.attachContext(thread, context)).toThrow();
    release();
    release();
    expect(events.contextFor(thread)).toBeUndefined();
  }));
  expect(unwrap(await first.sendAndWait(event, 3)).completed).toBe(1);
});

it('checks published symbol ownership against the original sprite and denies missing metadata', async () => {
  const sprite = {};
  const stage = {id:'stage'};
  const original = {id:'cat', sprite, isOriginal:true};
  const clone = {id:'clone', sprite, isOriginal:false};
  const outsider = {id:'other', sprite:{}, isOriginal:false};
  const targets = [stage,original,clone,outsider];
  const host = {targets};
  const events = installEvents(host);
  const sender = events.forTarget(clone);
  const privateEvent = {id:'a',kind:'symbol',use:'event',scope:'sprite',ownerId:'cat'};
  let definition: object | undefined = privateEvent;
  Reflect.set(host, symbols, {resolve:()=>definition,menuItems:()=>[]});
  const received = vi.fn();
  unwrap(events.forTarget(original).receive(event,'hat',received));
  expect(unwrap(await sender.sendAndWait(event,1)).completed).toBe(1);
  expect(await events.forTarget(outsider).send(event,1)).toMatchObject({code:'OUT_OF_SCOPE'});
  expect(await events.forTarget(stage).send(event,1)).toMatchObject({code:'OUT_OF_SCOPE'});
  definition = {...privateEvent,scope:'global'};
  expect(unwrap(await events.forTarget(stage).sendAndWait(event,2)).completed).toBe(1);
  definition = {...privateEvent,use:'general'};
  expect(await sender.send(event,3)).toMatchObject({code:'WRONG_USE'});
  definition = {id:'a',kind:'symbol',use:'event'};
  expect(await sender.send(event,4)).toMatchObject({code:'OUT_OF_SCOPE'});
  definition = undefined;
  expect(await sender.send(event,5)).toMatchObject({code:'NOT_FOUND'});
  definition = privateEvent;
  targets.splice(targets.indexOf(original),1);
  expect(await sender.send(event,6)).toMatchObject({code:'OUT_OF_SCOPE'});
  expect(received).toHaveBeenCalledTimes(2);
});

it('uses the published function thread for nested sends and cancels only its own subscription', async () => {
  const {host,events,first,second} = setup();
  const stop = vi.fn();
  Reflect.set(host,'_stopThread',stop);
  const threads: object[] = [];
  const gates = [latch(),latch()];
  const args: unknown[] = [];
  Reflect.set(host,functions,{
    resolve: (name:string) => ({parameters:{properties:name === 'none' ? {} : {arg:{}}}}),
    async call(name:string, inputs:unknown, target:string, options:{onThread(t:object):void}) {
      const thread = {name,target};
      options.onThread(thread);
      threads.push(thread);
      args.push(inputs);
      await gates[threads.length-1]!.pending;
    }
  });
  const sub = unwrap(second.subscribe(event,'none'));
  unwrap(second.subscribe(event,'one'));
  const pending = first.sendAndWait(event,[1,2]);
  await Promise.resolve();
  expect(args).toEqual([[],[[1,2]]]);
  const [left,right] = threads;
  const context = events.contextFor(left!)!;
  expect(context.data).toEqual([1,2]);
  expect(await context.sender.sendAndWait(event,3)).toMatchObject({code:'CIRCULAR_WAIT'});
  expect(second.unsubscribe(sub.id)).toBe(true);
  expect(stop).toHaveBeenCalledExactlyOnceWith(left);
  expect(events.contextFor(left!)).toBeUndefined();
  expect(events.contextFor(right!)?.ownerId).toBe('mouse');
  gates.forEach(g=>g.release());
  expect(unwrap(await pending)).toMatchObject({accepted:2,cancelled:1,completed:1});
  expect(events.contextFor(right!)).toBeUndefined();
});

it('uses the native event detail without taking over the other service or dispatching again', async () => {
  const {host,events,a,first} = setup();
  const scratch = {vm:{runtime:host},extensions:{unsandboxed:true}};
  const {createExtension} = await import('../src/bundle-module.js');
  const ext = createExtension(scratch as unknown as Parameters<typeof createExtension>[0]);
  const key = Symbol.for('@kubohiroya/turbowarp-named-values/events/v1');
  const thread = {};
  const detail = {entries:[1]};
  const native = {eventOf:(t:object) => t === thread ? {detail} : undefined};
  Reflect.set(host,key,native);
  const received = vi.fn();
  unwrap(first.receive(event,'hat',received));
  expect(ext.eventData({}, {thread,target:a})).toBe(detail);
  expect(ext.eventData({}, {thread:{},target:a})).toBe('');
  expect(received).not.toHaveBeenCalled();
  ext.dispose();
  events.dispose();
  expect(Reflect.get(host,key)).toBe(native);
});
