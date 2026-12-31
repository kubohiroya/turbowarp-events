import type { EventHost, Target } from './api.js';
import type { Events } from './event-runtime.js';
type Thread = {
    isKilled?: boolean;
};
type Block = {
    opcode: string;
    fields?: Record<string, {
        value: unknown;
    }>;
};
interface ScriptTarget extends Target {
    blocks?: {
        getScripts(): readonly string[];
        getBlock(id: string): Block | undefined;
    };
}
export interface EventVM extends EventHost {
    targets: readonly ScriptTarget[];
    threads?: readonly Thread[];
    getEditingTarget?(): Target | undefined;
    getThreadExecutionPort?(): {
        startScript(id: string, target: Target): Thread;
    } | undefined;
    _stopThread?(thread: Thread): void;
}
/** Index top-level event hats without evaluating a script or restarting an existing thread. */
export declare function connectHats(vm: EventVM, service: Events, opcode: (local: string) => string): {
    sync: () => void;
    registerMenus: () => void;
    dispose(): void;
};
export {};
