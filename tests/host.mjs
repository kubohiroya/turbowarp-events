import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {setImmediate} from 'node:timers/promises';
import {env} from 'node:process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const require = createRequire(import.meta.url);
const source = path => require(env.SCRATCH_VM_PATH + '/src/' + path);
const VM = source('virtual-machine');
const Sprite = source('sprites/sprite');
const Blocks = source('engine/blocks');
const {createThreadExecutionPort} = require(env.LOADER_DIR + '/thread-execution.js');

export const provider = async (name, entry) =>
  (await import(pathToFileURL(resolve(env.PROVIDERS_DIR, name, 'lib-module', entry)).href)).createExtension;

export function makeVM(enabled) {
  const vm = new VM();
  const runtime = vm.runtime;
  runtime.setMaxListeners(24);
  vm.setCompilerOptions({enabled});
  const port = createThreadExecutionPort(runtime, {
    execute: source('engine/execute'), compilerExecute: source('compiler/jsexecute'),
    compatBlockUtility: source('compiler/compat-block-utility')
  });
  runtime.getThreadExecutionPort = () => port;
  const addSprite = name => {
    const sprite = new Sprite(new Blocks(runtime), runtime);
    sprite.name = name;
    const original = sprite.createClone();
    runtime.addTarget(original);
    return original;
  };
  const target = addSprite('Cat');
  runtime.setEditingTarget(target);
  const scratch = {
    vm, extensions: {unsandboxed: true, register(){}}, BlockType: source('extension-support/block-type'),
    ArgumentType: source('extension-support/argument-type'), translate: Object.assign(t => typeof t === 'string'?t:t.default,{language:'en'}), Cast: source('util/cast')
  };
  const register = ext => {
    const registration = vm.extensionManager._registerInternalExtension(ext);
    vm.extensionManager._loadedExtensions.set(ext.getInfo().id, registration);
    return name => ext.getInfo().id + '_' + name;
  };
  const step = async ticks => {
    for (let i = 0; i < ticks; i++) {
      runtime._step();
      await setImmediate();
      assert(runtime.threads.every(t=>!!t.isCompiled===enabled));
    }
  };
  return {vm,runtime,scratch,target,register,step,addSprite,...scriptsFor(target)};
}

export function scriptsFor(target) {
  const block = (id, opcode, parent, next, fields = {}, inputs = {}, shadow = false) =>
    target.blocks.createBlock({id, opcode, parent, next, fields, inputs, topLevel: !parent, shadow, x: 0, y: 0});
  const literals = (parent, values) => Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const id = parent + '-' + name;
    block(id, 'text', parent, null, {TEXT: {name: 'TEXT', value}}, {}, true);
    return [name, {name, block: id, shadow: id}];
  }));
  const fields = values => Object.fromEntries(Object.entries(values).map(([name,value])=>[name,{name, value}]));
  const record = (id, parent, next, reporter, args = {}, menu={}) => {
    target.createVariable(id, id, 'list', false);
    const value = id + '-value';
    block(id, 'data_addtolist', parent, next, {LIST: {name: 'LIST', value: id, id, variableType: 'list'}},
      {ITEM: {name: 'ITEM', block: value, shadow: null}});
    block(value, reporter, id, null, fields(menu), literals(value, args));
    return target.variables[id].value;
  };
  return {block,literals,fields,record};
}
