import assert from 'node:assert/strict';
import {log} from 'node:console';
import {createExtension, EVENTS_PORT} from '../lib-module/bundle-module.js';
import {makeVM, scriptsFor} from './host.mjs';

const hit = 'hit:Hit';
const ok = result => {
  assert.equal(result.ok, true, result.code);
  return result.value;
};

for (const enabled of [false, true]) {
  const {vm, runtime, scratch, target, register, step} = makeVM(enabled);
  runtime[Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1')] = {
    resolveFor: () => ({ok: true, value: {id: 'hit', kind: 'symbol', use: 'event'}})
  };
  const extension = createExtension(scratch);
  const opcode = register(extension);
  const service = runtime[EVENTS_PORT];

  function prepare(owner) {
    const {block, fields, record} = scriptsFor(owner);
    block('hat', opcode('whenReceived'), null, 'ordinary', fields({EVENT: hit, N: '1'}));
    block('standard', 'event_whenbroadcastreceived', null, 'message', fields({BROADCAST_OPTION: 'Hit'}));
    // A host-launched script stands in for Clones, without depending on its bundle.
    block('direct', 'event_whenthisspriteclicked', null, 'inbox');
    for (const [id, parent] of [['ordinary', 'hat'], ['message', 'standard'], ['inbox', 'direct']]) {
      record(id, parent, null, opcode('eventData'));
    }
    runtime.emit('PROJECT_CHANGED');
  }

  function start(owner) {
    runtime.greenFlag();
    const peers = [owner, owner.makeClone(), owner.makeClone()];
    for (const clone of peers.slice(1)) runtime.addTarget(clone);
    runtime.emit('BEFORE_EXECUTE');
    return {peers, sender: service.forTarget(owner)};
  }

  async function verify({peers, sender}) {
    const runs = [];
    for (const peer of peers) {
      ok(service.forTarget(peer).receive(hit, 'direct', context => {
        const thread = runtime.getThreadExecutionPort().startScript('direct', peer);
        runs.push({thread, detach: service.attachContext(thread, context)});
      }, {targeted: true}));
    }
    const destination = peers[2];
    assert.equal(ok(await sender.deliverTo(destination, hit, 'direct')).accepted, 1);
    assert.equal(runs.length, 1);
    const {thread, detach} = runs[0];
    assert.equal(thread.target, destination);
    assert.equal(Boolean(thread.isCompiled), enabled);
    assert.equal(service.contextFor(thread).data, 'direct');
    await step(4);
    assert.equal(runtime.threads.length, 0);
    detach();
    assert.equal(extension.eventData({}, {thread}), '');
    assert.equal(extension.lastError({}, {thread}), 'OUTSIDE_EVENT');

    // Retain local senders but remove the service exposed to other extensions.
    Reflect.deleteProperty(runtime, EVENTS_PORT);
    assert.equal((await sender.deliverTo(destination, hit, 'missing')).code, 'UNAVAILABLE');
    await step(2);
    for (const peer of peers) {
      assert.deepEqual(peer.variables.inbox.value, peer === destination ? ['direct'] : []);
      assert.deepEqual(peer.variables.ordinary.value, []);
      assert.deepEqual(peer.variables.message.value, []);
    }
    assert.equal(ok(await sender.send(hit, 'ordinary')).accepted, peers.length);
    await step(4);
    assert.equal(runtime.startHats('event_whenbroadcastreceived', {BROADCAST_OPTION: 'HIT'}).length, peers.length);
    await step(4);
    assert.equal(runs.length, 1);
    for (const peer of peers) {
      assert.deepEqual(peer.variables.ordinary.value, ['ordinary']);
      assert.deepEqual(peer.variables.message.value, ['']);
    }
    Object.defineProperty(runtime, EVENTS_PORT, {value: service, configurable: true});
  }

  prepare(target);
  const first = start(target);
  await verify(first);
  runtime.stopAll();
  const second = start(target);
  assert.equal((await first.sender.deliverTo(second.peers[1], hit, 'stale')).code, 'NO_TARGET');
  assert.equal(ok(await second.sender.send(hit, 'restart')).accepted, 3);
  await step(4);
  for (const peer of second.peers) assert.deepEqual(peer.variables.ordinary.value, ['ordinary', 'restart']);

  // Replace the project while a dedicated handler is full. No queued work may cross that boundary.
  const seen = [];
  const waitingTarget = second.peers[1];
  ok(service.forTarget(waitingTarget).receive(hit, 'held', ({signal, data}) => {
    seen.push(data);
    return new Promise(done => signal.addEventListener('abort', done, {once: true}));
  }, {targeted: true, capacity: 0}));
  assert.equal(ok(await second.sender.deliverTo(waitingTarget, hit, 'held')).accepted, 1);
  const waiting = second.sender.deliverTo(waitingTarget, hit, 'queued');
  const blank = {variables: {}, lists: {}, broadcasts: {}, blocks: {}, comments: {}, sounds: [], costumes: [],
    currentCostume: 0, volume: 100};
  await vm.loadProject({
    targets: [{...blank, isStage: true, name: 'Stage', layerOrder: 0},
      {...blank, isStage: false, name: 'Cat', layerOrder: 1}],
    meta: {semver: '3.0.0', vm: '2.1.46', agent: 'test'}, monitors: [], extensions: []
  });
  const result = ok(await waiting);
  assert.equal(result.accepted, 0);
  assert.equal(result.cancelled, 1);
  const replacement = runtime.getEditingTarget();
  prepare(replacement);
  const fresh = start(replacement);
  assert.equal((await second.sender.deliverTo(fresh.peers[1], hit, 'stale')).code, 'NO_TARGET');
  assert.equal((await fresh.sender.deliverTo(waitingTarget, hit, 'gone')).code, 'NO_TARGET');
  await verify(fresh);
  assert.deepEqual(seen, ['held']);
  extension.dispose();
  vm.quit();
  log('Targeted, ordinary and standard delivery across provider removal, restart and project load, compiler:', enabled);
}
