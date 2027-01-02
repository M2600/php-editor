# 実行サーバを分ける

学生のプログラムを、エディタとは別のサーバで動かすための設定です。
`api/config.php` に何も書かなければ、今までどおり1台で動きます。

## 役割

| エディタ（例: php1） | 実行サーバ（例: php1-run） |
|---|---|
| ログイン、画面、AIチャット | 作品の公開ページ |
| 名簿（`user.csv`）、クラスの登録（`.owner`）、AIのキー | 学生のファイル、SQLite、履歴 |
| 本人確認をして中継 | 保存、一覧、アップロード、ダウンロード、履歴、構文チェック、プログラムの実行 |

学生のファイルは実行サーバだけにあります。同期はしません。

## 仕組み

1. `file_manager.php`・`file_upload.php`・`file_download.php`・`git_manager.php` は、ログインを確認した後、`ExecServerRelay` で実行サーバの `api/exec_worker.php` にリクエストを送ります。
2. 送る情報は、利用者ID・クラス・代理ログインの読み取り専用かどうかだけです。Cookieは送りません。
3. `exec_worker.php` は、共有鍵による署名と時刻（前後120秒）を確認し、同じAPIのコードで処理します。

`exec_worker_key` を設定したサーバでは、画面・ログイン・ほかのAPIは404になります。

## 設定

2台に同じ版の php-editor を置き、時刻を合わせます（NTP）。鍵は `openssl rand -hex 32` で作ります。

エディタ側の `api/config.php`:

```php
'user_program_base_url' => 'https://php1-run.example.com/user-programs/',
'exec_server_url' => 'http://10.8.0.2:8082',
'exec_server_key' => '（共有鍵）',
```

実行サーバ側の `api/config.php`:

```php
'exec_worker_key' => '（同じ共有鍵）',
'user_program_timeout' => 30,
'publish_by_button' => true, // 「公開」を押した作品だけを公開する（PUBLISH_BY_BUTTON.md）
```

- `ai_config.php` と `user.csv` は、実行サーバに置きません。
- 実行サーバに `php8.4-zip` を入れます（フォルダのダウンロードに使います）。
- 2台の間はWireGuardなどで暗号化します。学生のファイルの中身は、アプリ側では暗号化しません。
- エディタ側の nginx では、`/user-programs/` の配信をやめます。残すと、分けた意味がなくなります。

設定例（値は4GB向けの計算値で、負荷試験で調整します）:

- [nginx-exec.conf](exec_server/nginx-exec.conf): 公開ページと内部API
- [php-fpm-exec.conf](exec_server/php-fpm-exec.conf): 同時実行数・時間・メモリ
- [nftables-exec.conf](exec_server/nftables-exec.conf): 学生のプログラムから外への通信の制限
- [nftables-editor.conf](exec_server/nftables-editor.conf): 実行サーバからエディタへの接続の拒否

### 外への通信の許可

初期値はすべて禁止です。許可する接続先は、`nftables-exec.conf` の `allowed_v4` / `allowed_v6` にIPアドレスとポートで足します。
名前解決（DNS）も止まるので、プログラムからホスト名で接続するには、DNSサーバのIPアドレスとポート53（UDP）を通すルールも必要です。
IPアドレスが変わる外部のAPI（AIのAPIなど）には、この方法は向きません。必要になったら、許可したホスト名だけを通すHTTPプロキシを置きます。

### メモリの上限

`memory_limit` は、エディタから実行したプログラムでは `ini_set()` で上げられます。サーバ全体を守るには、PHP-FPMのサービスに上限を付けます。

```ini
# systemctl edit php8.4-fpm
[Service]
MemoryMax=3G
```

## 止まったとき

- **実行サーバが停止**: ログインとAIは使えます。ファイルの操作と実行は、3秒ほどで「実行サーバに接続できません」と出ます。編集中の内容は画面に残ります。
- **エディタが停止**: 公開済みの作品は動きます。

## 確認するログ

- エディタ側: `[ExecServerRelay]`（接続できない、受け付けられなかった）
- 実行サーバ側: `[ExecWorker]`（署名や時刻の不一致）。保存・実行のアプリログも、実行サーバ側の `~/data/php_editor/log/` に残ります。
