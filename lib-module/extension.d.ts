import type { ScratchApi, TurboWarpExtension } from './runtime-api.js';
import type { EventPort } from './api.js';
export declare class EventsExtension implements TurboWarpExtension {
    private readonly scratch;
    readonly api?: EventPort | undefined;
    constructor(scratch: ScratchApi, api?: EventPort | undefined);
    getInfo(): {
        id: string;
        name: string;
        docsURI: string;
        blockIconURI: string;
        blocks: {
            opcode: string;
            blockType: string;
            text: string;
            arguments: {};
        }[];
    };
    hasProvider(): boolean;
}
