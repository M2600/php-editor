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

    // --- 実行サーバを分ける場合（docs/EXEC_SERVER.md）。分けない場合は空のままにする ---
    // エディタ側: 実行サーバの内部APIのURLと、共有鍵（32文字以上。openssl rand -hex 32 で作る）
    'exec_server_url' => '',
    'exec_server_key' => '',
    // 実行サーバ側: エディタと同じ共有鍵。設定すると、このサーバでは画面とログインが使えなくなる
    'exec_worker_key' => '',

    // エディタから実行したプログラムを打ち切る秒数（0なら打ち切らない）
    'user_program_timeout' => 0,

    // true にすると、「公開」ボタンを押した作品だけを公開する（docs/PUBLISH_BY_BUTTON.md）
    // 学生のファイルがあるサーバ側に書く。nginx の設定と同時に切り替える
    'publish_by_button' => false,
];
