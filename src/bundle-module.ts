import {moduleMetadata} from '@kubohiroya/turbowarp-runtime-adapter/extension';
import {extensionConfig} from './config.js';
import {EventsExtension} from './extension.js';
import type {EventPort} from './api.js';
import type {ExtensionModuleMetadata, ScratchApi} from './runtime-api.js';

export type * from './api.js';
export type * from './runtime-api.js';
export {EventsExtension};

/** Saved block locations for static tools. Reading this table never runs a project. */
export function eventBlockMetadata(projectOpcode = (local: string) => extensionConfig.id + '_' + local) {
  return Object.freeze((['whenReceived', 'send', 'sendAndWait', 'subscribe'] as const).map(operation =>
    Object.freeze({
      operation, opcode: projectOpcode(operation), eventField: 'EVENT' as const,
      location: operation === 'whenReceived' ? 'field' as const : 'input' as const,
      waitsForCompletion: operation === 'sendAndWait'
    })));
}

export const bundleModuleMetadata: ExtensionModuleMetadata = moduleMetadata(extensionConfig);

/** The host owns the provider and registers the extension explicitly. */
export function createExtension(scratch: ScratchApi, api?: EventPort): EventsExtension {
  return new EventsExtension(scratch, api);
}

export {installEvents, EVENTS_PORT, type Events, type TargetEvents} from './event-runtime.js';
