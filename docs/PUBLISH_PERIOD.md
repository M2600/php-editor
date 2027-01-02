# 作品の公開期間（設計案）

2027-01-02 作成。**案の段階で、まだ実装していません。**

公開した作品を一定期間で公開しないようにし、学生がもう一度実行すれば公開に戻る仕組みの案と、変更する場所のまとめです。2台構成（エディタ用と実行用、[EXEC_SERVER.md](EXEC_SERVER.md)）を前提にしています。

## 1. 今の作り（v1.0.0 で確認したこと）

- **学生のファイル**: 実行サーバの `~phprun/data/php_editor/sandbox/<owner>/<class>/<user>/`。`/var/www/html/php-editor/user-programs` はここへのシンボリックリンク
- **公開URL**: `https://php-run.dolittle.cc/user-programs/<owner>/<class>/<user>/<パス>`。実行サーバの nginx（4GB側設定の `nginx-php-run.conf`）が、上のフォルダをそのまま配信している
- **Webページモードの実行**: 保存したあと、プレビューのiframeに公開URLを入れるだけ（`js/main.js` 250〜275行あたり）。サーバへ「実行」のリクエストは送っていない
- **API開発モード・コンソールの実行**: `file_manager.php` の `run` / `cgi_run` が、実行サーバで CLI で動かす。公開URLは使わない
- **作品が書くデータ**（easy.php の `data/`、SQLite など）も同じフォルダに書かれ、エディタのファイル一覧に出る

つまり **保存先と公開先が同じフォルダ** です。フォルダを定期的に消すと、学生のエディタからもコードが消えます。

## 2. 推す案: 「公開の印」で公開と非公開を切り替える

ファイルは動かさず、消しもしません。「公開中」の印がある利用者の作品だけを、nginx が配信します。

| 項目 | 内容 |
|---|---|
| 印 | `~phprun/data/php_editor/published/<owner>/<class>/<user>`（中身のない空のファイル。更新時刻 = 最後に公開した時刻）。sandbox の外なので、学生のプログラムからは触れない（open_basedir の外） |
| 公開する | エディタで実行したとき（Webページ・API開発・コンソールのどれでも）と、QRコード・URLコピーのボタンを押したときに、印の更新時刻を今にする |
| 期限切れ | 実行サーバのタイマーが1日1回、更新時刻が N 日より古い印を消す。印がない作品のURLは 410 で「公開期間が終わりました。エディタで実行し直すと公開されます」と出す |
| 再公開 | 学生が実行し直すと印が付き直す。コードも作品のデータもそのまま |
| 単位 | 利用者ごと。どれか1本を実行すると、その学生の作品がすべて公開に戻る。include・CSS・画像を個別に管理しなくてよく、nginx の確認も1回で済む |
| 期間 | 実行サーバの設定1か所（N 日）。目安は「短ければ毎晩〜翌週、長くても半年」 |

**よいところ**

- 変更が小さい（PHP 2ファイル、JS 2ファイル、nginx 1ファイル、タイマー1つ）
- 作品が書いたデータは今までどおり同じフォルダにあり、エディタで見える
- コピーの時間も、倍の容量もいらない
- nginx に印の確認を入れていないサーバ（1台構成、旧PC版）は、今までどおり常に公開のまま

**弱いところ**

- ディスクは空かない。学生のファイルそのものをいつ消すかは、別に決める
- 公開・非公開の単位が利用者ごと（ファイルごとではない）

## 3. 比べた案: 実行時に公開用フォルダへコピーする

実行したときに、学生のフォルダを公開用の別フォルダへコピーし、定期削除は公開用だけにする案です。

- **よいところ**: 期限が来ると本当に消えて容量が空く。編集途中の保存で公開中の作品が変わらない
- **問題**: 作品が書くデータ（easy.php の `data/`、SQLite、アップロード）がコピー側に書かれる。エディタでは見えず、次の実行のコピーで上書きされる。easy.php や SQLite を使う授業の流れが変わる
- **問題**: 実行のたびに、画像なども含めてフォルダを丸ごとコピーする。40人が同時に実行すると、ディスクの読み書きが増える
- **問題**: open_basedir の場所、データの置き場所、履歴との関係など、直す場所が多い

容量を空けることが必要になったら、こちらを考えます。

## 4. 推す案の変更箇所

