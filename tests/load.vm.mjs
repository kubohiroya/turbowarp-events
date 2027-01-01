// Run with node --expose-gc after building. Report retained heap without imposing a machine-specific threshold.
import assert from 'node:assert/strict';
import {log} from 'node:console';
import {performance} from 'node:perf_hooks';
import {argv, memoryUsage} from 'node:process';
import {setImmediate} from 'node:timers/promises';
import {createExtension, EVENTS_PORT} from '../lib-module/bundle-module.js';
import {makeVM, provider} from './host.mjs';

const namedValues = await provider('named-values','bundle-module.js');
const rounds = Number(argv[2] ?? 500);
assert(Number.isSafeInteger(rounds) && rounds > 0);
assert.equal(typeof globalThis.gc,'function','Run with node --expose-gc');
const heap = () => {
  globalThis.gc();
  return memoryUsage().heapUsed;
};
const event = 'a:Hit';
const burst = ['first','second','queued'];
const hats = ['one','two'];

for (const enabled of [false,true]) {
  const {vm,runtime,scratch,target,register,block,literals,fields,record,step} = makeVM(enabled);
  target.extensionStorage = {kubohiroyanamedvalues:{version:1,definitions:[
    {id:'a',kind:'symbol',name:'Hit',scope:'sprite',use:'event'}
  ]}};
  register(namedValues(scratch));
  const extension = createExtension(scratch);
  const opcode = register(extension);
  for (const hat of hats) {
    const wait = hat + '-wait';
    block(hat,opcode('whenReceived'),null,wait,fields({EVENT:event,N:'2'}));
    block(wait,'control_wait',hat,hat+'-log',{},literals(wait,{DURATION:'0'}));
    record(hat+'-log',wait,null,opcode('eventData'));
  }
  block('broadcast','event_whenbroadcastreceived',null,'standard',fields({BROADCAST_OPTION:'Hit'}));
  record('standard','broadcast',null,opcode('eventData'));
  runtime.emit('PROJECT_CHANGED');
  const owners = [target];
  for (let i=1;i<8;i++) {
    const clone = target.makeClone();
    owners.push(clone);
    runtime.addTarget(clone);
  }
  runtime.emit('BEFORE_EXECUTE');
  const service = runtime[EVENTS_PORT];
  const sender = service.forTarget(target);
  const fanout = owners.length * hats.length;
  assert.equal(sender.receivers(event).value.length,fanout);
  const start = () => burst.map(data=>sender.sendAndWait(event,data));

  async function batch() {
    const pending = start();
    await setImmediate();
    assert.equal(runtime.threads.length,fanout*2);
    await step(8);
    assert.equal(runtime.threads.length,0);
    for (const result of await Promise.all(pending)) assert.equal(result.value.completed,fanout);
    for (const {variables} of owners) {
      assert.deepEqual(variables.standard.value,[]);
      for (const hat of hats) {
        const list = variables[hat+'-log'].value;
        assert.deepEqual(list,burst);
        list.length = 0;
      }
    }
  }

  for (let i=0;i<20;i++) await batch();
  const times = new Float64Array(rounds);
  const before = heap();
  for (let i=0;i<rounds;i++) {
    const begin = performance.now();
    await batch();
    times[i] = performance.now()-begin;
  }
  const retained = heap()-before;
  times.sort();
  log({enabled,rounds,deliveries:rounds*burst.length*fanout,retainedHeapBytes:retained,
    medianBatchMs:times[Math.floor(rounds/2)],p95BatchMs:times[Math.ceil(rounds*0.95)-1]});

  // A stopped event must neither discard a sibling's context nor affect a standard hat.
  const one = sender.sendAndWait(event,'keep');
  await setImmediate();
  runtime._stopThread(runtime.threads[0]);
  assert.equal(runtime.startHats('event_whenbroadcastreceived',{BROADCAST_OPTION:'HIT'}).length,owners.length);
  await step(8);
  const {completed,cancelled} = (await one).value;
  assert.deepEqual([completed,cancelled],[fanout-1,1]);
  for (const {variables} of owners) assert.deepEqual(variables.standard.value,['']);

  const all = start();
  await setImmediate();
  const active = [...runtime.threads];
  assert.equal(active.length,fanout*2);
  runtime.stopAll();
  for (const result of await Promise.all(all)) assert.equal(result.value.cancelled,fanout);
  assert(active.every(thread=>!service.contextFor(thread)));
  assert.equal((await sender.send(event,'stale')).code,'NO_TARGET');
  runtime.greenFlag();
  await step(2);
  const fresh = service.forTarget(target);
  assert.equal(fresh.receivers(event).value.length,hats.length);
  const after = fresh.sendAndWait(event,'again');
  await step(8);
  assert.equal((await after).value.completed,hats.length);
  for (const hat of hats) assert.equal(target.variables[hat+'-log'].value.at(-1),'again');
  assert.deepEqual(target.variables.standard.value,['']);
  extension.dispose();
  vm.quit();
}
