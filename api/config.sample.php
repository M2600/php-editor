<?php
// API設定ファイル（サンプル）
// このファイルをconfig.phpにコピーして実際の設定値を入力してください

return [
    // BitArrow連携ログインの有効/無効（キーが無い場合はデフォルトで有効）
    'bitarrow_login_enabled' => true,

    // 作品（ユーザープログラム）を開くURL。エディタと別のドメインで公開する場合に指定する
    // 空またはキーが無い場合は、エディタと同じドメインの /user-programs/ を使う
    // 例: 'https://php1-run.example.com/user-programs/'
    'user_program_base_url' => '',
];
