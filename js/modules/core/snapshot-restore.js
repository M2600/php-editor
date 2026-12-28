// snapshot-restore.js
// 履歴の復元（履歴パネルとAIツールの共通処理）

function createFileList(files) {
    const list = document.createElement('ul');
    list.style.cssText = 'margin:0 0 .8em 1em;padding:0;font-size:.9em;max-height:12em;overflow-y:auto';
    files.forEach(f => {
        const li = document.createElement('li');
        li.textContent = f.path + (f.is_deleted ? '（今はないファイル。もう一度作られます）' : '');
        list.appendChild(li);
    });
    return list;
}

function createText(text) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.marginBottom = '.5em';
    return el;
}

/**
 * 復元の確認ダイアログを表示する
 * @param {object} editor - MEditor インスタンス
 * @param {{path: string, is_deleted: boolean, is_database: boolean}[]} files - 復元で変わるファイル
 * @returns {Promise<{includeDatabase: boolean}|null>} キャンセルした場合は null
 */
function confirmRestore(editor, files) {
    const databases = files.filter(f => f.is_database);
    const others    = files.filter(f => !f.is_database);

    return new Promise((resolve) => {
        const contents = document.createElement('div');
        contents.style.cssText = 'min-width:18em;max-width:32em';

        if (others.length > 0) {
            contents.appendChild(createText('次のファイルを、選んだ時点の内容に戻します:'));
            contents.appendChild(createFileList(others));
        }

        const databaseCheckbox = document.createElement('input');
        databaseCheckbox.type = 'checkbox';
        if (databases.length > 0) {
            const label = document.createElement('label');
            label.style.cssText = 'display:block;cursor:pointer;margin-bottom:.3em';
            label.appendChild(databaseCheckbox);
            label.appendChild(document.createTextNode(' データベースも戻す（その後に増えたデータはなくなります）'));
            contents.appendChild(label);
            contents.appendChild(createFileList(databases));
        }

        const note = createText('今の状態は履歴に残ります。元に戻すときは、復元した後に、履歴の上から2番目を復元してください。');
        note.style.fontSize = '.85em';
        contents.appendChild(note);

        const controls = document.createElement('div');
        controls.style.cssText = 'display:flex;gap:.5em;justify-content:flex-end';
        contents.appendChild(controls);

        const cancelBtn = document.createElement('button');
        cancelBtn.textContent = 'キャンセル';
        cancelBtn.classList.add('meditor-diff-ignore-btn');
        cancelBtn.addEventListener('click', () => { popup.remove(); resolve(null); });
        controls.appendChild(cancelBtn);

        const restoreBtn = document.createElement('button');
        restoreBtn.textContent = '復元する';
        restoreBtn.classList.add('meditor-diff-apply-btn');
        restoreBtn.addEventListener('click', () => {
            popup.remove();
            resolve({ includeDatabase: databaseCheckbox.checked });
        });
        controls.appendChild(restoreBtn);

        // データベースしか変わらないときは、チェックするまで復元するものがない
        const updateRestoreBtn = () => {
            restoreBtn.disabled = others.length === 0 && !databaseCheckbox.checked;
            restoreBtn.style.opacity = restoreBtn.disabled ? '.4' : '1';
        };
        databaseCheckbox.addEventListener('change', updateRestoreBtn);
        updateRestoreBtn();

        const popup = editor.popupWindow('復元の確認', contents);
        const closeBtn = popup.element.querySelector('.meditor-popup-window-close-button');
        if (closeBtn) closeBtn.addEventListener('click', () => resolve(null));
    });
}

/**
 * 変わるファイルを確認してから、選んだ時点の内容に復元する
 * @param {object} options
 * @param {object} options.editor - MEditor インスタンス
 * @param {function} options.api - api(url, body) 関数
 * @param {string} options.hash - 復元する時点のコミットハッシュ
 * @param {string|null} [options.file] - 指定すると、このファイルだけを復元する
 * @param {object|null} [options.currentFile] - 開いているファイル
 * @returns {Promise<{status: 'restored'|'cancelled'|'failed', message: string, hash?: string}>}
 */
export async function restoreSnapshot({ editor, api, hash, file = null, currentFile = null }) {
    // 保存していない変更は履歴に残せず、復元すると失われる
    if (currentFile?.changed && !currentFile.readonly) {
        return { status: 'failed', message: '保存していない変更があります。保存してから、もう一度復元してください。' };
    }
    const preview = await api('/api/git_manager.php', { action: 'restore_preview', hash, file });
    if (preview.status !== 'success') {
        return { status: 'failed', message: preview.message || '復元する内容を確認できませんでした。' };
    }
    if (preview.files.length === 0) {
        return { status: 'failed', message: '今の内容と同じため、変わるファイルはありません。' };
    }
    const choice = await confirmRestore(editor, preview.files);
    if (!choice) {
        return { status: 'cancelled', message: 'ユーザーによりキャンセルしました' };
    }
    const result = await api('/api/git_manager.php', {
        action: 'restore',
        hash,
        file,
        include_database: choice.includeDatabase
    });
    if (result.status !== 'success') {
        return { status: 'failed', message: result.message || '復元できませんでした。' };
    }
    return { status: 'restored', message: '復元しました。', hash: result.hash };
}
