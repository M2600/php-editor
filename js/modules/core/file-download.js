/**
 * ファイル・フォルダのダウンロード（フォルダはサーバーがzipにする）
 */

import { delayedIndicator, showEditorBanner, showErrorToast } from '../ui/loading.js';
import { redirectToLogin } from '../utils/helpers.js';

// サーバーが同時に作れるzipの数には上限がある。混雑中は、間隔を空けて自動で試し直す
const BUSY_RETRY_COUNT = 20;
const BUSY_RETRY_MS = 3000;
const BUSY_RETRY_JITTER_MS = 2000;

const REVOKE_DELAY_MS = 60000;

let isDownloading = false;

/**
 * @param {string} path ファイルまたはフォルダのパス（"/" ですべて）。エクスプローラーの値（HTMLエスケープ済み）をそのまま渡す
 * @param {Object} mConsole 結果を表示するコンソール
 */
export async function downloadItem(path, mConsole) {
    if (isDownloading) {
        showErrorToast('ダウンロードを準備しています。終わってからもう一度試してください。', { type: 'warning', duration: 3000 });
        return;
    }
    isDownloading = true;
    let closeBanner = null;
    const stopIndicator = delayedIndicator(
        () => { closeBanner = showEditorBanner({ message: 'ダウンロードを準備しています…', type: 'warning' }); },
        () => closeBanner()
    );
    try {
        const response = await requestDownload(path);
        if (response) {
            saveBlob(await response.blob(), getFileName(response));
            // コンソールはHTMLとして表示するため、エスケープ済みの path を使う
            mConsole.print('Downloaded: ' + path, 'success');
        }
    } catch (error) {
        console.error('Download error:', error);
        showErrorToast(error instanceof TypeError
            ? 'ダウンロードできませんでした。ネットワーク接続を確認してください。'
            : error.message);
    } finally {
        stopIndicator();
        isDownloading = false;
    }
}

/** @returns {Promise<Response|null>} ログインが切れていた場合は null */
async function requestDownload(path) {
    for (let attempt = 0; ; attempt++) {
        const response = await fetch('/api/file_download.php', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path })
        });
        if (response.ok) {
            return response;
        }
        if (response.status === 401) {
            redirectToLogin();
            return null;
        }
        const detail = await response.json().catch(() => null);
        if (!detail?.busy || attempt >= BUSY_RETRY_COUNT) {
            throw new Error(detail?.message || `ダウンロードできませんでした (HTTP ${response.status})`);
        }
        await new Promise(resolve => setTimeout(resolve, BUSY_RETRY_MS + Math.random() * BUSY_RETRY_JITTER_MS));
    }
}

function getFileName(response) {
    const match = (response.headers.get('Content-Disposition') || '').match(/filename\*=UTF-8''([^;]+)/);
    return match ? decodeURIComponent(match[1]) : 'download';
}

function saveBlob(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_DELAY_MS);
}
