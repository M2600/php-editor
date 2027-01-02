<?php

require_once(__DIR__ . '/app_config.php');

/**
 * 「公開」した作品だけを見せるためのリンクを管理するクラス
 *
 * 学生のファイルは動かさず、公開用のフォルダにシンボリックリンクを置く。
 *   public_links/user-programs/<クラスの親>/<クラス>/<利用者>/<一番上のフォルダかファイル>  公開中のもの
 *   public_links/preview/<32桁の乱数>                                                      実行用の一時URL（利用者のフォルダ全体）
 * nginx はこのフォルダにリンクがあるときだけ応答する（docs/PUBLISH_BY_BUTTON.md）。
 */
class PublishLinks {
    private const TOKEN_PATTERN = '/^[0-9a-f]{32}$/';

    private string $userRoot;
    private string $publishedDir;
    private string $previewDir;

    /**
     * @param string $fileRoot 学生のファイルの保存先（末尾に/）
     * @param string $linkRoot リンクを置くフォルダ（末尾に/）
     * @param string $userRoot 利用者のフォルダ（末尾に/）
     */
    public function __construct(string $fileRoot, string $linkRoot, string $userRoot) {
        $this->userRoot = $userRoot;
        $this->publishedDir = $linkRoot . 'user-programs/' . substr($userRoot, strlen($fileRoot));
        $this->previewDir = $linkRoot . 'preview/';
    }

    public static function isEnabled(): bool {
        return AppConfig::get('publish_by_button', false) === true;
    }

    /** 公開の単位（一番上のフォルダかファイルの名前）。利用者のフォルダ自体なら null */
    public function itemOf(string $serverPath): ?string {
        return $this->segments($serverPath)[0] ?? null;
    }

    public function isPublished(string $item): bool {
        return is_link($this->publishedDir . $item);
    }

    /** @return string[] 公開中のものの名前。実体がなくなったリンクは取り除く */
    public function publishedItems(): array {
        $items = [];
        foreach (is_dir($this->publishedDir) ? scandir($this->publishedDir) : [] as $item) {
            if (!is_link($this->publishedDir . $item)) {
                continue;
            }
            if (file_exists($this->userRoot . $item)) {
                $items[] = $item;
            } else {
                $this->unpublish($item);
            }
        }
        return $items;
    }

    public function publish(string $item): void {
        if (str_starts_with($item, '.') || !file_exists($this->userRoot . $item)) {
            throw new RuntimeException('Cannot publish: ' . $item);
        }
        $this->putLink($this->publishedDir, $item, $this->userRoot . $item);
    }

    public function unpublish(string $item): void {
        $link = $this->publishedDir . $item;
        if (is_link($link) && !unlink($link)) {
            throw new RuntimeException('Cannot unpublish: ' . $item);
        }
    }

    /**
     * 名前の変更・移動の後に呼ぶ。一番上での名前の変更なら公開の状態を引き継ぎ、それ以外は公開をやめる。
     * （古いリンクを残すと、同じ名前で作り直したものが勝手に公開される）
     */
    public function onRenamed(string $oldServerPath, string $newServerPath): void {
        $old = $this->segments($oldServerPath);
        $new = $this->segments($newServerPath);
        if ($old === $new) {
            return;
        }
        $wasPublished = count($old) === 1 && $this->isPublished($old[0]);
        if (count($old) === 1) {
            $this->unpublish($old[0]);
        }
        if (count($new) === 1) {
            $this->unpublish($new[0]);
            if ($wasPublished && !str_starts_with($new[0], '.')) {
                $this->publish($new[0]);
            }
        }
    }

    public function onDeleted(string $serverPath): void {
        $segments = $this->segments($serverPath);
        if (count($segments) === 1) {
            $this->unpublish($segments[0]);
        }
    }

    /**
     * 実行用の一時URLの文字列を発行する。渡された文字列がこの利用者のものなら、期限を延ばして使い続ける。
     * 期限はリンクの更新時刻で決まり、過ぎたものはサーバの定期処理が消す。
     */
    public function issuePreviewToken(?string $token): string {
        $target = rtrim($this->userRoot, '/');
        $isReusable = $token !== null && preg_match(self::TOKEN_PATTERN, $token)
            && @readlink($this->previewDir . $token) === $target;
        if (!$isReusable) {
            $token = bin2hex(random_bytes(16));
        }
        $this->putLink($this->previewDir, $token, $target);
        return $token;
    }

    /** リンクを置く。既にあれば、途切れないように置き換える（更新時刻が新しくなる） */
    private function putLink(string $dir, string $name, string $target): void {
        if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
            throw new RuntimeException('Cannot create directory: ' . $dir);
        }
        $temporary = $dir . '.new-' . bin2hex(random_bytes(8));
        if (!symlink($target, $temporary)) {
            throw new RuntimeException('Cannot create link: ' . $name);
        }
        if (!rename($temporary, $dir . $name)) {
            unlink($temporary);
            throw new RuntimeException('Cannot place link: ' . $name);
        }
    }

    /** @return string[] 利用者のフォルダから見たパスを / で分けたもの */
    private function segments(string $serverPath): array {
        if (!str_starts_with($serverPath, $this->userRoot)) {
            return [];
        }
        $segments = array_values(array_filter(
            explode('/', substr($serverPath, strlen($this->userRoot))),
            fn(string $segment): bool => $segment !== '' && $segment !== '.'
        ));
        if (in_array('..', $segments, true)) {
            throw new RuntimeException('Invalid path');
        }
        return $segments;
    }
}
