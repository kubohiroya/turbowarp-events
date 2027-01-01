import {failure as error, success} from '@kubohiroya/turbowarp-runtime-adapter/extension';
import {callFunction, functionsOf, resolveSymbol, symbolsOf, type FunctionIdentity} from '@kubohiroya/turbowarp-runtime-adapter/ports';
import type {Context, EventHost, EventInput, Result, Target} from './api.js';
import type {TargetIndex} from './target-index.js';
import type {Outcome} from './receiver-queue.js';

const nativeEventsKey = Symbol.for('@kubohiroya/turbowarp-named-values/events/v1');

export {error, functionsOf as functions, success};

/** Older providers have a menu of events but cannot tell who may use them. */
export const symbols = (host: EventHost) => symbolsOf(host)?.resolveFor && symbolsOf(host);

// The native event service owns its threads. Never install a second provider under its key.
export function nativeEvent(host: EventHost, thread: object): {detail: unknown} | undefined {
  return Reflect.get(host, nativeEventsKey)?.eventOf?.(thread);
}

export function resolve(host: EventHost, targets: TargetIndex, target: Target, event: EventInput): Result<string> {
  if (!targets.has(target)) return error('NO_TARGET');
  const value = typeof event === 'object' && event !== null && 'symbolId' in event
    ? {$symbol: event.symbolId} : event;
  try {
    const result = resolveSymbol(host, value, {callerTargetId: target.id, use: 'event'});
    return result.ok ? success(result.value.id) : error(result.code);
  } catch {
    return error('UNAVAILABLE');
  }
}

export async function invoke(host: EventHost, handler: string, origin: FunctionIdentity, owner: Target, context: Context,
  attach: (thread: object) => () => void): Promise<Outcome> {
  const {signal, data} = context;
  const source = functionsOf(host)?.resolve(handler, owner.id);
  // A legacy name can resolve to a different definition after deletion or a change in scope.
  if (!source || source.targetId !== origin.targetId || source.blockId !== origin.blockId) return 'failed';
  const args = source.parameters && !Object.keys(source.parameters.properties ?? {}).length ? [] : [data];
  let detach: (() => void) | undefined;
  try {
    const result = await callFunction(host, handler, args, owner.id, {signal, onThread(thread) {
      if (!signal.aborted) detach = attach(thread);
    }});
    return result.ok ? 'completed' : result.code === 'CANCELLED' ? 'cancelled' : 'failed';
  } finally {
    detach?.();
  }
}
