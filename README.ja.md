# TurboWarp Events

<img src="assets/block-icon.svg" alt="" width="48" height="48">

[English](README.md) | 日本語

シンボルを使ったデータ付きイベントの送受信、並行受信、動的購読を扱います。

単体版 `dist/turbowarp-events.js` はサンドボックス外で実行します。カタログには Named Values を依存先として指定しています。シンボルを使うには同じ作品で Named Values を読み込んでください。関数を購読させる場合は Named Functions も追加します。作品に保存する拡張 ID は `kubohiroyaevents` です。

## 現在の動作

`installEvents(runtime)` が VM ごとに配送処理を登録します。そのスプライトがイベントを使えるかどうかは、Named Values（0.11.0以降）の `symbols/v1.resolveFor` が判定します。関数購読は Named Functions（0.30.0以降）の `function-calls/v1.callResult` を使い、失敗と中断の判定も任せます。受信データは、最初のブロックを実行する前に `onThread` で実行スレッドに結び付け、終了時に解除します。どちらも、古い版では `UNAVAILABLE` になります。引数なしの関数にも対応し、引数があれば配列も1引数として渡します。

Named Values の受信中は、この拡張の受信データブロックも `eventOf(thread).detail` を参照できます。Structured Data 0.19.0 の `@event` は Named Values が配送したイベント全体を指します。この拡張の送信はこの拡張の受信先だけに届きます。両方の送信処理を自動で呼ばず、他の拡張が管理する受信データを上書きしません。

- 実行中の個体から `forTarget(target)` を取得します。作品から受け取った文字列で実行個体を選ばないでください。送信先の候補は送信開始時に固定し、受信開始時に範囲と生存を再確認します。
- `receive` はホスト用の受信登録です。既定で同時に1件、未開始32件、さらに空き待ち32件を保持します。上限はそれぞれ64、1024、1024です。送信は受理まで、送って待つ操作は完了まで待ちます。受信中の再送は循環判定のため必ず `context.sender` を使います。
- 発生元は `bind` で明示的に結び、`tryEmit` に公開可能なデータだけを渡します。満杯でも待機しません。通常送信は参照を渡し、発生元の通知は送信時の写しを使います。
- 購読時に関数の定義元とブロックIDを記録します。固有ID付きの関数参照は改名後も呼び出せます。名前だけの参照が別の定義を指すようになった場合は配送を失敗として数えます。VMが並行受信の1件だけを停止した場合はその1件を中断として数えます。
- モジュール版の `eventBlockMetadata(projectOpcode?)` は保存時の送受信・購読ブロックのopcode、イベント欄と完了待ちの有無を返します。コード上の箇所と、実行中の `receivers`・`subscriptions`・`sources` の読み取り専用一覧を別々に数えられます。
- 全停止・作品切替で個体のポートが失効します。ホストに実行通知がなければ `reset()` を明示的に呼びます。終了時は `dispose()` で登録を外します。

単体版はサンドボックス外で VM に配送処理を登録します。送信と受信にはイベント用シンボルを指定します。受信ハットごとの同時実行数を設定でき、起動にはホストの Thread 実行ポートを使います。データは実行中の Thread ごとに取得し、Clones の個体宛てハットからも参照できます。受信外では空文字と `OUTSIDE_EVENT` を返します。関数の動的購読は ID で解除できます。ホストは `onChange` で受信先の変化を監視できます。

## 個別配送

