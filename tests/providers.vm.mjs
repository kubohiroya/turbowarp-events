// Run after building with SCRATCH_VM_PATH, LOADER_DIR and PROVIDERS_DIR set as in README.
import assert from 'node:assert/strict';
import {setImmediate} from 'node:timers/promises';
import {makeVM} from './host.mjs';
import {env} from 'node:process';
import {log} from 'node:console';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createExtension, EVENTS_PORT} from '../lib-module/bundle-module.js';

const provider = async (name, entry) =>
  (await import(pathToFileURL(resolve(env.PROVIDERS_DIR, name, 'lib-module', entry)).href)).createExtension;
const namedValues = await provider('named-values','bundle-module.js');
const namedFunctions = await provider('named-functions','src/bundle-module.js');
const structured = await provider('structured-data','src/bundle-module.js');

for (const enabled of [false, true]) {
  const {vm,runtime,scratch,target,register,block,literals,fields,record,step} = makeVM(enabled);
  target.extensionStorage = {kubohiroyanamedvalues:{version:1,definitions:[
    {id:'a',kind:'symbol',name:'Hit',scope:'sprite',use:'event'}
  ]}};
  const first = enabled ? createExtension(scratch) : undefined;
  const data = structured(scratch);
  const values = namedValues(scratch);
  const functions = namedFunctions(scratch);
  const fn = register(functions);
  const native = register(values);
  const ext = first ?? createExtension(scratch);
  const events = register(ext);
  const sender = runtime[EVENTS_PORT].forTarget(target);

  // Only the native loop receives the named data. The reporter reads it directly on that thread.
  block('receive',native('whenEvent'),null,null,fields({EVENT:'a:Hit'}),{
    ...literals('receive',{LIMIT:'1'}),SUBSTACK:{name:'SUBSTACK',block:'nativeLog',shadow:null}
  });
  const nativeLog = record('nativeLog','receive',null,events('eventData'));
  const storage = runtime[Symbol.for('@kubohiroya/turbowarp-structured-data/data/v1')];
  storage.write(target,'score',42);
  assert.equal(storage.read(target,'score'),42);

  // The subscription does not take an argument. Its event must be visible after yielding.
  block('handler',fn('defineFunction'),null,'pause',fields({EXPORT:'none',RUN:'frames',SCOPE:'sprite'}),
    literals('handler',{NAME:'handle',DESCRIPTION:'',RETURNS:'',SCHEMA:'{"type":"object","properties":{}}'}));
  block('pause','control_wait','handler','handlerLog',{},literals('pause',{DURATION:'0'}));
  const handlerLog = record('handlerLog','pause',null,events('eventData'));
  const subscription = sender.subscribe('a:Hit','handle');
  assert.ok(subscription.ok, JSON.stringify(subscription));
  await values.sendEvent({EVENT:'a:Hit',DATA:'score'},{target,thread:{}});
  await step(6);
  assert.deepEqual(nativeLog,[42]);
  assert.deepEqual(handlerLog,[]);
  const sent = sender.sendAndWait('a:Hit','new');
  await step(12);
  assert.equal((await sent).value.completed,1);
  assert.deepEqual(handlerLog,['new']);
  assert.deepEqual(nativeLog,[42]);
  assert.equal(runtime.threads.length,0);
  assert.equal(data.hasStructuredData({NAME:'@event'},{target,thread:{}}),false);
  // A standard broadcast with the same display name is a separate delivery path.
  block('standard','event_whenbroadcastreceived',null,'standardLog',fields({BROADCAST_OPTION:'Hit'}));
  const standardLog = record('standardLog','standard',null,events('eventData'));
  assert.equal(runtime.startHats('event_whenbroadcastreceived',{BROADCAST_OPTION:'HIT'},target).length,1);
  await step(4);
  assert.deepEqual(standardLog,['']);
  assert.deepEqual(handlerLog,['new']);
  assert.deepEqual(nativeLog,[42]);

  assert.equal(sender.unsubscribe(subscription.value.id),true);

  // Capture a scope variable through the actual providers, then finish the creating scope.
  block('scope',native('scope'),null,null,{}, {SUBSTACK:{name:'SUBSTACK',block:'register',shadow:null}});
  target.blocks.getBlock('scope').mutation = {ids:'["initial"]',names:'["kept"]'};
  block('register',events('subscribe'),'scope',null,{},{
    ...literals('register',{EVENT:'a:Hit'}),FUNCTION:{name:'FUNCTION',block:'anonymous',shadow:null}
  });
  block('anonymous',fn('anonymousFunction'),'register',null,{},{
    ...literals('anonymous',{PARAMETERS:''}),SUBSTACK:{name:'SUBSTACK',block:'closureLog',shadow:null}
  });
  const closureLog = record('closureLog','anonymous',null,native('scopeVariable'),{},{NAME:'kept'});
  let current = 'scope';
  const stackFrame = {};
  const thread = {target, peekStack:()=>current, stackFrames:[{executionContext:stackFrame}]};
  const util = {thread, target, stackFrame, startBranch(){}};
  values.scope({initial:'captured'},util);
  current = 'anonymous';
  const handler = functions.anonymousFunction({PARAMETERS:''},util);
  const handle = ext.subscribe({EVENT:'a:Hit', FUNCTION:handler},util);
  assert.ok(handle,ext.lastError({},util));
  current = 'scope';
  values.scope({},util);
  const late = sender.sendAndWait('a:Hit','later');
  // The host runs instant anonymous functions compiled even with the project compiler off.
  await setImmediate();
  await step(6);
  assert.equal((await late).value.completed,1);
  assert.deepEqual(closureLog,['captured']);
  assert.deepEqual(standardLog,['']);
  assert.equal(sender.unsubscribe(handle),true);
  // The id survives renaming, whereas a legacy name must not switch to a replacement hat.
  const id = 'a'.repeat(32);
  const define = (key, name, identity) => {
    block(key,fn('defineFunctionWithArguments'),null,null);
    const namedDefinition = {id:identity,name,scope:'sprite',description:'',schema:'{"type":"object","properties":{}}',
      returns:'',exportAs:'none',runMode:'frames'};
    target.blocks.getBlock(key).mutation = {blockInfo:{namedDefinition}};
    return namedDefinition;
  };
  const definition = define('original','notify',id);
  const byId = sender.subscribe('a:Hit',id+':notify');
  const byName = sender.subscribe('a:Hit','notify');
  assert.ok(byId.ok && byName.ok);
  definition.name = 'renamed';
  define('replacement','notify','b'.repeat(32));
  const renamed = sender.sendAndWait('a:Hit','after rename');
  await step(6);
  const delivery = (await renamed).value;
  assert.equal(delivery.completed,1);
  assert.equal(delivery.failed,1);
  assert.equal(sender.unsubscribe(byId.value.id),true);
  assert.equal(sender.unsubscribe(byName.value.id),true);

  // A changed display name keeps the id. A new symbol with that display name has no receivers.
  const symbols = target.extensionStorage.kubohiroyanamedvalues.definitions;
  const seen = [];
  const watch = sender.receive('a:Hit','listener',context => {seen.push(context.data);});
  assert.ok(watch.ok);
  symbols[0].name = 'Renamed';
  runtime.emit('PROJECT_CHANGED');
  assert.equal((await sender.sendAndWait('a:Renamed',1)).value.completed,1);
  symbols[0] = {...symbols[0],id:'b'};
  runtime.emit('PROJECT_CHANGED');
  assert.equal((await sender.sendAndWait('a:Renamed',2)).code,'NOT_FOUND');
  assert.equal((await sender.sendAndWait('b:Renamed',3)).value.accepted,0);
  assert.deepEqual(seen,[1]);
  watch.value();
  ext.dispose();
  vm.quit();
  log('Named data and independent function thread, compiler enabled:',enabled);
}
