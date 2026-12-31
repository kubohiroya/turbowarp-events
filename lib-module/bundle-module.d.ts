import { EventsExtension } from './extension.js';
import type { EventPort } from './api.js';
import type { ExtensionModuleMetadata, ScratchApi } from './runtime-api.js';
export type * from './api.js';
export type * from './runtime-api.js';
export { EventsExtension };
export declare const bundleModuleMetadata: ExtensionModuleMetadata;
/** The host owns the provider and registers the extension explicitly. */
export declare function createExtension(scratch: ScratchApi, api?: EventPort): EventsExtension;
export { installEvents, EVENTS_PORT, type Events, type TargetEvents } from './event-runtime.js';
