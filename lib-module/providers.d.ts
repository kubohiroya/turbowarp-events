import { failure as error, success } from '@kubohiroya/turbowarp-runtime-adapter/extension';
import { functionsOf, type FunctionIdentity } from '@kubohiroya/turbowarp-runtime-adapter/ports';
import type { Context, EventHost, EventInput, Result, Target } from './api.js';
import type { TargetIndex } from './target-index.js';
import type { Outcome } from './receiver-queue.js';
export { error, functionsOf as functions, success };
/** Older providers have a menu of events but cannot tell who may use them. */
export declare const symbols: (host: EventHost) => import("@kubohiroya/turbowarp-runtime-adapter/ports").SymbolsClient | undefined;
export declare function nativeEvent(host: EventHost, thread: object): {
    detail: unknown;
} | undefined;
export declare function resolve(host: EventHost, targets: TargetIndex, target: Target, event: EventInput): Result<string>;
export declare function invoke(host: EventHost, handler: string, origin: FunctionIdentity, owner: Target, context: Context, attach: (thread: object) => () => void): Promise<Outcome>;
