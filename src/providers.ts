import type {EventHost, EventInput, Result, Target} from './api.js';

const symbolsKey = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const functionsKey = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');

interface Symbols {
  registerMenu?(options: {opcode: string; field: string; use: 'event'}): void;
  menuItems?(targetId: string, use: 'event'): {text: string; value: string}[];
  resolveFor(input: unknown, request: {use: 'event'; callerTargetId: string}):
    Result<{kind: string; use: string; id: string}>;
}

interface Functions {
  resolve(callee: string, targetId: string): unknown;
  callResult(callee: string, args: unknown, targetId: string, options: {signal: AbortSignal}):
    Promise<Result<unknown>>;
}

export const error = (code: string) => ({ok: false as const, code});
export const success = <T>(value: T) => ({ok: true as const, value});

// Look up the current providers for each operation to support either load order.
export function symbols(host: EventHost): Symbols | undefined {
  const port: Partial<Symbols> | undefined = Reflect.get(host, symbolsKey);
  if (typeof port?.resolveFor === 'function') return port as Symbols;
}

export function functions(host: EventHost): Functions | undefined {
  const port: Partial<Functions> | undefined = Reflect.get(host, functionsKey);
  if (typeof port?.callResult === 'function' && typeof port.resolve === 'function') return port as Functions;
}

export function resolve(host: EventHost, target: Target, event: EventInput): Result<string> {
  if (!host.targets.includes(target)) return error('NO_TARGET');
  const port = symbols(host);
  if (!port) return error('UNAVAILABLE');
  const value = typeof event === 'object' && event !== null && 'symbolId' in event
    ? {$symbol: event.symbolId} : event;
  try {
    const result = port.resolveFor(value, {callerTargetId: target.id, use: 'event'});
    if (!result.ok) return error(result.code);
    const {id, kind, use} = result.value;
    if (kind !== 'symbol' || use !== 'event') return error('WRONG_USE');
    return typeof id === 'string' && id ? success(id) : error('INVALID_SYMBOL');
  } catch {
    return error('UNAVAILABLE');
  }
}
