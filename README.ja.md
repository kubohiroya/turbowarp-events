# TurboWarp Events

<img src="assets/block-icon.svg" alt="" width="48" height="48">

[English](README.md) | 日本語

シンボルを使ったデータ付きイベントの送受信、並行受信、動的購読を扱います。 [実装計画](https://github.com/kubohiroya/turbowarp-events/issues/1) に沿って、最初にモジュール版の配送処理を提供します。

## 現在の動作

`installEvents(runtime)` が VM ごとに1つの配送処理を設置します。Named Values の `symbols/v1.resolveFor` が必要です。関数による購読には Named Functions の `function-calls/v1.callResult` も必要です。読込順は問いません。旧版の提供元では対応しない機能だけが利用不可になります。

- 実行中の個体から `forTarget(target)` を取得します。作品から受け取った文字列で実行個体を選ばないでください。送信先の候補は送信開始時に固定し、受信開始時に範囲と生存を再確認します。
- `receive` はホスト用の受信登録です。既定で同時に1件、未開始32件、さらに空き待ち32件を保持します。上限はそれぞれ64、1024、1024です。送信は受理まで、送って待つ操作は完了まで待ちます。受信中の再送は循環判定のため必ず `context.sender` を使います。
- 発生元は `bind` で明示的に結び、`tryEmit` に公開可能なデータだけを渡します。満杯でも待機しません。通常送信は参照を渡し、発生元の通知は送信時の写しを使います。
- 全停止・作品切替で個体のポートが失効します。ホストに実行通知がなければ `reset()` を明示的に呼びます。終了時は `dispose()` で登録を外します。

単体版はサンドボックス外で VM に配送処理を登録します。送信と受信にはイベント用シンボルを指定します。受信ハットごとの同時実行数を設定でき、起動にはホストの Thread 実行ポートを使います。データは実行中の Thread ごとに取得し、Actors の個体宛てハットからも参照できます。受信外では空文字と `OUTSIDE_EVENT` を返します。関数の動的購読は ID で解除できます。ホストは `onChange` で受信先の変化を監視できます。

ビルド後、`SCRATCH_VM_PATH` に Scratch VM のディレクトリ、`LOADER_DIR` に拡張ローダーの `dist/scratch-vm` を指定して `node tests/parallel.vm.mjs` を実行します。コンパイラー有効・無効の両方で並行受信、待機、先入れ先出しを検証します。作品の保存と配布先の検証は後続です。

## ビルドと検証

Node.js 26 と pnpm 11.28.8 を使用します。単体版、マニフェスト、型定義付きの ESM モジュールを生成します。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check
```

## ホストへの接続例

利用できるイベントの ID と実行個体をホストから渡す例です。

```ts
import {installEvents, type EventHost, type Target} from '@kubohiroya/turbowarp-events';

async function example(runtime: EventHost, target: Target, symbolId: string) {
  const service = installEvents(runtime);
  try {
    const port = service.forTarget(target);
    const event = {symbolId};
    const listener = port.receive(event, 'example', ({data}) => { console.log(data); });
    if (!listener.ok) return listener;
    return await port.sendAndWait(event, {amount: 2});
  } finally {
    service.dispose();
  }
}
```

## 関連 Issue

[#442](https://github.com/kubohiroya/turbowarp-plus-packages/issues/442) · [#446](https://github.com/kubohiroya/turbowarp-plus-packages/issues/446) · [#456](https://github.com/kubohiroya/turbowarp-plus-packages/issues/456) · [#457](https://github.com/kubohiroya/turbowarp-plus-packages/issues/457) · [#458](https://github.com/kubohiroya/turbowarp-plus-packages/issues/458) · [#459](https://github.com/kubohiroya/turbowarp-plus-packages/issues/459) · [#460](https://github.com/kubohiroya/turbowarp-plus-packages/issues/460) · [#461](https://github.com/kubohiroya/turbowarp-plus-packages/issues/461) · [#462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462) · [#463](https://github.com/kubohiroya/turbowarp-plus-packages/issues/463) · [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447)

ビルド構成は [turbowarp-extension-template 0.13.5](https://github.com/kubohiroya/turbowarp-extension-template/tree/57bc0de6de4babb5211cc14da9110bed00e1c2a5) を基にしています。[MPL-2.0](LICENSE) で提供します。
