import type {Context, EventHost, EventInput, Result, Target} from './api.js';
import type {TargetIndex} from './target-index.js';
import type {Outcome} from './receiver-queue.js';

const symbolsKey = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const functionsKey = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');
const nativeEventsKey = Symbol.for('@kubohiroya/turbowarp-named-values/events/v1');

type Definition = {kind: string; use: string; id: string};
interface Symbols {
  onChange?(listener: () => void): () => void;
  registerMenu?(options: {opcode: string; field: string; use: 'event'}): void;
  menuItems?(targetId: string, use: 'event'): {text: string; value: string}[];
  resolve?(input: unknown): (Definition & {scope: string; ownerId: string}) | undefined;
  resolveFor?(input: unknown, request: {use: 'event'; callerTargetId: string}): Result<Definition>;
}
type FunctionIdentity = {targetId: string; blockId: string};
type FunctionSource = FunctionIdentity & {parameters?: {properties?: object}};
interface Functions {
  resolve(callee: string, targetId: string): FunctionSource | undefined;
  call?(callee: string, args: unknown[], targetId: string, options: {onThread(thread: object): void}): Promise<unknown>;
  callResult?(callee: string, args: unknown[], targetId: string, options: {signal: AbortSignal; onThread(thread: object): void}): Promise<Result<unknown>>;
}

export const error = (code: string) => ({ok: false as const, code});
export const success = <T>(value: T) => ({ok: true as const, value});

// Look up the current providers for each operation to support either load order.
export function symbols(host: EventHost): Symbols | undefined {
  const port: Symbols | undefined = Reflect.get(host, symbolsKey);
  if (typeof port?.resolveFor === 'function' ||
      (typeof port?.resolve === 'function' && typeof port.menuItems === 'function')) return port;
}

export function functions(host: EventHost): Functions | undefined {
  const port: Functions | undefined = Reflect.get(host, functionsKey);
  if (typeof port?.resolve === 'function' &&
      (typeof port.callResult === 'function' || typeof port.call === 'function')) return port;
}

// The native event service owns its threads. Never install a second provider under its key.
export function nativeEvent(host: EventHost, thread: object): {detail: unknown} | undefined {
  return Reflect.get(host, nativeEventsKey)?.eventOf?.(thread);
}

export function resolve(host: EventHost, targets: TargetIndex, target: Target, event: EventInput): Result<string> {
  if (!targets.has(target)) return error('NO_TARGET');
  const port = symbols(host);
  if (!port) return error('UNAVAILABLE');
  const value = typeof event === 'object' && event !== null && 'symbolId' in event
    ? {$symbol: event.symbolId} : event;
  try {
    let symbol: Definition;
    if (port.resolveFor) {
      const result = port.resolveFor(value, {callerTargetId: target.id, use: 'event'});
      if (!result.ok) return error(result.code);
      symbol = result.value;
    } else {
      // The legacy resolve() finds a definition by ID but does not check its visibility.
      const found = port.resolve?.(value);
      if (!found) return error('NOT_FOUND');
      if (found.scope !== 'global') {
        const owner = targets.original(target);
        if (!owner || found.scope !== 'sprite' || found.ownerId !== owner.id) return error('OUT_OF_SCOPE');
      }
      symbol = found;
    }
    if (symbol.kind !== 'symbol' || symbol.use !== 'event') return error('WRONG_USE');
    return typeof symbol.id === 'string' && symbol.id ? success(symbol.id) : error('INVALID_SYMBOL');
  } catch {
    return error('UNAVAILABLE');
  }
}

export async function invoke(calls: Functions, handler: string, origin: FunctionIdentity, owner: Target, context: Context,
  attach: (thread: object) => () => void, stop?: (thread: object) => void): Promise<Outcome> {
  const {signal, data} = context;
  const source = calls.resolve(handler, owner.id);
  // A legacy name can resolve to a different definition after deletion or a change in scope.
  if (!source || source.targetId !== origin.targetId || source.blockId !== origin.blockId) return 'failed';
  const args = source.parameters && !Object.keys(source.parameters.properties ?? {}).length ? [] : [data];
  // Both providers expose the real thread before executing the first block.
  // Only the legacy provider needs the host to stop the thread on abort.
  let detach: (() => void) | undefined;
  let thread: object | undefined;
  const abort = () => { if (thread) stop?.(thread); };
  const onThread = (current: object) => {
    thread = current;
    if (!signal.aborted) detach = attach(current);
    else if (!calls.callResult) abort();
  };
  try {
    if (calls.callResult) {
      const result = await calls.callResult(handler, args, owner.id, {signal, onThread});
      return result.ok ? 'completed' : result.code === 'CANCELLED' ? 'cancelled' : 'failed';
    }
    signal.addEventListener('abort', abort, {once: true});
    await calls.call!(handler, args, owner.id, {onThread});
    return signal.aborted ? 'cancelled' : 'completed';
  } finally {
    signal.removeEventListener('abort', abort);
    detach?.();
  }
}
