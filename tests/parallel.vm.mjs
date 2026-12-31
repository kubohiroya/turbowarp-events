/* global process, console, setImmediate */
// Run after building with SCRATCH_VM_PATH and LOADER_DIR set to the host's VM and loader.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createExtension, EVENTS_PORT} from '../lib-module/bundle-module.js';
const require = createRequire(import.meta.url);
const source = path => require(process.env.SCRATCH_VM_PATH + '/src/' + path);
const VM = source('virtual-machine');
const Sprite = source('sprites/sprite');
const Blocks = source('engine/blocks');
const {createThreadExecutionPort} = require(process.env.LOADER_DIR + '/thread-execution.js');

for (const enabled of [false, true]) {
  const vm = new VM();
  const rt = vm.runtime;
  vm.setCompilerOptions({enabled});
  const parts = {execute: source('engine/execute'), compilerExecute: source('compiler/jsexecute'),
    compatBlockUtility: source('compiler/compat-block-utility')};
  const execution = createThreadExecutionPort(rt, parts);
  rt.getThreadExecutionPort = () => execution;
  const blocks = new Blocks(rt), sprite = new Sprite(blocks,rt);
  sprite.name = 'Cat';
  const target = sprite.createClone();
  rt.targets.push(target);
  rt[Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1')] = {
    resolveFor: () => ({ok: true, value: {id:'hit', kind:'symbol', use:'event'}}),
    menuItems: () => [{text:'Hit', value:'hit:Hit'}]
  };
  const scratch = {vm, extensions:{unsandboxed:true}, BlockType:source('extension-support/block-type'),
    ArgumentType:source('extension-support/argument-type'), translate:t=>t};
  const extension = createExtension(scratch);
  const registration = vm.extensionManager._registerInternalExtension(extension);
  vm.extensionManager._loadedExtensions.set(extension.getInfo().id, registration);
  // The VM otherwise compiles the event as a predicate and tries to call a missing primitive.
  assert.equal(rt._hats.kubohiroyaevents_whenReceived.edgeActivated, false);
  target.createVariable('log', 'log', 'list', false);
  const list = target.variables.log.value;
  const create = (id,opcode,parent,next,fields={},inputs={}) =>
    blocks.createBlock({id,opcode,parent,next,fields,inputs,topLevel:!parent,shadow:false,x:0,y:0});
  create('hat','kubohiroyaevents_whenReceived',null,'wait',
    {EVENT:{name:'EVENT',value:'hit:Hit'},N:{name:'N',value:'2'}});
  create('wait','control_wait','hat','append',{}, {DURATION:{name:'DURATION',block:'duration',shadow:'duration'}});
  create('duration','math_number','wait',null,{NUM:{name:'NUM',value:'0'}});
  create('append','data_addtolist','wait',null,{LIST:{name:'LIST',value:'log',id:'log',variableType:'list'}},
    {ITEM:{name:'ITEM',block:'data',shadow:null}});
  create('data','kubohiroyaevents_eventData','append',null);
  rt.emit('BEFORE_EXECUTE');
  const port = rt[EVENTS_PORT].forTarget(target);
  const results = ['first','second','third'].map(data=>port.sendAndWait('hit:Hit',data));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(rt.threads.length,2);
  assert.equal(Boolean(rt.threads[0].isCompiled),enabled);
  for(let i=0;i<12;i++) {
    rt._step();
    await new Promise(resolve=>setImmediate(resolve));
  }
  assert.deepEqual(list,['first','second','third']);
  for (const result of await Promise.all(results)) assert.equal(result.value.completed,1);
  extension.dispose();
  vm.quit();
  console.log('Concurrent event hats with a wait and FIFO, compiler enabled:', enabled);
}
