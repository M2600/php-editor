<?php

/** 利用者にそのまま見せてよい説明を持つ、ダウンロードの失敗 */
class DownloadException extends Exception {
    /** @param bool $isBusy 混雑が理由で、少し待てば成功する見込みがあるか */
    public function __construct(string $message, public readonly int $httpStatus, public readonly bool $isBusy = false) {
        parent::__construct($message);
    }
}

/**
 * ダウンロードで送るファイルを用意するクラス
 *
 * ファイルはそのまま、フォルダはzipにする。zipの作成はCPUと一時的な容量を使うため、
 * 合計サイズ・ファイル数・同時に作れる数に上限を設ける（メモリ4GBのサーバを想定）。
 */
class DownloadSource {
    private const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
    private const MAX_FILES = 5000;
    private const MAX_CONCURRENT = 2;
    private const DATABASE_WAIT_MS = 5000;

    /** エクスプローラーに表示しないもの（履歴など）は、zipにも入れない */
    private const EXCLUDED_NAMES = ['.', '..', '.git', '.gitignore'];

    private const SQLITE_HEADER = "SQLite format 3\0";
    private const SQLITE_SIDECAR_PATTERN = '/-(wal|shm|journal)$/';

    /** @var resource|null 同時に作る数を数えるためのロック */
    private $lock = null;
    private string $workDir = '';

    /**
     * @param string $workRoot 一時ファイルの置き場所。学生のプログラムから読めない場所にすること
     */
    public function __construct(private string $workRoot) {
    }

    /**
     * 送るファイルを開く。一時ファイルは開いた時点で削除するので、後片付けは要らない。
     * @param string $serverPath 利用者のフォルダ内だと確認済みのパス
     * @param string $name 利用者に見せる名前（拡張子 .zip は含めない）
     * @return array{stream: resource, name: string}
     */
    public function open(string $serverPath, string $name): array {
        if (is_dir($serverPath)) {
            return ['stream' => $this->openFolder($serverPath, $name), 'name' => $name . '.zip'];
        }
        if (!is_file($serverPath)) {
            throw new DownloadException('ファイルが見つかりません。', 404);
        }
        $stream = self::isDatabase($serverPath)
            ? $this->openDatabase($serverPath, $name)
            : fopen($serverPath, 'rb');
        if ($stream === false) {
            throw new RuntimeException('Failed to open file');
        }
        return ['stream' => $stream, 'name' => $name];
    }

    private function openDatabase(string $serverPath, string $name) {
        self::assertWithinSize((int)filesize($serverPath));
        $this->acquireWorkDir();
        try {
            return $this->openAndForget($this->copyDatabase($serverPath, $name));
        } finally {
            $this->releaseWorkDir();
        }
    }

    private function openFolder(string $serverPath, string $name) {
        if (!class_exists('ZipArchive')) {
            throw new DownloadException('このサーバではフォルダのダウンロードを使えません。ファイルを1つずつダウンロードしてください。', 501);
        }
        $entries = $this->listEntries(rtrim($serverPath, '/'));
        $this->acquireWorkDir();
        try {
            return $this->openAndForget($this->createZip($entries, $name));
        } finally {
            $this->releaseWorkDir();
        }
    }

    /**
     * フォルダの中身を調べる。シンボリックリンクはフォルダの外を指せるため、たどらない。
     * @return array<string, ?string> [zip内の相対パス => サーバー上のパス（フォルダはnull）]
     */
    private function listEntries(string $rootDir): array {
        $entries = [];
        $totalBytes = 0;
        $pendingDirs = [''];
        while ($pendingDirs) {
            $relativeDir = array_pop($pendingDirs);
            $names = scandir($rootDir . '/' . $relativeDir);
            if ($names === false) {
                throw new RuntimeException('Failed to read directory');
            }
            foreach (array_diff($names, self::EXCLUDED_NAMES) as $name) {
                $relativePath = $relativeDir . $name;
                $path = $rootDir . '/' . $relativePath;
                if (is_link($path) || self::isDatabaseSidecar($path)) {
                    continue;
                }
                if (is_dir($path)) {
                    $entries[$relativePath . '/'] = null;
                    $pendingDirs[] = $relativePath . '/';
                } elseif (is_file($path)) {
                    $entries[$relativePath] = $path;
                    $totalBytes += (int)filesize($path);
                }
                if (count($entries) > self::MAX_FILES) {
                    throw new DownloadException(
                        'ファイルの数が多すぎます（上限' . self::MAX_FILES . '個）。中のフォルダを1つずつダウンロードしてください。', 413
                    );
                }
                self::assertWithinSize($totalBytes);
            }
        }
        return $entries;
    }

