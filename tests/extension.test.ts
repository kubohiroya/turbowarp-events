import {describe, expect, it, vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {parseExtensionBuildSettings} from '@kubohiroya/turbowarp-extension-manifest/build-profile';
import {bundleModuleMetadata, createExtension, type EventPort, type ScratchApi} from '../src/bundle-module.js';
import {extensionConfig} from '../src/config.js';
import definitions from '../src/block-definitions.json' with {type: 'json'};

function host(language: string): ScratchApi {
  return {
    extensions: {unsandboxed: false, register: vi.fn()},
    BlockType: {COMMAND: 'command', REPORTER: 'reporter', BOOLEAN: 'Boolean', HAT: 'hat'},
    ArgumentType: {STRING: 'string', NUMBER: 'number', BOOLEAN: 'Boolean'},
    Cast: {toString: String, toNumber: Number, toBoolean: Boolean},
    translate: Object.assign((message: string | {default: string}) =>
      typeof message === 'string' ? message : message.default, {language})
  };
}

describe('Events', () => {
  it('matches the build settings, block definition and icon', () => {
    expect(parseExtensionBuildSettings(extensionConfig).id).toBe('kubohiroyaevents');
    expect(bundleModuleMetadata.id).toBe(extensionConfig.id);
    expect(extensionConfig.blockIconURI).toBe('data:image/svg+xml;base64,' +
      readFileSync('assets/block-icon.svg').toString('base64'));
    const scratch = host('en');
    const instance = createExtension(scratch);
    expect(scratch.extensions.register).not.toHaveBeenCalled();
    expect(instance.getInfo().blocks).toHaveLength(8);
    expect(instance.getInfo().blocks[0]).toEqual({
      opcode: 'hasProvider', blockType: 'Boolean', text: definitions.blocks[0]!.text, arguments: {}
    });
    expect(instance.hasProvider()).toBe(false);
  });

  it.each(['en', 'ja'])('preserves saved opcodes and argument names (%s)', language => {
    const {blocks} = createExtension(host(language)).getInfo();
    const signatures = blocks.map(block => [block.opcode, ...Object.keys(block.arguments).sort()].join(' '));
    expect(signatures.sort()).toEqual([
      'eventData', 'hasProvider', 'lastError', 'send DATA EVENT', 'sendAndWait DATA EVENT',
      'subscribe EVENT FUNCTION', 'unsubscribe HANDLE', 'whenReceived EVENT N'
    ]);
  });

  it('keeps provider state per instance and never calls it during inspection', () => {
    const provider = new Proxy({} as EventPort, {get() { throw Error('unexpected provider access'); }});
    const scratch = host('ja-JP');
    const connected = createExtension(scratch, provider);
    expect(connected.getInfo().name).toBe('イベント');
    expect(connected.getInfo().blocks[0]?.text).toBe('イベント API に接続している');
    expect(connected.api).toBe(provider);
    expect(connected.hasProvider()).toBe(true);
    expect(createExtension(scratch).hasProvider()).toBe(false);
  });
});
