<?php
// ファイルはそのまま、フォルダはzipにして返す
require_once(__DIR__ . '/session_init.php');

header('Content-Type: application/json');

requireLogin();

// 実行サーバを分けている場合は、ここから先を実行サーバで処理する
require_once(__DIR__ . '/includes/exec_server_relay.php');
ExecServerRelay::forwardIfEnabled('file_download');

require_once(__DIR__ . '/file_functions.php');
require_once(__DIR__ . '/includes/download_source.php');

function rejectDownload(DownloadException $e): never {
    http_response_code($e->httpStatus);
    echo json_encode(['status' => 'error', 'message' => $e->getMessage(), 'busy' => $e->isBusy]);
    exit();
}

// zipを作っている間、同じ利用者の保存などを待たせない
session_write_close();

$params = json_decode((string)file_get_contents('php://input'), true);
$path = $params['path'] ?? null;
if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !is_string($path)) {
    rejectDownload(new DownloadException('リクエストの形式が正しくありません。', 400));
}
$path = htmlspecialchars_decode($path, ENT_QUOTES);
$startTime = logPerformanceStart('download');

try {
    assertNotGitPath($path);
    // 「/」はフォルダ全体。名前は利用者IDにする
    $serverPath = convertUserPath($path);
    ['stream' => $stream, 'name' => $name] = (new DownloadSource($DOWNLOAD_WORK_ROOT))
        ->open($serverPath, basename((string)realpath($serverPath)));
} catch (DownloadException $e) {
    logWarning('Download rejected', ['path' => $path, 'reason' => $e->getMessage()]);
    rejectDownload($e);
} catch (Throwable $e) {
    logError('Download failed', ['path' => $path, 'error' => $e->getMessage()]);
    rejectDownload(new DownloadException('ダウンロードの準備に失敗しました。もう一度試してください。', 500));
}

$size = fstat($stream)['size'];
logPerformanceEnd('download', $startTime, ['path' => $path, 'size_bytes' => $size]);

header('Content-Type: application/octet-stream');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Content-Length: ' . $size);
header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($name));
// メモリに溜めずに送る
while (ob_get_level() > 0) {
    ob_end_clean();
}
fpassthru($stream);
