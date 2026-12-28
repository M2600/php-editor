<?php

/**
 * api/config.php の設定値を読み取るクラス
 */
class AppConfig {
    private const DEFAULT_USER_PROGRAM_BASE_URL = '/user-programs/';

    private static ?array $values = null;

    public static function get(string $key, mixed $default = null): mixed {
        if (self::$values === null) {
            $configFile = __DIR__ . '/../config.php';
            $values = file_exists($configFile) ? require $configFile : [];
            self::$values = is_array($values) ? $values : [];
        }
        return self::$values[$key] ?? $default;
    }

    /**
     * 作品（ユーザープログラム）を開くURLの先頭部分を取得（末尾に/付き）
     * 未設定の場合は、エディタと同じドメインの /user-programs/ を使う
     */
    public static function userProgramBaseUrl(): string {
        $url = self::get('user_program_base_url', '');
        if (!is_string($url) || $url === '') {
            return self::DEFAULT_USER_PROGRAM_BASE_URL;
        }
        if (!preg_match('#^https?://[A-Za-z0-9.\-]+(:\d+)?(/[A-Za-z0-9._\-]+)*/?$#', $url)) {
            error_log('config.php の user_program_base_url が不正なため、既定値を使います: ' . $url);
            return self::DEFAULT_USER_PROGRAM_BASE_URL;
        }
        return rtrim($url, '/') . '/';
    }
}
