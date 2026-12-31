const symbolsKey = Symbol.for('@kubohiroya/turbowarp-named-values/symbols/v1');
const functionsKey = Symbol.for('@kubohiroya/turbowarp-named-functions/function-calls/v1');
export const error = (code) => ({ ok: false, code });
export const success = (value) => ({ ok: true, value });
// Look up the current providers for each operation to support either load order.
export function symbols(host) {
    const port = Reflect.get(host, symbolsKey);
    if (typeof port?.resolveFor === 'function')
        return port;
}
export function functions(host) {
    const port = Reflect.get(host, functionsKey);
    if (typeof port?.callResult === 'function' && typeof port.resolve === 'function')
        return port;
}
export function resolve(host, target, event) {
    if (!host.targets.includes(target))
        return error('NO_TARGET');
    const port = symbols(host);
    if (!port)
        return error('UNAVAILABLE');
    const value = typeof event === 'object' && event !== null && 'symbolId' in event
        ? { $symbol: event.symbolId } : event;
    try {
        const result = port.resolveFor(value, { callerTargetId: target.id, use: 'event' });
        if (!result.ok)
            return error(result.code);
        const { id, kind, use } = result.value;
        if (kind !== 'symbol' || use !== 'event')
            return error('WRONG_USE');
        return typeof id === 'string' && id ? success(id) : error('INVALID_SYMBOL');
    }
    catch {
        return error('UNAVAILABLE');
    }
}
