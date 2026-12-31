import { extensionConfig } from './config.js';
import { EventsExtension } from './extension.js';
export { EventsExtension };
/** Saved block locations for static tools. Reading this table never runs a project. */
export function eventBlockMetadata(projectOpcode = (local) => extensionConfig.id + '_' + local) {
    return Object.freeze(['whenReceived', 'send', 'sendAndWait', 'subscribe'].map(operation => Object.freeze({
        operation, opcode: projectOpcode(operation), eventField: 'EVENT',
        location: operation === 'whenReceived' ? 'field' : 'input',
        waitsForCompletion: operation === 'sendAndWait'
    })));
}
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
