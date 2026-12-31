// Run after building with SCRATCH_VM_PATH, LOADER_DIR and PROVIDERS_DIR set as in README.
import assert from 'node:assert/strict';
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
  const fn = register(namedFunctions(scratch));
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
  assert.equal(sender.unsubscribe(subscription.value.id),true);
  assert.equal(data.hasStructuredData({NAME:'@event'},{target,thread:{}}),false);
  ext.dispose();
  vm.quit();
  log('Named data and independent function thread, compiler enabled:',enabled);
}
