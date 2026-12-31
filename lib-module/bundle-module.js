import { extensionConfig } from './config.js';
import { EventsExtension } from './extension.js';
export { EventsExtension };
export const bundleModuleMetadata = Object.freeze({
    formatVersion: 1,
    id: extensionConfig.id,
    unsandboxed: extensionConfig.unsandboxed ? 'required' : 'not-needed'
});
/** The host owns the provider and registers the extension explicitly. */
export function createExtension(scratch, api) {
    return new EventsExtension(scratch, api);
}
export { installEvents, EVENTS_PORT } from './event-runtime.js';
