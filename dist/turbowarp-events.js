// Name: TurboWarp Events
// ID: kubohiroyaevents
// Description: Send data with symbol events and manage concurrent receivers and subscriptions.
// By: Hiroya Kubo
// License: MPL-2.0
// Unsandboxed: required

(function (Scratch) {
  'use strict';

// node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/extension.js
/** What every extension of the family needs to describe itself to TurboWarp. No DOM and no VM. */
/** What an entry for bundles says about the extension before there is a host. */
var moduleMetadata = ({ id, unsandboxed }) => Object.freeze({
	formatVersion: 1,
	id,
	unsandboxed: unsandboxed ? "required" : "not-needed"
});
/** For a standalone script, before it registers an extension that cannot work in the sandbox. */
function requireUnsandboxed({ extensions }, { name, unsandboxed }) {
	if (unsandboxed && !extensions.unsandboxed) throw new Error(`${name} must run unsandboxed. When TurboWarp asks to load it, choose to run it without the sandbox.`);
}
var isJapanese = ({ translate }) => /^ja(?:-|$)/i.test(translate?.language ?? "");
/** The opcode that a block has in a project, also in a bundle that renames it. */
var projectOpcode = ({ extensions }, id, opcode) => extensions.projectOpcode?.(opcode) ?? `${id}_${opcode}`;
/** `getInfo` without the menus, from `extension-config.json` and `block-definitions.json`. */
function describeExtension(scratch, config, definitions, japaneseName) {
	const japanese = isJapanese(scratch);
	const typeIn = (types, type) => types[type];
	return {
		id: config.id,
		name: japanese ? japaneseName : scratch.translate(definitions.extensionName),
		docsURI: config.docsURI,
		blockIconURI: config.blockIconURI,
		blocks: definitions.blocks.map((block) => ({
			opcode: block.opcode,
			...block.blockType === "EVENT" ? { isEdgeActivated: false } : {},
			...block.blockType === "LOOP" ? { branchCount: 1 } : {},
			blockType: typeIn(scratch.BlockType, block.blockType) ?? block.blockType.toLowerCase(),
			text: japanese ? block.ja : scratch.translate(block.text),
			arguments: Object.fromEntries(Object.entries(block.arguments).map(([name, argument]) => [name, {
				...argument,
				type: typeIn(scratch.ArgumentType, argument.type)
			}]))
		}))
	};
}
/** Listens until the returned function is called. Does nothing without a runtime. */
function listen(runtime, listeners) {
	for (const [event, listener] of Object.entries(listeners)) runtime?.on?.(event, listener);
	return () => {
		const off = runtime?.off ?? runtime?.removeListener;
		for (const [event, listener] of Object.entries(listeners)) off?.call(runtime, event, listener);
	};
}
/** The two outcomes of an operation that does not throw. */
var success = (value) => ({
	ok: true,
	value
});
var failure = (code) => ({
	ok: false,
	code
});
// src/config.ts
var extensionConfig = Object.freeze({
	id: "kubohiroyaevents",
	slug: "turbowarp-events",
	name: "TurboWarp Events",
	description: "Send data with symbol events and manage concurrent receivers and subscriptions.",
	author: "Hiroya Kubo",
	license: "MPL-2.0",
	unsandboxed: true,
	docsURI: "https://github.com/kubohiroya/turbowarp-events#readme",
	blockIconURI: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0OCA0OCI+PHJlY3Qgd2lkdGg9IjQ4IiBoZWlnaHQ9IjQ4IiByeD0iMTIiIGZpbGw9IiM2RDQyQkQiLz48ZyBzdHJva2U9IndoaXRlIiBmaWxsPSJub25lIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiIHN0cm9rZS13aWR0aD0iMyI+PHBhdGggZD0iTTI2IDYgMTIgMjZoMTBsLTEgMTYgMTUtMjJIMjVaIi8+PC9nPjwvc3ZnPgo="
});
// node_modules/.pnpm/@kubohiroya+turbowarp-runtime-adapter@0.8.1/node_modules/@kubohiroya/turbowarp-runtime-adapter/dist/ports.js
/**
* How an extension uses the symbols of Named Values and the functions of Named Functions. Those two decide who may use
* what; nothing here repeats their rules. Ports are looked up at each use, so the order of loading does not matter.
*/
var SYMBOLS_PORT = Symbol.for("@kubohiroya/turbowarp-named-values/symbols/v1");
var FUNCTION_CALLS_PORT = Symbol.for("@kubohiroya/turbowarp-named-functions/function-calls/v1");
/** Undefined without Named Values. */
var symbolsOf = (runtime) => runtime && Reflect.get(runtime, SYMBOLS_PORT);
/** Undefined when Named Functions is missing or too old to report failure and cancellation. */
function functionsOf(runtime) {
	const port = runtime && Reflect.get(runtime, FUNCTION_CALLS_PORT);
	return typeof port?.callResult === "function" ? port : void 0;
}
/** The symbol that the value stands for, if a script of the target may use it. */
function resolveSymbol(runtime, value, caller) {
	return symbolsOf(runtime)?.resolveFor?.(value, caller) ?? failure("UNAVAILABLE");
}
/** Calls a function as a script of the target would. Never rejects. */
function callFunction(runtime, callee, args, targetId, options) {
	return functionsOf(runtime)?.callResult(callee, args, targetId, options) ?? Promise.resolve(failure("UNAVAILABLE"));
}
/** The events that the sprite in the editor can use, for a dynamic menu. Never empty, as ScratchBlocks needs an item. */
function eventMenu(scratch) {
	const { vm } = scratch;
	const runtime = vm?.runtime;
	const target = vm?.editingTarget ?? runtime?.getEditingTarget?.();
	const items = target && symbolsOf(runtime)?.menuItems?.(target.id, "event");
	return items?.length ? items : [{
		text: isJapanese(scratch) ? "イベントなし" : "(no events)",
		value: ""
	}];
}
/**
* Registers the menus of events once with each Named Values that turns up. Call the returned function whenever the
* blocks may be shown; it gives the port. The editor then offers to make an event from those menus.
*/
function eventMenus(menus, onProvider) {
	let known;
	return (runtime) => {
		const port = symbolsOf(runtime);
		if (port !== known) {
			known = port;
			onProvider?.(port);
			for (const menu of menus) port?.registerMenu?.({
				...menu,
				use: "event"
			});
		}
		return port;
	};
}
var block_definitions_default = {
	extensionName: "Events",
	blocks: [
		{
			"opcode": "hasProvider",
			"blockType": "BOOLEAN",
			"text": "Events API connected?",
			"ja": "イベント API に接続している",
			"arguments": {}
		},
		{
			"opcode": "send",
			"blockType": "COMMAND",
			"text": "send [EVENT] with [DATA]",
			"ja": "イベント [EVENT] をデータ [DATA] とともに送る",
			"arguments": {
				"EVENT": {
					"type": "STRING",
					"menu": "events"
				},
				"DATA": {
					"type": "STRING",
					"defaultValue": ""
				}
			}
		},
		{
			"opcode": "sendAndWait",
			"blockType": "COMMAND",
			"text": "send [EVENT] with [DATA] and wait",
			"ja": "イベント [EVENT] をデータ [DATA] とともに送って待つ",
			"arguments": {
				"EVENT": {
					"type": "STRING",
					"menu": "events"
				},
				"DATA": {
					"type": "STRING",
					"defaultValue": ""
				}
			}
		},
		{
			"opcode": "whenReceived",
			"blockType": "EVENT",
			"text": "when [EVENT] arrives, run up to [N] at once",
			"ja": "イベント [EVENT] が届くたびに [N] 件まで同時に実行",
			"arguments": {
				"EVENT": {
					"type": "STRING",
					"menu": "received"
				},
				"N": {
					"type": "STRING",
					"menu": "limits"
				}
			}
		},
		{
			"opcode": "eventData",
			"blockType": "REPORTER",
			"text": "received data @event",
			"ja": "受信データ @event",
			"arguments": {}
		},
		{
			"opcode": "subscribe",
			"blockType": "REPORTER",
			"text": "subscribe [FUNCTION] to [EVENT]",
			"ja": "イベント [EVENT] に [FUNCTION] を登録する",
			"arguments": {
				"FUNCTION": {
					"type": "STRING",
					"defaultValue": ""
				},
				"EVENT": {
					"type": "STRING",
					"menu": "events"
				}
			}
		},
		{
			"opcode": "unsubscribe",
			"blockType": "COMMAND",
			"text": "unsubscribe [HANDLE]",
			"ja": "購読 [HANDLE] を解除する",
			"arguments": { "HANDLE": {
				"type": "STRING",
				"defaultValue": ""
			} }
		},
		{
			"opcode": "lastError",
			"blockType": "REPORTER",
			"text": "last event error",
			"ja": "直前のイベントエラー",
			"arguments": {}
		}
	],
	menus: {
		"events": {
			"acceptReporters": true,
			"items": "eventMenu"
		},
		"received": {
			"acceptReporters": false,
			"items": "eventMenu"
		},
		"limits": {
			"acceptReporters": false,
			"items": [
				"1",
				"2",
				"3",
				"4",
				"8",
				"16",
				"32",
				"64"
			]
		}
	}
};
// src/providers.ts
var nativeEventsKey = Symbol.for("@kubohiroya/turbowarp-named-values/events/v1");
/** Older providers have a menu of events but cannot tell who may use them. */
var symbols = (host) => symbolsOf(host)?.resolveFor && symbolsOf(host);
function nativeEvent(host, thread) {
	return Reflect.get(host, nativeEventsKey)?.eventOf?.(thread);
}
function resolve(host, targets, target, event) {
	if (!targets.has(target)) return failure("NO_TARGET");
	const value = typeof event === "object" && event !== null && "symbolId" in event ? { $symbol: event.symbolId } : event;
	try {
		const result = resolveSymbol(host, value, {
			callerTargetId: target.id,
			use: "event"
		});
		return result.ok ? success(result.value.id) : failure(result.code);
	} catch {
		return failure("UNAVAILABLE");
	}
}
async function invoke(host, handler, origin, owner, context, attach) {
	const { signal, data } = context;
	const source = functionsOf(host)?.resolve(handler, owner.id);
	if (!source || source.targetId !== origin.targetId || source.blockId !== origin.blockId) return "failed";
	const args = source.parameters && !Object.keys(source.parameters.properties ?? {}).length ? [] : [data];
	let detach;
	try {
		const result = await callFunction(host, handler, args, owner.id, {
			signal,
			onThread(thread) {
				if (!signal.aborted) detach = attach(thread);
			}
		});
		return result.ok ? "completed" : result.code === "CANCELLED" ? "cancelled" : "failed";
	} finally {
		detach?.();
	}
}
// src/target-index.ts
/** The VM appends new targets after targetWasCreated and replaces the array on removal. */
var TargetIndex = class {
	constructor(host) {
		this.host = host;
		this.length = 0;
		this.positions = /* @__PURE__ */ new WeakMap();
		this.removed = /* @__PURE__ */ new WeakSet();
	}
	reset() {
		this.list = void 0;
		this.removed = /* @__PURE__ */ new WeakSet();
	}
	sync() {
		const targets = this.host.targets;
		if (targets !== this.list || targets.length < this.length) {
			this.list = targets;
			this.length = 0;
			this.positions = /* @__PURE__ */ new WeakMap();
		}
		for (; this.length < targets.length; this.length++) {
			const target = targets[this.length];
			if (this.removed.has(target)) continue;
			this.positions.set(target, this.length);
		}
		return targets;
	}
	has(target) {
		const targets = this.sync();
		const slot = this.positions.get(target);
		if (slot === void 0) return false;
		if (targets[slot] === target) return true;
		this.list = void 0;
		this.sync();
		return this.positions.has(target);
	}
	isRemoved(target) {
		return this.removed.has(target);
	}
	remove(target) {
		this.removed.add(target);
		this.positions.delete(target);
		this.list = void 0;
	}
};
// src/receiver-queue.ts
var ReceiverCancelled = class extends Error {};
function limits(options) {
	const { concurrency = 1, capacity = 32, waiters = 32 } = options;
	if (![
		concurrency,
		capacity,
		waiters
	].every(Number.isSafeInteger) || concurrency < 1 || concurrency > 64 || capacity < 0 || capacity > 1024 || waiters < 0 || waiters > 1024) return;
	return {
		concurrency,
		capacity,
		waiters
	};
}
function deferred() {
	let resolve;
	return {
		promise: new Promise((accept) => {
			resolve = accept;
		}),
		resolve
	};
}
var Execution = class {
	constructor(run, queue, origin) {
		this.run = run;
		this.queue = queue;
		this.origin = origin;
		this.controller = new AbortController();
		this.waiting = /* @__PURE__ */ new Set();
		this.accepted = deferred();
		this.finished = deferred();
	}
};
function dependsOn(job, caller, path) {
	if (job === caller) return true;
	if (path.has(job)) return false;
	path.add(job);
	const result = job.queue.active.has(job) ? [...job.waiting].some((child) => dependsOn(child, caller, path)) : job.queue.blockedBy(caller, path);
	path.delete(job);
	return result;
}
var ReceiverQueue = class {
	constructor(limits) {
		this.limits = limits;
		this.active = /* @__PURE__ */ new Set();
		this.pending = [];
		this.waiting = [];
		this.closed = false;
	}
	get full() {
		return this.active.size >= this.limits.concurrency && this.pending.length >= this.limits.capacity;
	}
	blockedBy(caller, path = /* @__PURE__ */ new Set()) {
		return this.active.size >= this.limits.concurrency && [...this.active].every((job) => dependsOn(job, caller, path));
	}
	refusal(caller, waitForFinish, canWait) {
		if (this.closed || caller?.controller.signal.aborted) return "CANCELLED";
		if (caller && (waitForFinish || this.full) && this.blockedBy(caller)) return "CIRCULAR_WAIT";
		if (this.full && (!canWait || this.waiting.length >= this.limits.waiters)) return "FULL";
	}
	submit(origin, run, caller, waitForFinish = false) {
		const job = new Execution(run, this, origin);
		if (caller && (waitForFinish || this.full)) {
			caller.waiting.add(job);
			const release = () => {
				caller.waiting.delete(job);
			};
			if (waitForFinish) job.finished.promise.then(release);
			else job.accepted.promise.then(release);
		}
		if (this.full) this.waiting.push(job);
		else this.admit(job);
		return {
			accepted: job.accepted.promise,
			finished: job.finished.promise
		};
	}
	admit(job) {
		job.accepted.resolve(true);
		if (this.active.size < this.limits.concurrency) this.start(job);
		else this.pending.push(job);
	}
	start(job) {
		this.active.add(job);
		Promise.resolve().then(() => job.controller.signal.aborted ? "cancelled" : job.run(job)).then((outcome) => this.finish(job, outcome), (error) => this.finish(job, error instanceof ReceiverCancelled ? "cancelled" : "failed"));
	}
	finish(job, outcome) {
		if (!this.active.delete(job)) return;
		job.finished.resolve(outcome);
		job.waiting.clear();
		this.drain();
	}
	drain() {
		while (this.pending.length && this.active.size < this.limits.concurrency) this.start(this.pending.shift());
		while (this.waiting.length && !this.full) this.admit(this.waiting.shift());
	}
	cancelFrom(origin) {
		this.cancel((job) => job.origin === origin);
	}
	cancelAll() {
		this.cancel(() => true);
	}
	close() {
		if (this.closed) return;
		this.closed = true;
		this.cancelAll();
	}
	cancel(matches) {
		const jobs = [...this.active].filter(matches);
		for (const job of jobs) this.active.delete(job);
		for (const list of [this.pending, this.waiting]) for (let i = list.length - 1; i >= 0; i--) if (matches(list[i])) jobs.push(...list.splice(i, 1));
		this.drain();
		for (const job of jobs) {
			job.accepted.resolve(false);
			job.finished.resolve("cancelled");
			job.waiting.clear();
			job.controller.abort();
		}
	}
};
// src/event-runtime.ts
var EVENTS_PORT = Symbol.for("@kubohiroya/turbowarp-events/events/v1");
/** Install once per VM. Independent bundles discover the same service via EVENTS_PORT. */
function installEvents(host) {
	if (Reflect.has(host, EVENTS_PORT)) throw new Error("Event provider already installed");
	const targets = new TargetIndex(host);
	const entries = /* @__PURE__ */ new Set();
	const targeted = /* @__PURE__ */ new Map();
	let targetedProvider = symbols(host);
	const bindings = /* @__PURE__ */ new Set();
	const ports = /* @__PURE__ */ new Map();
	const observers = /* @__PURE__ */ new Set();
	let contexts = /* @__PURE__ */ new WeakMap();
	let pending = false;
	function changed() {
		if (pending || !observers.size) return;
		pending = true;
		Promise.resolve().then(() => {
			pending = false;
			for (const listener of [...observers]) {
				if (!observers.has(listener)) continue;
				try {
					listener();
				} catch {}
			}
		});
	}
	let sequence = 0;
	let registrationEpoch = 0;
	let disposed = false;
	let resetting = false;
	function checkProvider() {
		const current = Reflect.get(host, EVENTS_PORT) === events ? symbols(host) : void 0;
		if (current === targetedProvider) return;
		targetedProvider = current;
		changed();
		for (const bySymbol of targeted.values()) for (const hats of bySymbol.values()) for (const entry of hats.values()) entry.queue.cancelAll();
	}
	function forTarget(owner) {
		const existing = ports.get(owner);
		if (existing) return existing;
		const owned = /* @__PURE__ */ new Set();
		const outgoing = /* @__PURE__ */ new Map();
		const live = () => !disposed && !resetting && ports.get(owner) === port && targets.has(owner);
		function lookup(input) {
			checkProvider();
			return live() ? resolve(host, targets, owner, input) : failure("NO_TARGET");
		}
		function remove(entry) {
			if (!owned.delete(entry)) return false;
			entries.delete(entry);
			const { kind, symbolId, receiverId } = entry.info;
			if (kind === "targeted") {
				const bySymbol = targeted.get(owner);
				const hats = bySymbol.get(symbolId);
				hats.delete(receiverId);
				if (!hats.size) bySymbol.delete(symbolId);
				if (!bySymbol.size) targeted.delete(owner);
			}
			entry.queue.close();
			changed();
			return true;
		}
		function register(symbolId, receiverId, kind, options, handle) {
			const settings = limits(options);
			if (!settings) return failure("INVALID_LIMIT");
			const entry = {
				owner,
				info: Object.freeze({
					symbolId,
					ownerId: owner.id,
					receiverId,
					kind
				}),
				queue: new ReceiverQueue(settings),
				handle
			};
			if (kind === "targeted") {
				const bySymbol = targeted.get(owner) ?? /* @__PURE__ */ new Map();
				const hats = bySymbol.get(symbolId) ?? /* @__PURE__ */ new Map();
				if (hats.has(receiverId)) return failure("DUPLICATE");
				hats.set(receiverId, entry);
				bySymbol.set(symbolId, hats);
				targeted.set(owner, bySymbol);
			}
			owned.add(entry);
			entries.add(entry);
			changed();
			return success(entry);
		}
		function matches(entry, symbolId) {
			if (entry.info.symbolId !== symbolId) return false;
			const resolved = resolve(host, targets, entry.owner, { symbolId });
			return resolved.ok && resolved.value === symbolId;
		}
		function candidates(id, target) {
			if (target) {
				const hats = targeted.get(target)?.get(id);
				return hats ? Array.from(hats.values()) : [];
			}
			return [...entries].filter((entry) => entry.info.kind !== "targeted" && matches(entry, id));
		}
		function work(entry, deliveryId, data) {
			return (job) => {
				const symbolId = entry.info.symbolId;
				const sender = lookup({ symbolId });
				if (!sender.ok || sender.value !== symbolId || !matches(entry, symbolId) || job.controller.signal.aborted) return "cancelled";
				return entry.handle(Object.freeze({
					...entry.info,
					deliveryId,
					data,
					signal: job.controller.signal,
					sender: Object.freeze(makeSender(entry.owner, job))
				}));
			};
		}
		function submit(entry, id, data, caller, wait = false) {
			const queue = entry.queue;
			const ticket = queue.submit(port, work(entry, id, data), caller, wait);
			outgoing.set(queue, (outgoing.get(queue) ?? 0) + 1);
			ticket.finished.then(() => {
				const remaining = outgoing.get(queue) - 1;
				if (remaining) outgoing.set(queue, remaining);
				else outgoing.delete(queue);
			});
			return ticket;
		}
		async function dispatch(event, data, wait, caller, target) {
			if (caller && !caller.queue.active.has(caller)) return failure("CANCELLED");
			const symbol = lookup(event);
			if (!symbol.ok) return symbol;
			if (target) {
				if (!targetedProvider) return failure("UNAVAILABLE");
				const dest = resolve(host, targets, target, { symbolId: symbol.value });
				if (!dest.ok) return dest;
				if (dest.value !== symbol.value) return failure("INVALID_SYMBOL");
			}
			const snapshot = candidates(symbol.value, target);
			for (const { queue } of snapshot) {
				const reason = queue.refusal(caller, wait, true);
				if (reason) return failure(reason);
			}
			const id = "delivery-" + ++sequence;
			const tickets = snapshot.map((entry) => submit(entry, id, data, caller, wait));
			const admitted = await Promise.all(tickets.map((ticket) => ticket.accepted));
			const result = {
				id,
				accepted: 0,
				completed: 0,
				failed: 0,
				cancelled: 0
			};
			for (const accepted of admitted) if (accepted) result.accepted++;
			else result.cancelled++;
			if (wait) (await Promise.all(tickets.map((ticket) => ticket.finished))).forEach((outcome, i) => {
				if (admitted[i]) result[outcome]++;
			});
			return success(result);
		}
		function inspect(event, dynamic) {
			const symbol = lookup(event);
			if (!symbol.ok) return symbol;
			if (dynamic && !functionsOf(host)) return failure("UNAVAILABLE");
			return success(Object.freeze([...entries].filter((entry) => matches(entry, symbol.value) && entry.info.kind === "subscription" === dynamic).map((entry) => entry.info)));
		}
		const port = {
			send: (event, data) => dispatch(event, data, false),
			sendAndWait: (event, data) => dispatch(event, data, true),
			deliverTo: (target, event, data) => target ? dispatch(event, data, false, void 0, target) : Promise.resolve(failure("NO_TARGET")),
			receive(event, blockId, receiver, options = {}) {
				const symbol = lookup(event);
				if (!symbol.ok) return symbol;
				if (options.targeted && !targetedProvider) return failure("UNAVAILABLE");
				const kind = options.targeted ? "targeted" : "hat";
				if (kind === "hat") {
					for (const { info } of owned) if (info.kind === kind && info.receiverId === blockId && info.symbolId === symbol.value) return failure("DUPLICATE");
				}
				const entry = register(symbol.value, blockId, kind, options, async (context) => {
					await receiver(context);
					return "completed";
				});
				return entry.ok ? success(() => {
					remove(entry.value);
				}) : entry;
			},
			receivers: (event) => inspect(event, false),
			subscriptions: (event) => inspect(event, true),
			subscribe(event, handler, options = {}) {
				const symbol = lookup(event);
				if (!symbol.ok) return symbol;
				const calls = functionsOf(host);
				if (!calls) return failure("UNAVAILABLE");
				if (typeof handler !== "string") return failure("INVALID_FUNCTION");
				let origin;
				try {
					const source = calls.resolve(handler, owner.id);
					if (!source) return failure("NOT_FOUND");
					const { targetId, blockId } = source;
					origin = {
						targetId,
						blockId
					};
				} catch {
					return failure("INVALID_FUNCTION");
				}
				const id = "subscription-" + ++sequence;
				const entry = register(symbol.value, id, "subscription", options, (context) => {
					if (functionsOf(host) !== calls) return Promise.resolve("cancelled");
					return invoke(host, handler, origin, owner, context, (thread) => events.attachContext(thread, context));
				});
				if (!entry.ok) return entry;
				const key = Array.from(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
				const registered = entry.value;
				registered.subscriptionKey = key;
				return success(Object.freeze({ id: key }));
			},
			unsubscribe(id) {
				if (!live()) return false;
				for (const entry of owned) if (entry.info.kind === "subscription" && entry.subscriptionKey === id) return remove(entry);
				return false;
			},
			sources(event) {
				const symbol = lookup(event);
				if (!symbol.ok) return symbol;
				return success(Object.freeze([...bindings].filter((b) => b.symbolId === symbol.value && resolve(host, targets, b.owner, { symbolId: b.symbolId }).ok).map((b) => Object.freeze({
					sourceId: b.sourceId,
					ownerId: b.owner.id,
					symbolId: b.symbolId
				}))));
			},
			bind(source, event) {
				const symbol = lookup(event);
				if (!symbol.ok) return symbol;
				for (const binding of bindings) if (binding.source === source && binding.owner === owner && binding.symbolId === symbol.value) return success(binding.release);
				const release = () => {
					if (bindings.delete(binding)) changed();
				};
				const binding = {
					owner,
					source,
					sourceId: "source-" + ++sequence,
					symbolId: symbol.value,
					release
				};
				bindings.add(binding);
				changed();
				return success(release);
			},
			tryEmit(source, data) {
				const result = {
					accepted: 0,
					full: 0,
					unavailable: 0
				};
				const found = live() ? [...bindings].filter((b) => b.owner === owner && b.source === source) : [];
				if (!found.length) return {
					...result,
					unavailable: 1
				};
				let payload;
				try {
					payload = structuredClone(data);
				} catch {
					return {
						...result,
						unavailable: found.length
					};
				}
				for (const binding of found) {
					const { symbolId } = binding;
					if (!bindings.has(binding) || !lookup({ symbolId }).ok) {
						result.unavailable++;
						continue;
					}
					const id = "delivery-" + ++sequence;
					for (const entry of candidates(symbolId)) {
						if (entry.queue.refusal(void 0, false, false)) {
							result.full++;
							continue;
						}
						submit(entry, id, payload);
						result.accepted++;
					}
				}
				return result;
			},
			dispose() {
				if (ports.get(owner) !== port) return;
				ports.delete(owner);
				if (!resetting && !targets.isRemoved(owner)) registrationEpoch++;
				for (const binding of bindings) if (binding.owner === owner) binding.release();
				for (const entry of owned) remove(entry);
				if (!resetting) for (const queue of outgoing.keys()) queue.cancelFrom(port);
			}
		};
		if (!disposed && !resetting && targets.has(owner)) {
			ports.set(owner, port);
			dispatchers.set(owner, dispatch);
		}
		return Object.freeze(port);
	}
	const dispatchers = /* @__PURE__ */ new WeakMap();
	function makeSender(target, job) {
		const dispatch = dispatchers.get(target);
		return {
			send: (event, data) => dispatch(event, data, false, job),
			sendAndWait: (event, data) => dispatch(event, data, true, job)
		};
	}
	function reset() {
		if (resetting) return;
		resetting = true;
		registrationEpoch++;
		targets.reset();
		contexts = /* @__PURE__ */ new WeakMap();
		changed();
		try {
			for (const port of [...ports.values()]) port.dispose();
		} finally {
			resetting = false;
		}
	}
	const removeTarget = (target) => {
		if (!target) return;
		targets.remove(target);
		ports.get(target)?.dispose();
	};
	let stop = () => void 0;
	const events = {
		version: 1,
		forTarget,
		reset,
		get registrationEpoch() {
			return registrationEpoch;
		},
		onChange(listener) {
			if (!disposed) observers.add(listener);
			return () => {
				observers.delete(listener);
			};
		},
		attachContext(thread, context) {
			if (disposed || context.signal.aborted || contexts.has(thread)) throw Error("Invalid event thread");
			contexts.set(thread, context);
			return () => {
				if (contexts.get(thread) === context) contexts.delete(thread);
			};
		},
		contextFor(thread) {
			const context = contexts.get(thread);
			return context?.signal.aborted ? void 0 : context;
		},
		capabilities() {
			checkProvider();
			const events = !disposed && !!symbols(host);
			return {
				events,
				targeted: events && !!targetedProvider,
				dynamicSubscription: events && !!functionsOf(host)
			};
		},
		dispose() {
			if (disposed) return;
			disposed = true;
			observers.clear();
			reset();
			stop();
			if (Reflect.get(host, EVENTS_PORT) === events) Reflect.deleteProperty(host, EVENTS_PORT);
		}
	};
	Object.freeze(events);
	Object.defineProperty(host, EVENTS_PORT, {
		value: events,
		configurable: true
	});
	if (host.off || host.removeListener) stop = listen(host, {
		PROJECT_STOP_ALL: reset,
		PROJECT_LOADED: reset,
		PROJECT_START: reset,
		targetWasRemoved: removeTarget,
		BEFORE_EXECUTE: checkProvider
	});
	return events;
}
// src/vm-hats.ts
/** Index top-level event hats without evaluating a script or restarting an existing thread. */
function connectHats(vm, service, opcode) {
	const hats = /* @__PURE__ */ new Map();
	const running = /* @__PURE__ */ new Map();
	const targets = new TargetIndex(vm);
	let stopWatching;
	let dirty = true;
	let previous;
	let count = 0;
	let epoch;
	let launchable = false;
	const invalidate = () => {
		dirty = true;
	};
	const hat = opcode("whenReceived");
	const menus = eventMenus([{
		opcode: hat,
		field: "EVENT"
	}, {
		opcode: opcode("menu_events"),
		field: "events"
	}], (provider) => {
		stopWatching?.();
		dirty = true;
		stopWatching = provider?.onChange?.(invalidate);
	});
	const registerMenus = () => {
		menus(vm);
	};
	function launch(target, blockId, context) {
		const engine = vm.getThreadExecutionPort?.();
		if (!engine || !vm.threads) throw Error("UNAVAILABLE");
		const thread = engine.startScript(blockId, target);
		const detach = service.attachContext(thread, context);
		return new Promise((done, fail) => {
			const finish = () => {
				if (!running.delete(thread)) return;
				context.signal.removeEventListener("abort", abort);
				detach();
				if (thread.isKilled) fail(new ReceiverCancelled());
				else done();
			};
			const abort = () => {
				try {
					vm._stopThread?.(thread);
				} finally {
					finish();
				}
			};
			running.set(thread, finish);
			context.signal.addEventListener("abort", abort, { once: true });
			if (context.signal.aborted) abort();
		});
	}
	function sync() {
		registerMenus();
		const current = vm.targets;
		const ready = !!vm.threads && !!vm.getThreadExecutionPort;
		const rebuild = dirty || previous !== current || count > current.length || launchable !== ready || epoch !== service.registrationEpoch || service.registrationEpoch === void 0;
		if (!rebuild && count === current.length) return;
		const start = rebuild ? 0 : count;
		dirty = false;
		epoch = service.registrationEpoch;
		launchable = ready;
		previous = current;
		count = current.length;
		if (rebuild) {
			targets.reset();
			for (const [target, registrations] of hats) {
				if (targets.has(target)) continue;
				hats.delete(target);
				for (const entry of registrations.values()) entry.remove();
			}
		}
		for (let i = start; i < count; i++) {
			const target = current[i];
			const blocks = target.blocks;
			const registrations = hats.get(target) ?? /* @__PURE__ */ new Map();
			const seen = /* @__PURE__ */ new Set();
			if (symbolsOf(vm) && blocks?.getScripts && launchable) for (const blockId of blocks.getScripts()) {
				const block = blocks.getBlock(blockId);
				if (block?.opcode !== hat) continue;
				const value = block.fields?.EVENT?.value;
				const concurrency = Number(block.fields?.N?.value ?? 1);
				if (typeof value !== "string") continue;
				const result = resolve(vm, targets, target, value);
				if (!result.ok) continue;
				const port = service.forTarget(target);
				const before = registrations.get(blockId);
				seen.add(blockId);
				if (before?.port === port && before.id === result.value && before.concurrency === concurrency) continue;
				before?.remove();
				registrations.delete(blockId);
				const registration = port.receive({ symbolId: result.value }, blockId, (context) => launch(target, blockId, context), { concurrency });
				if (registration.ok) registrations.set(blockId, {
					port,
					id: result.value,
					concurrency,
					remove: registration.value
				});
			}
			for (const [blockId, entry] of registrations) {
				if (seen.has(blockId)) continue;
				registrations.delete(blockId);
				entry.remove();
			}
			if (registrations.size) hats.set(target, registrations);
			else hats.delete(target);
		}
	}
	function step() {
		if (!running.size) return;
		const active = new Set(vm.threads);
		for (const [thread, finish] of running) if (thread.isKilled || !active.has(thread)) finish();
	}
	const stop = listen(vm, {
		BEFORE_EXECUTE: sync,
		AFTER_EXECUTE: step,
		PROJECT_CHANGED: invalidate,
		PROJECT_LOADED: invalidate,
		PROJECT_STOP_ALL: invalidate,
		PROJECT_START: invalidate,
		targetWasRemoved: invalidate
	});
	sync();
	return {
		sync,
		registerMenus,
		dispose() {
			stop();
			stopWatching?.();
			for (const registrations of hats.values()) for (const entry of registrations.values()) entry.remove();
			hats.clear();
		}
	};
}
// src/extension.ts
var EventsExtension = class {
	constructor(scratch, api) {
		this.scratch = scratch;
		this.api = api;
		this.ownsEvents = false;
		this.stop = () => void 0;
		this.errors = /* @__PURE__ */ new WeakMap();
		this.reset = () => {
			this.errors = /* @__PURE__ */ new WeakMap();
		};
		const runtime = scratch.vm?.runtime;
		if (!runtime || api) return;
		const existing = Reflect.get(runtime, EVENTS_PORT);
		if (existing !== void 0 && (existing?.version !== 1 || typeof existing?.forTarget !== "function")) return;
		this.ownsEvents = !existing;
		const service = existing ?? installEvents(runtime);
		this.events = service;
		this.hats = connectHats(runtime, service, (local) => projectOpcode(scratch, extensionConfig.id, local));
		this.stop = listen(runtime, {
			PROJECT_LOADED: this.reset,
			PROJECT_STOP_ALL: this.reset
		});
	}
	dispose() {
		this.stop();
		this.hats?.dispose();
		if (this.ownsEvents) this.events?.dispose();
		this.reset();
	}
	getInfo() {
		this.hats?.registerMenus();
		return {
			...describeExtension(this.scratch, extensionConfig, block_definitions_default, "イベント"),
			menus: block_definitions_default.menus
		};
	}
	eventMenu() {
		this.hats?.registerMenus();
		return eventMenu(this.scratch);
	}
	hasProvider() {
		return this.api != null || !!this.events?.capabilities().events;
	}
	lastError(_, util) {
		return this.errors.get(util.thread) ?? "";
	}
	result(thread, code = "") {
		if (code) this.errors.set(thread, code);
		else this.errors.delete(thread);
	}
	eventData(_, util) {
		const context = this.events?.contextFor(util.thread);
		const runtime = this.scratch.vm?.runtime;
		const native = !context && runtime ? nativeEvent(runtime, util.thread) : void 0;
		this.result(util.thread, context || native ? "" : "OUTSIDE_EVENT");
		return context ? context.data : native ? native.detail : "";
	}
	send(args, util) {
		return this.dispatch(args, util, false);
	}
	sendAndWait(args, util) {
		return this.dispatch(args, util, true);
	}
	async dispatch({ EVENT, DATA }, { target, thread }, wait) {
		this.hats?.sync();
		const sender = this.events?.contextFor(thread)?.sender ?? this.events?.forTarget(target) ?? this.api;
		const errors = this.errors;
		if (!sender) return this.result(thread, "UNAVAILABLE");
		const result = wait ? await sender.sendAndWait(EVENT, DATA) : await sender.send(EVENT, DATA);
		if (this.errors !== errors) return;
		this.result(thread, !result.ok ? result.code : "failed" in result.value && result.value.failed ? "RECEIVER_FAILED" : "cancelled" in result.value && result.value.cancelled ? "CANCELLED" : "");
	}
	subscribe(args, { target, thread }) {
		const sub = (this.events?.forTarget(target) ?? this.api)?.subscribe(args.EVENT, args.FUNCTION);
		this.result(thread, !sub ? "UNAVAILABLE" : sub.ok ? "" : sub.code);
		return sub?.ok ? sub.value.id : "";
	}
	unsubscribe(args, { target, thread }) {
		const port = this.events?.forTarget(target) ?? this.api;
		port?.unsubscribe(args.HANDLE);
		this.result(thread, port ? "" : "UNAVAILABLE");
	}
};
moduleMetadata(extensionConfig);
/** The host owns the provider and registers the extension explicitly. */
function createExtension(scratch, api) {
	return new EventsExtension(scratch, api);
}
// src/index.ts
requireUnsandboxed(Scratch, extensionConfig);
Scratch.extensions.register(createExtension(Scratch));

})(Scratch);