    private static function assertWithinSize(int $bytes): void {
        if ($bytes > self::MAX_TOTAL_BYTES) {
            $limitMb = self::MAX_TOTAL_BYTES / 1024 / 1024;
            throw new DownloadException("サイズが大きすぎます（上限{$limitMb}MB）。中のフォルダやファイルを1つずつダウンロードしてください。", 413);
        }
    }

    private function createZip(array $entries, string $topFolder): string {
        $zipPath = $this->workDir . '/download.zip';
        $zip = new ZipArchive();
        if ($zip->open($zipPath, ZipArchive::CREATE | ZipArchive::EXCL) !== true) {
            throw new RuntimeException('Failed to create zip');
        }
        // 展開したときに散らばらないよう、フォルダ1つにまとめる
        $isAdded = $zip->addEmptyDir($topFolder);
        foreach ($entries as $relativePath => $path) {
            $entryName = $topFolder . '/' . $relativePath;
            if ($path === null) {
                $isAdded = $isAdded && $zip->addEmptyDir($entryName);
                continue;
            }
            if (self::isDatabase($path)) {
                $path = $this->copyDatabase($path, (string)$relativePath);
            }
            $isAdded = $isAdded && $zip->addFile($path, $entryName);
        }
        // ファイルは close() のときに読まれる。途中で消えた場合などは失敗する
        if (!@$zip->close() || !$isAdded) {
            throw new RuntimeException('Failed to write zip');
        }
        return $zipPath;
    }

    private static function isDatabase(string $path): bool {
        return is_file($path)
            && @file_get_contents($path, false, null, 0, strlen(self::SQLITE_HEADER)) === self::SQLITE_HEADER;
    }

    /** SQLiteの付属ファイルか。中身は copyDatabase() の写しに含まれるので、別に入れると食い違う */
    private static function isDatabaseSidecar(string $path): bool {
        return preg_match(self::SQLITE_SIDECAR_PATTERN, $path) === 1
            && self::isDatabase(preg_replace(self::SQLITE_SIDECAR_PATTERN, '', $path));
    }

    /**
     * 書き込みの途中でも壊れていない写しを作る
     * @param string $displayName 失敗したときの説明に使う名前
     */
    private function copyDatabase(string $path, string $displayName): string {
        $copyPath = tempnam($this->workDir, 'db');
        $source = $copy = null;
        try {
            $source = new SQLite3($path, SQLITE3_OPEN_READWRITE);
            $source->enableExceptions(true);
            $source->busyTimeout(self::DATABASE_WAIT_MS);
            $copy = new SQLite3($copyPath);
            $copy->enableExceptions(true);
            $copy->busyTimeout(self::DATABASE_WAIT_MS);
            if (!@$source->backup($copy)) {
                throw new RuntimeException('backup failed');
            }
        } catch (Exception $e) {
            error_log('[Download] database copy failed: ' . $e->getMessage());
            throw new DownloadException("データベース「{$displayName}」が使用中のため、写しを作れませんでした。少し待ってからもう一度試してください。", 409);
        } finally {
            $copy?->close();
            $source?->close();
        }
        return $copyPath;
    }

    /** 同時に作れる数の枠を1つ取る。枠ごとに作業用フォルダがあり、前回の残りがあれば消す */
    private function acquireWorkDir(): void {
        if (!is_dir($this->workRoot) && !@mkdir($this->workRoot, 0700, true) && !is_dir($this->workRoot)) {
            throw new RuntimeException('Failed to create work directory');
        }
        for ($slot = 0; $slot < self::MAX_CONCURRENT; $slot++) {
            $lock = fopen("{$this->workRoot}/slot$slot.lock", 'c');
            if ($lock === false) {
                throw new RuntimeException('Failed to open lock file');
            }
            if (!flock($lock, LOCK_EX | LOCK_NB)) {
                fclose($lock);
                continue;
            }
            $this->lock = $lock;
            $this->workDir = "{$this->workRoot}/slot$slot";
            if (!is_dir($this->workDir) && !mkdir($this->workDir, 0700)) {
                throw new RuntimeException('Failed to create work directory');
            }
            $this->clearWorkDir();
            return;
        }
        throw new DownloadException('ほかの人のダウンロードを準備しています。少し待ってからもう一度試してください。', 503, true);
    }

    private function releaseWorkDir(): void {
        $this->clearWorkDir();
        fclose($this->lock);
        $this->lock = null;
    }

    private function clearWorkDir(): void {
        foreach (array_diff(scandir($this->workDir), ['.', '..']) as $name) {
            unlink($this->workDir . '/' . $name);
        }
    }

    /** 開いたまま削除する。送信が途中で切れても一時ファイルが残らない */
    private function openAndForget(string $path) {
        $stream = fopen($path, 'rb');
        if ($stream === false) {
            throw new RuntimeException('Failed to open prepared file');
        }
        unlink($path);
        return $stream;
    }
}
