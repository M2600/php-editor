<?php

/**
 * エディタと実行サーバの間でやり取りするリクエストの署名
 *
 * 学生のプログラムも実行サーバの中から内部APIへ接続できてしまうため、
 * 接続元だけでなく、共有鍵による署名でエディタからのリクエストだと確認する。
 */
class ExecServerProtocol {
    public const HEADER_REQUEST = 'X-Exec-Request';
    public const HEADER_SIGNATURE = 'X-Exec-Signature';
    /** 署名の確認を通ったことを、エディタに知らせるレスポンスヘッダー */
    public const HEADER_ACCEPTED = 'X-Exec-Accepted';

    /** 中継するAPI。ここにないものは実行サーバで動かさない */
    public const ENDPOINTS = ['file_manager', 'file_upload', 'file_download', 'git_manager'];

    /** 2台の時計のずれとして許す秒数 */
    public const MAX_CLOCK_SKEW = 120;

    public const MIN_KEY_LENGTH = 32;

    public static function isValidKey(mixed $key): bool {
        return is_string($key) && strlen($key) >= self::MIN_KEY_LENGTH;
    }

    public static function sign(string $encodedRequest, string $bodyDigest, string $key): string {
        return hash_hmac('sha256', $encodedRequest . "\n" . $bodyDigest, $key);
    }

    public static function digestRawBody(string $body): string {
        return hash('sha256', $body);
    }

    /**
     * ファイル送信（multipart）は php://input で読めないため、項目とファイルの中身から計算する
     * @param array $fields 通常の項目
     * @param string[] $filePaths 送信するファイルの一時パス（送信順）
     */
    public static function digestUpload(array $fields, array $filePaths): string {
        ksort($fields);
        $fileHashes = array_map(fn($path) => hash_file('sha256', $path), array_values($filePaths));
        return hash('sha256', json_encode([$fields, $fileHashes], JSON_THROW_ON_ERROR));
    }
}
