<?php

require_once(__DIR__ . '/app_config.php');
require_once(__DIR__ . '/exec_server_protocol.php');

/**
 * 学生のファイルを扱うAPIを、実行サーバへ中継するクラス（エディタ側）
 *
 * api/config.php に exec_server_url がなければ何もせず、今までどおり同じサーバで処理する。
 */
class ExecServerRelay {
    private const CONNECT_TIMEOUT = 3;
    private const FILE_TIMEOUT = 30;
    private const RUN_TIMEOUT = 90; // Cloudflareが100秒で切断するため、それより短くする
    private const UPLOAD_TIMEOUT = 600;
    private const DOWNLOAD_TIMEOUT = 600;

    /** ダウンロードのとき、実行サーバの応答からそのまま渡すヘッダー */
    private const STREAM_HEADER_PATTERN = '/^(Content-Type|Content-Length|Content-Disposition|Cache-Control|X-Content-Type-Options):/i';

    private const RUN_ACTIONS = ['run', 'cgi_run'];

    public static function isEnabled(): bool {
        return (string)AppConfig::get('exec_server_url', '') !== '';
    }

    /**
     * 中継が有効なら、今のリクエストを実行サーバで処理し、その結果を返して終了する。
     * ログインの確認（requireLogin）の後に呼び出すこと。
     */
    public static function forwardIfEnabled(string $endpoint): void {
        if (!self::isEnabled()) {
            return;
        }
        $key = AppConfig::get('exec_server_key');
        if (!ExecServerProtocol::isValidKey($key)) {
            self::fail('exec_server_key is missing or too short');
        }

        $request = [
            'endpoint' => $endpoint,
            'issued_at' => time(),
            'session' => self::getSessionForWorker(),
        ];
        // 中継中に、同じ利用者の他のリクエストを待たせない
        session_write_close();

        if ($endpoint === 'file_upload') {
            self::forwardUpload($request, $key);
        } elseif ($endpoint === 'file_download') {
            self::forwardDownload($request, $key);
        } else {
            self::forwardJson($request, $key);
        }
        exit();
    }

    /** 実行サーバで「誰のフォルダか」「編集できるか」を決めるのに必要な情報だけを渡す */
    private static function getSessionForWorker(): array {
        $session = [
            'id' => $_SESSION['id'],
            'class_admin_id' => $_SESSION['class_admin_id'] ?? '_system_',
            'class_id' => $_SESSION['class_id'] ?? '_system_',
        ];
        if (isProxyLogin()) {
            $session['proxy_login'] = ['is_proxy' => true, 'readonly' => isReadOnlyMode()];
        }
        return $session;
    }

    private static function forwardJson(array $request, string $key): void {
        $body = (string)file_get_contents('php://input');
        $params = json_decode($body, true);
        $isRun = $request['endpoint'] === 'file_manager'
            && in_array($params['action'] ?? '', self::RUN_ACTIONS, true);

        [$status, $contentType, $responseBody] = self::send(
            $request,
            $key,
            $body,
            ExecServerProtocol::digestRawBody($body),
            $isRun ? 'run' : 'file',
            $isRun ? self::RUN_TIMEOUT : self::FILE_TIMEOUT
        );
        self::respond($status, $contentType, $responseBody);
    }

    private static function forwardUpload(array $request, string $key): void {
        $fields = array_filter($_POST, 'is_string');
        $files = $_FILES['files'] ?? ['name' => []];
        $relativePaths = json_decode($fields['relativePaths'] ?? '', true) ?: [];

        // エディタが受け取れなかったファイルを除き、残りの番号を詰める
        $names = $tmpPaths = $sentRelativePaths = $errors = [];
        foreach ($files['name'] as $i => $name) {
            if ($files['error'][$i] !== UPLOAD_ERR_OK) {
                $errors[] = $name . ' (Upload error code: ' . $files['error'][$i] . ')';
                continue;
            }
            $names[] = $name;
            $tmpPaths[] = $files['tmp_name'][$i];
            $sentRelativePaths[] = $relativePaths[$i] ?? null;
        }
        if ($relativePaths) {
            $fields['relativePaths'] = json_encode($sentRelativePaths);
        }
        // ファイル名の特殊文字が送信の途中で変わらないよう、署名する情報の中で渡す
        $request['file_names'] = $names;

        $body = $fields;
        foreach ($tmpPaths as $i => $tmpPath) {
            $body["files[$i]"] = new CURLFile($tmpPath, 'application/octet-stream', "file$i");
        }
        [$status, $contentType, $responseBody] = self::send(
            $request, $key, $body, ExecServerProtocol::digestUpload($fields, $tmpPaths), 'file', self::UPLOAD_TIMEOUT
        );

        $result = json_decode($responseBody, true);
        if ($errors && is_array($result)) {
            $result['errors'] = array_merge($errors, $result['errors'] ?? []);
            $result['total'] = count($files['name']);
            $responseBody = json_encode($result);
        }
        self::respond($status, $contentType, $responseBody);
    }

