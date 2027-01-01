import type { Context, EventHost, EventInput, Result, Target } from './api.js';
import type { TargetIndex } from './target-index.js';
import type { Outcome } from './receiver-queue.js';
type Definition = {
    kind: string;
    use: string;
    id: string;
};
interface Symbols {
    onChange?(listener: () => void): () => void;
    registerMenu?(options: {
        opcode: string;
        field: string;
        use: 'event';
    }): void;
    menuItems?(targetId: string, use: 'event'): {
        text: string;
        value: string;
    }[];
    resolve?(input: unknown): (Definition & {
        scope: string;
        ownerId: string;
    }) | undefined;
    resolveFor?(input: unknown, request: {
        use: 'event';
        callerTargetId: string;
    }): Result<Definition>;
}
type FunctionIdentity = {
    targetId: string;
    blockId: string;
};
type FunctionSource = FunctionIdentity & {
    parameters?: {
        properties?: object;
    };
};
interface Functions {
    resolve(callee: string, targetId: string): FunctionSource | undefined;
    call?(callee: string, args: unknown[], targetId: string, options: {
        onThread(thread: object): void;
    }): Promise<unknown>;
    callResult?(callee: string, args: unknown[], targetId: string, options: {
        signal: AbortSignal;
        onThread(thread: object): void;
    }): Promise<Result<unknown>>;
}
export declare const error: (code: string) => {
    ok: false;
    code: string;
};
export declare const success: <T>(value: T) => {
    ok: true;
    value: T;
};
export declare function symbols(host: EventHost): Symbols | undefined;
export declare function functions(host: EventHost): Functions | undefined;
export declare function nativeEvent(host: EventHost, thread: object): {
    detail: unknown;
} | undefined;
export declare function resolve(host: EventHost, targets: TargetIndex, target: Target, event: EventInput): Result<string>;
export declare function invoke(calls: Functions, handler: string, origin: FunctionIdentity, owner: Target, context: Context, attach: (thread: object) => () => void, stop?: (thread: object) => void): Promise<Outcome>;
export {};
