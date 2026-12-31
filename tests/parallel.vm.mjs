import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {log} from 'node:console';
import {createExtension, EVENTS_PORT} from '../lib-module/bundle-module.js';
import {makeVM} from './host.mjs';

for (const enabled of [false, true]) {
  const {vm,runtime:rt,scratch,target,register,block,literals,fields,record,step} = makeVM(enabled);
  rt[Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1')] = {
    resolveFor: () => ({ok: true, value: {id:'hit', kind:'symbol', use:'event'}}),
    menuItems: () => [{text:'Hit', value:'hit:Hit'}]
  };
  const extension = createExtension(scratch);
  const opcode = register(extension);
  // The VM otherwise compiles the event as a predicate and tries to call a missing primitive.
  assert.equal(rt._hats[opcode('whenReceived')].edgeActivated, false);
  block('hat',opcode('whenReceived'),null,'wait',fields({EVENT:'hit:Hit',N:'2'}));
  block('wait','control_wait','hat','append',{},literals('wait',{DURATION:'0'}));
  const list = record('append','wait',null,opcode('eventData'));
  rt.emit('BEFORE_EXECUTE');
  const port = rt[EVENTS_PORT].forTarget(target);
  const results = ['first','second','third'].map(data=>port.sendAndWait('hit:Hit',data));
  await setImmediate();
  assert.equal(rt.threads.length,2);
  assert.equal(Boolean(rt.threads[0].isCompiled),enabled);
  await step(12);
  assert.deepEqual(list,['first','second','third']);
  for (const result of await Promise.all(results)) assert.equal(result.value.completed,1);
  // Killing one running hat must release only its own binding and count as cancellation.
  const payload = {items:[1,2]};
  const cancelled = port.sendAndWait('hit:Hit',payload);
  const survivor = port.sendAndWait('hit:Hit','survivor');
  await setImmediate();
  const [left,right] = rt.threads;
  const service = rt[EVENTS_PORT];
  assert.equal(service.contextFor(left).data,payload);
  assert.throws(()=>{ service.contextFor(left).data = null; },TypeError);
  rt._stopThread(left);
  assert.equal(service.contextFor(right).data,'survivor');
  await step(8);
  assert.equal((await cancelled).value.cancelled,1);
  assert.equal((await survivor).value.completed,1);
  assert.deepEqual(list,['first','second','third','survivor']);
  assert.equal(service.contextFor(left),undefined);
  assert.equal(service.contextFor(right),undefined);

  // The second script resumes first, still reading its own binding after the wait.
  const reversed = ['left','right'].map(value=>port.sendAndWait('hit:Hit',value));
  await setImmediate();
  await step(1);
  assert.equal(rt.threads.length,2);
  rt.threads.reverse();
  await step(8);
  assert.deepEqual(list.slice(-2),['right','left']);
  for (const result of await Promise.all(reversed)) assert.equal(result.value.completed,1);

  // A full receiver is deleted while another fails and the live hat still runs once per send.
  const held = port.receive('hit:Hit','held',({signal})=>new Promise(resolve=>{
    signal.addEventListener('abort',()=>resolve(),{once:true});
  }),{capacity:0,waiters:1});
  assert.ok(held.ok);
  const broken = port.receive('hit:Hit','broken',()=>{ throw Error('receiver failure'); });
  assert.ok(broken.ok);
  const first = port.sendAndWait('hit:Hit','one');
  await setImmediate();
  const second = port.sendAndWait('hit:Hit','two');
  await step(6);
  held.value();
  const deliveries = await Promise.all([first,second]);
  assert.deepEqual(deliveries.map(({value:{accepted,completed,cancelled,failed}}) =>
    [accepted,completed,cancelled,failed]),[[3,1,1,1],[2,1,1,1]]);
  assert.deepEqual(list.slice(-2),['one','two']);
  broken.value();
  extension.dispose();
  vm.quit();
  log('Concurrent event hats with a wait and FIFO, compiler enabled:', enabled);
}