### php-editor（このリポジトリ）

1. **`api/file_functions.php`**: `$PUBLISH_ROOT = $userRoot . "/data/php_editor/published/"` を足す。`publishUserPrograms()` を足す（`<owner>/<class>` のフォルダを作り、`<user>` の印を `touch`。期限の日時を返す）
2. **`api/file_manager.php`**:
   - action `publish` を足す（`publishUserPrograms()` を呼んで期限を返す）
   - `run` と `cgi_run` の中でも `publishUserPrograms()` を呼ぶ（API開発モードで作ったAPIを、Bit Arrow のページなどから公開URLで呼ぶため）
   - 読み取り専用の代理ログイン（先生が学生の作品を見るとき）で公開してよいかを決め、だめなら止める
3. **`api/includes/exec_server_relay.php`**: 変更なしの見込み。`publish` は `RUN_ACTIONS` に入らないので、ファイル操作の枠で実行サーバへ送られる
4. **`js/modules/core/file-manager.js`**: `publish` を送る関数を足す（`cgi_run` を送っているところと同じ書き方）
5. **`js/main.js`**:
   - Webページモードの実行で、保存の後、iframe に公開URLを入れる前に `publish` を呼ぶ
   - QRコード・URLコピーのボタンでも呼ぶ
   - （任意）コンソールに「公開期限: 1/9 まで」と出す
6. **`api/config.sample.php`**: 実行サーバ側に `publish_days` を足す（期限の表示に使う。消すのはタイマー）
7. **`docs/EXEC_SERVER.md`・`docs/exec_server/nginx-exec.conf`**: 印と nginx の確認を追記

### 実行サーバの設定（4GB側の設定リポジトリ）

8. **`nginx-php-run.conf`**: URL から印の場所を決める `map` を足し、`location ~ ^/user-programs/([^/]+)/` の先頭で確認する。2種類のフォルダの形（`_system_`・`_bitarrow_` の3段と、1段）の両方に効く

   ```nginx
   map $uri $publish_marker {
       default "";
       "~^/user-programs/(?<po>_(?:system|bitarrow)_)/(?<pc>[^/]+)/(?<pu>[^/]+)/" /var/lib/phprun/data/php_editor/published/$po/$pc/$pu;
       "~^/user-programs/(?<pa>[^/._][^/]*)/" /var/lib/phprun/data/php_editor/published/$pa;
   }

   location ~ ^/user-programs/([^/]+)/ {
       if ($publish_marker = "") { return 404; }
       if (!-f $publish_marker)  { return 410; }
       error_page 410 /publish-expired.html;
       # ……今の設定のまま……
   }
   ```

   `/user-programs/mdwiki.html` は別の location なので対象外。期限切れの案内ページ `publish-expired.html` の location を足す
9. **`setup.sh`**: `published` フォルダを作る（`phprun:phprun`、750。`www-data` は `phprun` グループなので、nginx から印を確かめられる）。下のタイマーを入れる
10. **新しく `php-publish-expire.service` と `.timer`**: 1日1回（例: 4:00）、`find /var/lib/phprun/data/php_editor/published -type f -mtime +N -delete` と空のフォルダの削除
11. **`check.sh`**: 印がない利用者のURLが 410、実行した後は 200 になることを確かめる項目を足す

### エディタ用サーバ（8GB）

変更なし。`/user-programs/` はもう配信していません。

## 5. 入れる時期と、今ある作品

- 新しいサーバはデータを移さずに始めるので、1/30 の切り替えより前に入れれば、移す作品はない
- 切り替えの後に入れる場合は、入れる時点で全員に印を付けてから有効にする（いきなり全部が見られなくならないように）。その後、N 日たった人から順に切れる
- 自宅PCで動かし続ける旧版（php0）は変えない。作品はいつまでも公開のまま

## 6. 決めること

- **期間 N**: 授業で Bit Arrow のページから学生のAPIを何週間も呼ぶ場合、学生が実行し直さないと途中で切れる。授業で使う期間より長くするか、延ばす方法を足すか
- **単位**: 利用者ごとでよいか
- **代理ログイン**: 読み取り専用の代理ログインで実行したとき、公開に戻してよいか
- **学生のファイルそのもの**: 容量のために、いつ消すか（この案では消さない）
- **期限切れのページの文言**
