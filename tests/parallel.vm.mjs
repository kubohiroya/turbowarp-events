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
  extension.dispose();
  vm.quit();
  log('Concurrent event hats with a wait and FIFO, compiler enabled:', enabled);
}
