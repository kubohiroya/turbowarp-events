import {extensionConfig} from './config.js';
import definitions from './block-definitions.json' with {type: 'json'};
import type {ScratchApi, TurboWarpExtension} from './runtime-api.js';
import type {EventInput, EventPort, Target} from './api.js';
import {EVENTS_PORT, installEvents, type Events} from './event-runtime.js';
import {connectHats} from './vm-hats.js';
import {nativeEvent, symbols} from './providers.js';

type Utility = {target: Target; thread: object};
type Message = {EVENT: EventInput; DATA: unknown};

export class EventsExtension implements TurboWarpExtension {
  private readonly events?: Events;
  private readonly ownsEvents: boolean = false;
  private readonly hats?: ReturnType<typeof connectHats>;
  private errors = new WeakMap<object, string>();

  constructor(private readonly scratch: ScratchApi, readonly api?: EventPort) {
    const runtime = scratch.vm?.runtime;
    if (!runtime || api) return;
    const existing = Reflect.get(runtime, EVENTS_PORT);
    if (existing !== undefined && (existing?.version !== 1 || typeof existing?.forTarget !== 'function')) return;
    this.ownsEvents = !existing;
    const service: Events = existing ?? installEvents(runtime);
    this.events = service;
    this.hats = connectHats(runtime, service, local =>
      scratch.extensions.projectOpcode?.(local) ?? extensionConfig.id + '_' + local);
    runtime.on?.('PROJECT_LOADED', this.reset);
    runtime.on?.('PROJECT_STOP_ALL', this.reset);
  }

  private reset = () => { this.errors = new WeakMap(); };

  dispose() {
    const vm = this.scratch.vm?.runtime;
    if (vm) {
      const off = vm.off ?? vm.removeListener;
      off?.call(vm, 'PROJECT_LOADED', this.reset);
      off?.call(vm, 'PROJECT_STOP_ALL', this.reset);
    }
    this.hats?.dispose();
    if (this.ownsEvents) this.events?.dispose();
    this.reset();
  }

  private get japanese() { return this.scratch.translate.language?.split('-')[0] === 'ja'; }

  getInfo() {
    this.hats?.registerMenus();
    return {
      id: extensionConfig.id, name: this.japanese ? 'イベント' : this.scratch.translate(definitions.extensionName),
      docsURI: extensionConfig.docsURI, blockIconURI: extensionConfig.blockIconURI,
      menus: definitions.menus,
      blocks: definitions.blocks.map(block => ({
        opcode: block.opcode,
        ...(block.blockType === 'EVENT' ? {isEdgeActivated:false} : {}),
        blockType: this.scratch.BlockType[block.blockType as keyof ScratchApi['BlockType']] ?? 'event',
        text: this.japanese ? block.ja : this.scratch.translate(block.text),
        arguments: Object.fromEntries(Object.entries(block.arguments).map(([name, arg]) =>
          [name, {...arg, type: this.scratch.ArgumentType.STRING}]))
      }))
    };
  }

  eventMenu() {
    this.hats?.registerMenus();
    const vm = this.scratch.vm;
    const target = vm?.editingTarget ?? vm?.runtime.getEditingTarget?.();
    const items = vm && target && symbols(vm.runtime)?.menuItems?.(target.id, 'event');
    return items?.length ? items : [{text: this.japanese ? 'イベントなし' : '(no events)', value: ''}];
  }

  hasProvider(): boolean { return this.api != null || !!this.events?.capabilities().events; }
  lastError(_: unknown, util: Utility) { return this.errors.get(util.thread) ?? ''; }

  private result(thread: object, code = '') {
    if (code) this.errors.set(thread, code);
    else this.errors.delete(thread);
  }

  eventData(_: unknown, util: Utility) {
    const context = this.events?.contextFor(util.thread);
    const runtime = this.scratch.vm?.runtime;
    const native = !context && runtime ? nativeEvent(runtime, util.thread) : undefined;
    this.result(util.thread, context || native ? '' : 'OUTSIDE_EVENT');
    return context ? context.data : native ? native.detail : '';
  }

  send(args: Message, util: Utility) { return this.dispatch(args, util, false); }
  sendAndWait(args: Message, util: Utility) { return this.dispatch(args, util, true); }

  private async dispatch({EVENT, DATA}: Message, {target, thread}: Utility, wait: boolean) {
    this.hats?.sync();
    const sender = this.events?.contextFor(thread)?.sender ?? this.events?.forTarget(target) ?? this.api;
    const errors = this.errors;
    if (!sender) return this.result(thread, 'UNAVAILABLE');
    const result = wait ? await sender.sendAndWait(EVENT, DATA) : await sender.send(EVENT, DATA);
    if (this.errors !== errors) return;
    this.result(thread, !result.ok ? result.code :
      'failed' in result.value && result.value.failed ? 'RECEIVER_FAILED' :
        'cancelled' in result.value && result.value.cancelled ? 'CANCELLED' : '');
  }

  subscribe(args: {EVENT: EventInput; FUNCTION: string}, {target, thread}: Utility) {
    const port = this.events?.forTarget(target) ?? this.api;
    const sub = port?.subscribe(args.EVENT, args.FUNCTION);
    this.result(thread, !sub ? 'UNAVAILABLE' : sub.ok ? '' : sub.code);
    return sub?.ok ? sub.value.id : '';
  }

  unsubscribe(args: {HANDLE: string}, {target, thread}: Utility) {
    const port = this.events?.forTarget(target) ?? this.api;
    port?.unsubscribe(args.HANDLE);
    this.result(thread, port ? '' : 'UNAVAILABLE');
  }
}