[Events #4](https://github.com/kubohiroya/turbowarp-events/issues/4) では、実行個体の実体、シンボルID、ハットIDの順で専用ハットを索引化しました。`receive(event, blockId, handler, {targeted: true})` で登録し、`sender.deliverTo(target, event, data)` で指定個体に届けます。参照の解決は Clones が担当します。送信時に登録順で候補を確定し、有効な宛先の受信先がない場合は受理0件、提供者がない場合は `UNAVAILABLE` を返します。通常ハットや動的購読へは転送しません。

ホストが VM の `EVENTS_PORT` を外すか差し替えると、元のサービスは次のステップ・照会・送信時に個別配送の実行と待機を中断します。サービスの `capabilities().targeted` は偽になり、取り外す前に取得したポートでも、新規の専用受信登録と個別送信は `UNAVAILABLE` を返します。シンボル提供者が残っていれば、元のサービス内での通常配送は継続できます。作品切替や全停止の後はポートを再取得し、受信先を再登録してください。

VMとシンボル提供者が安定しているとき、該当ハットR件の選択は平均 O(1 + R) です。受信処理の実行時間、待機時間、提供者内部の探索は別に扱います。送信元と宛先の公開範囲は候補選択前と各ジョブの起動時に確認します。シンボル提供者の交換を次のステップまたは照会で検出すると、古い個別配送を中断します。専用ハットの編集時は登録元が古い登録を解除してください。

ホストは追加可能な状態になった個体をVMの配列末尾に加え、削除時に `targetWasRemoved`、ブロック編集時に `PROJECT_CHANGED` を通知します。追加は差分を取り込み、配列の置換・短縮・並べ替えの検出時には生存索引を再構築します。実行状態の変更を通知できないホストでは `reset()` 後にポートと受信先を再登録してください。切り戻す場合は `dispose()` で解除して従来版を使い、個別配送を全体送信に変換しないでください。

`pnpm test` の `tests/targeted.test.ts` は、個体数10・100・1000、該当ハット2件で、1回の配送あたりシンボル解決6回、配列の添字読み取り9回以下、無関係な受信先の起動0件を確認します。満杯時の取消、ポート再取得、提供者交換、待機中のVMの挙動も検査します。

ビルド後、`SCRATCH_VM_PATH` に Scratch VM のディレクトリ、`LOADER_DIR` に拡張ローダーの `dist/scratch-vm` を指定して `node tests/parallel.vm.mjs` を実行します。コンパイラー有効・無効の両方で並行受信、待機、先入れ先出しを検証します。

同じ環境で `node tests/targeted.vm.mjs` を実行します。[#462](https://github.com/kubohiroya/turbowarp-plus-packages/issues/462) では Scratch VM 2.1.46（`87679cf`）と Extension Loader `c3b8939` の組み合わせで、コンパイラーの両設定で確認しました。原本とクローン2体のうち指定個体だけが1回受信し、個別配送の接続を外しても通常配送と標準メッセージはそれぞれ3体に1回ずつ届きます。再実行と満杯待ち中の作品切替では古い送信元が失効し、待機中の個別配送は次の作品に届きません。シンボルと専用ハットの登録は試験用ホストが担当します。Clones との結合は [#467](https://github.com/kubohiroya/turbowarp-plus-packages/issues/467)、製品上の確認は [#447](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) で扱います。

さらに `PROVIDERS_DIR` に、ビルド済みの `named-values`、`named-functions`、`structured-data` を含む親ディレクトリを指定し、`node tests/providers.vm.mjs` で双方の受信データと配送の独立性を確認します。クローン2体の並行購読、待機中の配送の取り消し、関数の実行中にクローンを削除する場合も検証します。

同じ環境で `node --expose-gc tests/load.vm.mjs 500` を実行すると、Named Values を使った負荷試験ができます。末尾の引数は計測回数です。1回につき8個体それぞれの2つのハットに3件ずつ送ります。20回の予備実行後、ガベージコレクション後のヒープ使用量の差と、VM のステップと検査を含む1回の所要時間の中央値・95パーセンタイルを表示します。数値は実行環境に依存します。コンパイラーの両設定で FIFO、個別停止、全停止、標準メッセージとの併用、再開を検証します。

## ビルドと検証

Node.js 26 と pnpm 12.31.0 を使用します。単体版、マニフェスト、型定義付きの ESM モジュールを生成します。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm check
```

配布前に `pnpm release:archive` で ZIP、`npm pack --ignore-scripts` で npm 用アーカイブをローカルに作成できます。公開は版と一致するタグと npm 側の公開設定を別途用意してから行います。

単体版の検証では、[共通試験](https://github.com/kubohiroya/turbowarp-plus-packages/issues/447) のローカルカタログから導入し、SB3 の保存・再読込と Plus Packager のオフライン HTML を確認しました。公開カタログ経由の確認は配布版の固定後に行います。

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
