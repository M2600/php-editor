<?php
// 統一されたセッション初期化
require_once(__DIR__ . '/api/session_init.php');

// ログイン認証チェック
requireLogin();

require_once(__DIR__ . '/api/includes/app_config.php');

$sessionData = ['user_program_base_url' => AppConfig::userProgramBaseUrl()];
echo '<script>window.SESSION_DATA = ' . json_encode($sessionData, JSON_HEX_TAG | JSON_HEX_AMP) . ';</script>';

require("templates/ace-editor.html");

?>
