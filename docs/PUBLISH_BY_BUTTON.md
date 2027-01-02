# 「公開」ボタンを押した作品だけを公開する

`api/config.php` の `publish_by_button` を `true` にすると、ファイルを作っただけ・実行しただけでは公開されなくなります。
設定しなければ、今までどおり作成した時点で公開されます。

## 動き

- **公開**: 「公開」ボタンで、一番上のフォルダごとに公開します。フォルダに入っていないファイルは1つずつ公開します。公開した後の編集は、保存するとすぐに反映されます。
- **実行・QR・URLコピー**: 公開中の作品は公開URL、公開していない作品は一時URL(`/preview/<32桁の乱数>/`)を使います。一時URLは、受け取った人なら誰でも開けます。最後に実行してから約12時間で無効になります。
- **名前の変更・移動・削除**: 一番上での名前の変更では、公開の状態を引き継ぎます。別のフォルダへの移動と削除では、公開をやめます。

## 仕組み

学生のファイルは動かさず、`~/data/php_editor/public_links/` にシンボリックリンクを置きます(`api/includes/publish_links.php`)。

```text
public_links/
  user-programs/<クラスの親>/<クラス>/<利用者>/app -> sandbox/…/app   公開中のもの
  preview/<32桁の乱数> -> sandbox/…/<利用者>                           一時URL
```

nginx は `public_links` にリンクがあるときだけ応答し、PHPには `sandbox` の本来の場所を渡します。
リンクのまま渡すと、ファイル1つだけを公開したときに `include` が失敗します。

リンクを消せば、ファイルを残したまま公開をやめられます。たとえば `public_links/user-programs/_bitarrow_/<クラス>/` を消すと、そのクラスの公開がすべて止まります。

## 有効にする手順

学生のファイルがあるサーバ(実行サーバを分けている場合は実行サーバ)で、次の3つを同時に切り替えます。

1. `api/config.php` に `'publish_by_button' => true` を書く。
2. nginx の公開ページを `public_links` に向ける。設定例は [nginx-exec.conf](exec_server/nginx-exec.conf) です。
3. 更新から12時間を過ぎた `public_links/preview/` のリンクを、定期的に消す。

```sh
find ~/data/php_editor/public_links/preview -mindepth 1 -maxdepth 1 -type l -mmin +720 -delete
```

1だけではnginxが全部のファイルを公開したままになり、2だけではどの作品も開けなくなります。
運用中に有効にすると、それまで見えていた作品は、利用者が「公開」を押すまで開けなくなります。
