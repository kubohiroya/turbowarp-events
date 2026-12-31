import type { EventHost, EventInput, Result, Target } from './api.js';
interface Symbols {
    registerMenu?(options: {
        opcode: string;
        field: string;
        use: 'event';
    }): void;
    menuItems?(targetId: string, use: 'event'): {
        text: string;
        value: string;
    }[];
    resolveFor(input: unknown, request: {
        use: 'event';
        callerTargetId: string;
    }): Result<{
        kind: string;
        use: string;
        id: string;
    }>;
}
interface Functions {
    resolve(callee: string, targetId: string): unknown;
    callResult(callee: string, args: unknown, targetId: string, options: {
        signal: AbortSignal;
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
export declare function resolve(host: EventHost, target: Target, event: EventInput): Result<string>;
export {};