    /** 大きなファイルをメモリに載せないよう、実行サーバから届いた分ずつブラウザへ送る */
    private static function forwardDownload(array $request, string $key): void {
        $body = (string)file_get_contents('php://input');
        while (ob_get_level() > 0) {
            ob_end_clean();
        }
        self::send(
            $request, $key, $body, ExecServerProtocol::digestRawBody($body), 'file', self::DOWNLOAD_TIMEOUT, true
        );
    }

    /**
     * @param string|array $body JSON文字列、またはmultipartの項目
     * @param string $pool 'run'（プログラムの実行）か 'file'（それ以外）。実行が詰まっても保存できるよう枠を分ける
     * @param bool $isStreaming true なら、届いた本文を戻り値にせず、そのままブラウザへ送る
     * @return array [HTTPステータス, Content-Type, 本文]
     */
    private static function send(
        array $request, string $key, $body, string $digest, string $pool, int $timeout, bool $isStreaming = false
    ): array {
        $encodedRequest = base64_encode(json_encode($request, JSON_THROW_ON_ERROR));
        $headers = [
            ExecServerProtocol::HEADER_REQUEST . ': ' . $encodedRequest,
            ExecServerProtocol::HEADER_SIGNATURE . ': ' . ExecServerProtocol::sign($encodedRequest, $digest, $key),
            'Expect:',
        ];
        if (is_string($body)) {
            $headers[] = 'Content-Type: application/json';
        }
        $isAccepted = false;
        $streamHeaders = [];
        $curl = curl_init(rtrim(AppConfig::get('exec_server_url'), '/') . "/$pool/exec_worker.php");
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_CONNECTTIMEOUT => self::CONNECT_TIMEOUT,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROXY => '',
            CURLOPT_HEADERFUNCTION => function ($curl, $line) use (&$isAccepted, &$streamHeaders) {
                if (stripos($line, ExecServerProtocol::HEADER_ACCEPTED . ':') === 0) {
                    $isAccepted = true;
                } elseif (preg_match(self::STREAM_HEADER_PATTERN, $line)) {
                    $streamHeaders[] = trim($line);
                }
                return strlen($line);
            },
        ]);
        $startStream = function () use ($curl, &$streamHeaders) {
            http_response_code(curl_getinfo($curl, CURLINFO_RESPONSE_CODE));
            array_map('header', $streamHeaders);
        };
        if ($isStreaming) {
            curl_setopt($curl, CURLOPT_WRITEFUNCTION, function ($curl, $chunk) use (&$isAccepted, $startStream) {
                if ($isAccepted) {
                    if (!headers_sent()) {
                        $startStream();
                    }
                    echo $chunk;
                    flush();
                }
                return strlen($chunk);
            });
        }
        set_time_limit($timeout + 30);
        $responseBody = curl_exec($curl);
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        $contentType = curl_getinfo($curl, CURLINFO_CONTENT_TYPE) ?: 'application/json';

        if ($responseBody === false && headers_sent()) {
            // 送信の途中で切れた。Content-Length に足りないので、ブラウザ側では失敗になる
            error_log('[ExecServerRelay] download interrupted: ' . curl_error($curl));
            exit();
        }
        if ($responseBody === false) {
            $isTimeout = curl_errno($curl) === CURLE_OPERATION_TIMEDOUT
                && curl_getinfo($curl, CURLINFO_CONNECT_TIME) > 0;
            self::fail('request failed: ' . curl_error($curl), $isTimeout);
        }
        if (!$isAccepted) {
            // 鍵や時刻の不一致、nginxのエラーなど。401をそのまま返すとログイン画面へ飛んでしまう
            self::fail("request was not accepted by the worker (HTTP $status)");
        }
        if ($isStreaming && !headers_sent()) {
            $startStream(); // 空のファイルでは本文が届かない
        }
        return [$status, $contentType, $responseBody];
    }

    private static function respond(int $status, string $contentType, string $body): void {
        http_response_code($status);
        header('Content-Type: ' . $contentType);
        echo $body;
    }

    private static function fail(string $logMessage, bool $isTimeout = false): never {
        error_log('[ExecServerRelay] ' . $logMessage);
        http_response_code($isTimeout ? 504 : 503);
        header('Content-Type: application/json');
        echo json_encode([
            'status' => 'error',
            'error' => 'Execution server unavailable',
            'message' => $isTimeout
                ? '実行サーバの処理が時間内に終わりませんでした。'
                : '実行サーバに接続できません。編集中の内容は消えていないので、しばらくしてからもう一度保存してください。'
        ]);
        exit();
    }
}
