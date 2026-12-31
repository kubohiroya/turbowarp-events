import {extensionConfig} from './config.js';
import {EventsExtension} from './extension.js';
import type {EventPort} from './api.js';
import type {ExtensionModuleMetadata, ScratchApi} from './runtime-api.js';

export type * from './api.js';
export type * from './runtime-api.js';
export {EventsExtension};

export const bundleModuleMetadata: ExtensionModuleMetadata = Object.freeze({
  formatVersion: 1,
  id: extensionConfig.id,
  unsandboxed: extensionConfig.unsandboxed ? 'required' : 'not-needed'
});

/** The host owns the provider and registers the extension explicitly. */
export function createExtension(scratch: ScratchApi, api?: EventPort): EventsExtension {
  return new EventsExtension(scratch, api);
}

export {installEvents, EVENTS_PORT, type Events, type TargetEvents} from './event-runtime.js';
