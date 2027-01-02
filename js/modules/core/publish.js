/**
 * 作品の公開（「公開」ボタン）と、実行に使うURLの取得
 */

import { api } from '../utils/api.js';
import { showErrorToast } from '../ui/loading.js';
import { buildRunUrl, buildPreviewUrl } from '../editor/ace-editor.js';
import { APP_STATE, CONFIG, isPrivateFile } from './config.js';
import { loadExplorer } from './file-manager.js';

const WINDOW_TITLE = '公開';

let previewToken = null;

/**
 * 公開の単位（一番上のフォルダかファイル）を取得
 * @param {string} path ファイルのパス（例: "/app/index.php"）
 * @returns {{name: string, isFolder: boolean}}
 */
function getPublishItem(path) {
    const segments = path.split('/').filter(segment => segment !== '');
    return { name: segments[0], isFolder: segments.length > 1 };
}

/** 「公開」ボタンの機能が有効か（サーバの設定による） */
export function isPublishingEnabled() {
    return Array.isArray(APP_STATE.PUBLISHED_ITEMS);
}

export function isPublished(path) {
    return isPublishingEnabled() && APP_STATE.PUBLISHED_ITEMS.includes(getPublishItem(path).name);
}

/**
 * 実行に使うURLを取得する。公開していない作品では、期限のある一時URLになる。
 * @returns {Promise<{url: string, isPreview: boolean}|null>} 取得できなければ null（画面には通知済み）
 */
export async function getRunUrl(path) {
    let data;
    try {
        data = await api('/api/file_manager.php', { action: 'run_url', path, previewToken });
    } catch (error) {
        console.error('Failed to get run URL:', error);
        return null;
    }
    if (data.status !== 'success') {
        showErrorToast('実行URLを取得できませんでした。');
        return null;
    }
    if (!data.isPreview) {
        return { url: buildRunUrl(CONFIG.FILE_PAGE_BASE_URL, APP_STATE.USER_ID, path), isPreview: false };
    }
    previewToken = data.previewToken;
    return { url: buildPreviewUrl(CONFIG.FILE_PAGE_BASE_URL, previewToken, path), isPreview: true };
}

/** 公開の状態を表示し、切り替えるウィンドウを開く */
export function showPublishDialog(path, editor) {
    if (editor.page.popupWindows.some(popup => popup.title === WINDOW_TITLE)) {
        return;
    }
    const item = getPublishItem(path);
    const contents = document.createElement('div');
    contents.style.maxWidth = '26rem';
    const popup = editor.popupWindow(WINDOW_TITLE, contents);

    const render = () => {
        contents.replaceChildren();
        if (isPublished(path)) {
            renderPublished();
        } else if (isPrivateFile('/' + item.name + (item.isFolder ? '/' : ''))) {
            addText('この名前のファイルやフォルダは、データ保存用のため公開できません。');
        } else {
            renderUnpublished();
        }
    };

    // エクスプローラーから渡るパスはHTMLエスケープ済みなので、innerHTML で表示する
    const addText = (html) => {
        const element = document.createElement('p');
        element.style.margin = '0 0 .5rem';
        element.innerHTML = html;
        contents.appendChild(element);
    };

    const addButton = (label, action) => {
        const button = document.createElement('button');
        button.className = 'meditor-button';
        button.textContent = label;
        button.addEventListener('click', () => changeState(action, button));
        contents.appendChild(button);
    };

    const renderUnpublished = () => {
        if (item.isFolder) {
            addText(`フォルダ「${item.name}」の中身をすべて公開します。`);
        } else {
            addText(`ファイル「${item.name}」だけを公開します。CSSや画像、ほかのページも使う作品は、1つのフォルダにまとめてから公開してください。`);
        }
        addText('URLを知っている人は誰でも開けます。公開した後の編集は、保存するとすぐに反映されます。');
        addButton('公開する', 'publish');
    };

    const renderPublished = () => {
        const url = buildRunUrl(CONFIG.FILE_PAGE_BASE_URL, APP_STATE.USER_ID, path);
        addText(`${item.isFolder ? 'フォルダ' : 'ファイル'}「${item.name}」を公開しています。`);
        const link = document.createElement('a');
        link.href = url;
        link.target = '_blank';
        link.textContent = url;
        link.style.cssText = 'display: block; overflow-wrap: anywhere; color: inherit; margin-bottom: .5rem;';
        contents.appendChild(link);
        const qrCode = document.createElement('div');
        qrCode.style.cssText = 'width: fit-content; padding: 8px; background: #fff; margin-bottom: .5rem;';
        new QRCode(qrCode, { text: url, width: 200, height: 200 });
        contents.appendChild(qrCode);
        addText('公開をやめると、このURLは開けなくなります。ファイルは残ります。');
        addButton('公開をやめる', 'unpublish');
    };

    const changeState = async (action, button) => {
        button.disabled = true;
        try {
            const data = await api('/api/file_manager.php', { action, path });
            if (data.status !== 'success') {
                throw new Error(data.error);
            }
            await loadExplorer(editor.BASE_DIR, api, APP_STATE, editor);
            render();
        } catch (error) {
            console.error('Failed to change publish state:', error);
            if (!error.notified) {
                showErrorToast('公開の設定を変えられませんでした。');
            }
            button.disabled = false;
        }
    };

    render();
    return popup;
}
