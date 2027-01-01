import type { ScratchApi, TurboWarpExtension } from './runtime-api.js';
import type { EventInput, EventPort, Target } from './api.js';
type Utility = {
    target: Target;
    thread: object;
};
type Message = {
    EVENT: EventInput;
    DATA: unknown;
};
export declare class EventsExtension implements TurboWarpExtension {
    private readonly scratch;
    readonly api?: EventPort | undefined;
    private readonly events?;
    private readonly ownsEvents;
    private readonly hats?;
    private stop;
    private errors;
    constructor(scratch: ScratchApi, api?: EventPort | undefined);
    private reset;
    dispose(): void;
    getInfo(): {
        menus: {
            events: {
                acceptReporters: boolean;
                items: string;
            };
            received: {
                acceptReporters: boolean;
                items: string;
            };
            limits: {
                acceptReporters: boolean;
                items: string[];
            };
        };
        id: string;
        name: string;
        docsURI: string | undefined;
        blockIconURI: string | undefined;
        blocks: {
            blockType: string;
            text: string;
            arguments: Record<string, import("@kubohiroya/turbowarp-runtime-adapter/extension").DescribedArgument>;
            branchCount?: number;
            isEdgeActivated?: boolean;
            opcode: string;
        }[];
    };
    eventMenu(): {
        text: string;
        value: string;
    }[];
    hasProvider(): boolean;
    lastError(_: unknown, util: Utility): string;
    private result;
    eventData(_: unknown, util: Utility): unknown;
    send(args: Message, util: Utility): Promise<void>;
    sendAndWait(args: Message, util: Utility): Promise<void>;
    private dispatch;
    subscribe(args: {
        EVENT: EventInput;
        FUNCTION: string;
    }, { target, thread }: Utility): string;
    unsubscribe(args: {
        HANDLE: string;
    }, { target, thread }: Utility): void;
}
export {};
