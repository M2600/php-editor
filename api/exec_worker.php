<?php
/**
 * 実行サーバ側の入口
 *
 * エディタから署名付きで届いたリクエストを、エディタと同じAPIのコードで処理する。
 * api/config.php に exec_worker_key がないサーバでは動かない。
 */
require_once(__DIR__ . '/includes/app_config.php');
require_once(__DIR__ . '/includes/exec_server_protocol.php');

header('Content-Type: application/json');

function rejectWorkerRequest(int $status, string $reason): never {
    error_log('[ExecWorker] rejected: ' . $reason);
    http_response_code($status);
    echo json_encode(['status' => 'error', 'error' => 'Request rejected']);
    exit();
}

$key = AppConfig::get('exec_worker_key');
if (!ExecServerProtocol::isValidKey($key)) {
    rejectWorkerRequest(404, 'exec_worker_key is missing or too short');
}
if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    rejectWorkerRequest(405, 'method not allowed');
}

$encodedRequest = $_SERVER['HTTP_X_EXEC_REQUEST'] ?? '';
$isUpload = $_FILES !== [] || $_POST !== [];
$bodyDigest = $isUpload
    ? ExecServerProtocol::digestUpload($_POST, $_FILES['files']['tmp_name'] ?? [])
    : ExecServerProtocol::digestRawBody((string)file_get_contents('php://input'));
$expectedSignature = ExecServerProtocol::sign($encodedRequest, $bodyDigest, $key);
if (!hash_equals($expectedSignature, $_SERVER['HTTP_X_EXEC_SIGNATURE'] ?? '')) {
    rejectWorkerRequest(403, 'invalid signature');
}

$request = json_decode((string)base64_decode($encodedRequest, true), true);
if (!is_array($request) || abs(time() - (int)($request['issued_at'] ?? 0)) > ExecServerProtocol::MAX_CLOCK_SKEW) {
    rejectWorkerRequest(403, 'request expired (check the clocks of both servers)');
}
$endpoint = $request['endpoint'] ?? '';
if (!in_array($endpoint, ExecServerProtocol::ENDPOINTS, true) || ($endpoint === 'file_upload') !== $isUpload) {
    rejectWorkerRequest(400, 'unknown endpoint');
}
if (empty($request['session']['id'])) {
    rejectWorkerRequest(400, 'missing user id');
}
if ($isUpload && isset($_FILES['files'])) {
    $_FILES['files']['name'] = $request['file_names'];
}

header(ExecServerProtocol::HEADER_ACCEPTED . ': 1');

// session_init.php に、Cookieのセッションではなくこの情報を使わせる
define('EXEC_WORKER_REQUEST', true);
$_SESSION = $request['session'];

chdir(__DIR__);
require(__DIR__ . '/' . $endpoint . '.php');
