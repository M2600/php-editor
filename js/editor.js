

ace.require("ace/ext/language_tools");


var editor = ace.edit("editor");
editor.$blockScrolling = Infinity;
editor.setTheme("ace/theme/monokai");
editor.setFontSize(14);
editor.setShowPrintMargin(false);
editor.setReadOnly(true);
editor.setOptions({
    fontFamily: "monospace",
    enableBasicAutocompletion: true,
    enableSnippets: true,
    enableLiveAutocompletion: true,
    //maxLines: Infinity,
    enableEmmet: true,
    scrollPastEnd: 0.2,
});
editor.getSession().setMode("ace/mode/php");
editor.getSession().setUseWrapMode(true);
editor.getSession().setTabSize(4);
editor.setValue("");

//editor.setKeyboardHandler("ace/keyboard/vim");

document.getElementById("main-body").addEventListener("click", (e) => {
    if (e.target != e.currentTarget) {
        return;
    }
    editor.focus();
    //editor.moveCursorTo(editor.session.getLength(), editor.session.getLine(editor.session.getLength()).length);
})

// remove ctrl-p keybind for mac-emacs users
//delete editor.keyBinding.$defaultHandler.commandKeyBinding["ctrl-p"];
editor.commands.removeCommand("jumptomatching");
// editor.commands.addCommand({
//     name: "golineup",
//     bindKey: { win: "Up", mac: "Up" },  // MacではCommand-Pにしたい場合
//     exec: function(editor) {
//         editor.navigateUp(1); // 1行上に移動するカスタム動作
//     },
//     readOnly: true // 読み取り専用の動作にする
// });



// add save keybind
editor.commands.addCommand({
    name: "save",
    bindKey: {
        win: "Ctrl-S",
        mac: "Command-S"
    },
    exec: function (editor) {
        console.log("save shortcut")
        pushSaveButton();
    }
});

editor.commands.addCommand({
    name: "run",
    bindKey: {
        win: "F10",
        mac: "",
    },
    exec: function (editor) {
        console.log("run shortcut");
        //pushRunButton();
        openInOtherWindow();
    }
})


// remove all keybindings except for ctrl-d
// for (key in editor.keyBinding.$defaultHandler.commandKeyBinding) {
//     if (key !== "ctrl-d" && key !== "command-d")
//         delete editor.keyBinding.$defaultHandler.commandKeyBinding[key]
// }

editor.selection.on('changeCursor', () => {
    console.log("change cursor event");
    const cursorPosition = editor.getCursorPosition().row;
    //editor.scrollToLine(cursorPosition, true, true, function () {});
});


editor.getSession().on('change', () => {
    FILECHANGED = true;
});


//editor.execCommand("showSettingsMenu") 

document.getElementById("editor").style.display = "none";

const DEBUG = true;

const FILEPAGEBASEURL = window.SESSION_DATA?.user_program_base_url || "/user-programs/";

const EXT_LANG = [
    {
        ext: ["php"],
        lang: "php"
    },
    {
        ext: ["html", "htm"],
        lang: "html"
    },
    {
        ext: ["css"],
        lang: "css"
    },
    {
        ext: ["js"],
        lang: "javascript"
    },
    {
        ext: ["txt"],
        lang: "text"
    },
    {
        ext: ["json"],
        lang: "json"
    }
];


var FILELIST = [];
var FILENAME = false;
var READONLY = false;
var FILECHANGED = false;
var USERID = false;
var NEWFILEDISABLED = false;
var UPLOADDISABLED = false;
var DELETEDIALOGDISABLED = false;
var RENAMEDIALOGDISABLED = false;
var DUPLICATEDIALOGDISABLED = false;

var RUNBROWSERTAB = false;


function sessionError() {
    console.error("Session error");
    window.location.href = "/login.php";
}

function resetEditor() {
    let mainBody = document.getElementById("main-body");
    oldElms = mainBody.children;
    for (let i = 0; i < oldElms.length; i++) {
        if (oldElms[i].id != "editor") {
            oldElms[i].remove();
        }
    }
    let editorElm = document.getElementById("editor");
    editorElm.style.display = "none";
}

function removeMenu() {
    let explorerContent = document.getElementById("explorer-content");
    oldMenues = document.getElementsByClassName("file-menu");
    for (let i = 0; i < oldMenues.length; i++) {
        oldMenues[i].remove();
        window.removeEventListener("click", removeMenu);
    }
    explorerContent.style.overflowY = "auto";
}


function fileNameCheck(fileName) {
    allowedChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.";

    if (fileName.length == 0) {
        return false;
    }

    for (let i = 0; i < fileName.length; i++) {
        if (allowedChars.indexOf(fileName[i]) == -1) {
            return false;
        }
    }
    return true;
}

function fileNameExist(filename) {
    $exist = false;

    $FILELIST.forEach(file => {
        if (file == filename) {
            $exist = true;
            return;
        }
    });

    return $exist;
}


function fileMenu(parent, path) {
    removeMenu();

    // ファイルメニュー表示中はエクスプローラーをスクロールできなくする
    let explorerContent = document.getElementById("explorer-content");
    explorerContent.style.overflowY = "hidden";

    window.addEventListener("click", removeMenu);

    let menu = document.createElement("div");
    menu.classList.add("file-menu");
    let rect = parent.getBoundingClientRect();
    //let scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    menu.style.top = (rect.top) + "px";
    menu.style.left = parent.offsetLeft + parent.offsetWidth + "px";
    menu.addEventListener("click", (e) => {
        e.stopPropagation();
    });

    parent.appendChild(menu);

    let duplicateButton = document.createElement("button");
    duplicateButton.classList.add("file-menu-item");
    duplicateButton.innerHTML = "<i class=\"fa-solid fa-copy\"></i>複製";
    duplicateButton.addEventListener("click", async (e) => {
        e.stopPropagation();
        console.log("Duplicate");
        newPath = await duplicateFile(path);
        await loadExplorer();
        await loadFile(newPath);
    });

    menu.appendChild(duplicateButton);

    let renameButton = document.createElement("button");
    renameButton.classList.add("file-menu-item");
    renameButton.innerHTML = "<i class=\"fa-solid fa-pen\"></i>名前変更";
    renameButton.addEventListener("click", (e) => {
        e.stopPropagation();
        console.log("rename");
        renameDialog(path);
        removeMenu();
    });

    menu.appendChild(renameButton);

    let deleteButton = document.createElement("button");
    deleteButton.classList.add("file-menu-item");
    deleteButton.style.color = "red";
    deleteButton.innerHTML = "<i class=\"fa-solid fa-trash\"></i>削除";
    deleteButton.addEventListener("click", (e) => {
        e.stopPropagation();
        console.log("delete");
        deleteDialog(path);
        removeMenu();
    });

    menu.appendChild(deleteButton);

    if (menu.getBoundingClientRect().bottom > document.documentElement.clientHeight) {
        menu.style.top = document.documentElement.clientHeight - menu.clientHeight;
    }
}




async function renameDialog(path) {
    if (RENAMEDIALOGDISABLED) {
        return;
    }
    RENAMEDIALOGDISABLED = true;

    let dialog = document.createElement("div");
    dialog.classList.add("rename-dialog");

    let func = async () => {
        let newName = document.getElementById("new-file-name").value;
        if (!fileNameCheck(newName)) {
            console.error("Invalid file name");
            return;
        }
        if (fileNameExist(newName)) {
            console.error("File name already exists");
            return;
        }
        dialog.remove();
        RENAMEDIALOGDISABLED = false;
        if(FILENAME && !READONLY && FILECHANGED) {
            await saveFile(FILENAME, editor.getValue());
        }
        renameFile(path, newName).then(newPath => {
            loadExplorer().then(() => {
                FILENAME = false;
                loadFile(newPath);
            });
        });
    }

    let newName = document.createElement("input");
    newName.type = "text";
    newName.id = "new-file-name";
    newName.placeholder = "New name";
    newName.value = path;
    newName.addEventListener("change", () => {
        if (!fileNameCheck(newName.value)) {
            newName.style.borderColor = "red";
        }
        else if (fileNameExist(newName.value)) {
            newName.style.borderColor = "orange";
        }
        else {
            newName.style.borderColor = "initial";
        }
    })
    newName.addEventListener("keydown", async (e) => {
        if (e.key == "Enter") {
            func();
        }
    })
    dialog.appendChild(newName);

    let controls = document.createElement("div");
    controls.classList.add("rename-dialog-controls");
    dialog.appendChild(controls);

    let renameButton = document.createElement("button");
    renameButton.innerHTML = "<i class=\"fa-solid fa-check\"></i>Rename";
    renameButton.addEventListener("click", func);
    controls.appendChild(renameButton);

    let cancelButton = document.createElement("button");
    cancelButton.innerHTML = "<i class=\"fa-solid fa-ban\"></i>Cancel";
    cancelButton.addEventListener("click", () => {
        dialog.remove();
        RENAMEDIALOGDISABLED = false;
    });
    controls.appendChild(cancelButton);

    document.body.appendChild(dialog);
    newName.focus();
}


async function deleteDialog(path) {
    if (DELETEDIALOGDISABLED) {
        return;
    }
    DELETEDIALOGDISABLED = true;

    let dialog = document.createElement("div");
    dialog.classList.add("delete-dialog");

    let message = document.createElement("div");
    message.innerHTML = path + ": 本当に削除しますか？";
    dialog.appendChild(message);

    let controls = document.createElement("div");
    controls.classList.add("delete-dialog-controls");
    dialog.appendChild(controls);

    let deleteButton = document.createElement("button");
    deleteButton.innerHTML = "<i class=\"fa-solid fa-check\"></i>削除";
    deleteButton.addEventListener("click", async () => {
        console.log("delete");
        dialog.remove();
        DELETEDIALOGDISABLED = false;
        FILENAME = false;
        await deleteFile(path);
        await loadExplorer();
        FILENAME = false;
        resetEditor();
    });
    controls.appendChild(deleteButton);

    let cancelButton = document.createElement("button");
    cancelButton.innerHTML = "<i class=\"fa-solid fa-ban\"></i>キャンセル";
    cancelButton.addEventListener("click", () => {
        dialog.remove();
        DELETEDIALOGDISABLED = false;
    });
    controls.appendChild(cancelButton);

    document.body.appendChild(dialog);
}



async function loadExplorer() {
    let explorerContent = document.getElementById("explorer-content");
    let explorerTitle = document.getElementById("explorer-title");
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "list",
            path: ""
        }),
    }).then(response => response.json())
        .then(data => {
            //DEBUG && console.log(data);
            if (data.status == "session_error") {
                sessionError();
                return;
            }
            USERID = data.id;
            explorerTitle.innerHTML = USERID + "/";
            explorerContent.innerHTML = "";
            let files = data.files;
            $FILELIST = files;
            files.forEach(file => {
                let fileElement = document.createElement("div");
                fileElement.id = file;
                fileElement.classList.add("file");
                fileElement.addEventListener("click", () => {
                    loadFile(file);
                });

                fileName = document.createElement("div");
                fileName.classList.add("file-name");
                fileName.innerHTML = file;
                fileElement.appendChild(fileName);

                fileControl = document.createElement("div");
                fileControl.classList.add("file-control");
                fileControl.innerHTML = "⋮";
                fileControl.addEventListener("click", (e) => {
                    e.stopPropagation();
                    fileMenu(fileElement, file);
                });

                fileElement.appendChild(fileControl);


                explorerContent.appendChild(fileElement);
            });
            DEBUG && console.log("Explorer loaded");

        });
}


function extToLang(ext) {
    lang = "";
    EXT_LANG.forEach(extLang => {
        if (extLang.ext.indexOf(ext) > -1) {
            DEBUG && console.log(extLang.lang);
            lang = extLang.lang;
        }
    });
    return lang;
}

var PREVIEWTOKEN = null;

// 実行に使うURLを取得する。公開していない作品では、期限のある一時URLになる
async function getRunUrl(filename) {
    const response = await fetch("/api/file_manager.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "run_url", path: "/" + filename, previewToken: PREVIEWTOKEN })
    });
    const data = await response.json();
    if (data.status !== "success") {
        throw new Error("Failed to get run URL");
    }
    const baseUrl = new URL(FILEPAGEBASEURL, window.location.href);
    if (!data.isPreview) {
        return baseUrl.href + USERID + "/" + filename;
    }
    PREVIEWTOKEN = data.previewToken;
    return new URL("../preview/", baseUrl).href + PREVIEWTOKEN + "/" + filename;
}

async function openInOtherWindow() {
    if (!FILENAME) {
        return;
    }
    if (!READONLY) {
        await saveFile(FILENAME, editor.getValue());
    }
    const url = await getRunUrl(FILENAME);
    console.log(RUNBROWSERTAB);
    if (!RUNBROWSERTAB || RUNBROWSERTAB.closed) {
        RUNBROWSERTAB = window.open(url);
    }
    else {
        RUNBROWSERTAB.location.href = url;
        RUNBROWSERTAB.focus();
    }
}

async function showQRCode() {
    console.log("show qr code");
    if (!FILENAME) {
        return;
    }
    if (!READONLY) {
        await saveFile(FILENAME, editor.getValue());
    }
    
    let dialog = document.createElement("div");
    dialog.classList.add("qr-code-dialog");
    dialog.style.position = "absolute";
    dialog.style.padding = ".5rem";
    dialog.style.backgroundColor = "var(--color-bg-alt)";
    dialog.style.color = "var(--color-text-alt)";
    dialog.style.border = "1px solid #666";
    dialog.style.top = "50%";
    dialog.style.left = "50%";
    dialog.style.zIndex = "1000";
    dialog.style.transform = "translate(-50%, -50%)";
    dialog.style.width = "300px";
    dialog.style.height = "300px";
    dialog.style.overflow = "hidden";
    
    let qrCode = new QRCode(dialog, await getRunUrl(FILENAME));
    let closeButton = document.createElement("button");
    closeButton.innerHTML = "<i class=\"fa-solid fa-xmark\"></i>";
    closeButton.style.position = "absolute";
    closeButton.style.top = "0";
    closeButton.style.right = "0";
    closeButton.style.backgroundColor = "var(--color-bg-alt)";
    closeButton.style.color = "var(--color-text-alt)";
    closeButton.style.border = "1px solid #666";
    closeButton.style.cursor = "pointer";
    closeButton.addEventListener("click", () => {
        dialog.remove();
    });
    dialog.appendChild(closeButton);
    document.body.appendChild(dialog);
    document.addEventListener("keydown", function a(e){
        if (e.key == "Escape") {
            dialog.remove();
        }
        document.removeEventListener("keydown", (e) => a);

    });
}

function editorBlockMessage(message) {
    let mainBody = document.getElementById("main-body");

    let messageContainer = document.createElement("div");
    messageContainer.id = "editor-block-message";
    messageContainer.classList.add("editor-block-message");

    let messageText = document.createElement("p");
    messageText.innerHTML = message;
    messageContainer.appendChild(messageText);

    mainBody.appendChild(messageContainer);
}

async function previewImage(imageBase64) {
    let editorElm = document.getElementById("editor");
    editorElm.style.display = "none";

    let imgContainer = document.createElement("div");
    imgContainer.id = "preview-image-container";
    imgContainer.classList.add("preview-image-container");


    let img = document.createElement("img");
    img.id = "preview-image";
    img.classList.add("preview-image");
    img.src = "data:image/png;base64," + imageBase64;
    imgContainer.appendChild(img);

    let mainBody = document.getElementById("main-body");
    mainBody.appendChild(imgContainer);
    READONLY = true;
}


async function loadFile(path) {
    if (FILENAME && !READONLY && FILECHANGED) {
        saveFile(FILENAME, editor.getValue());
    }
    let fileElement = document.getElementById(path);
    let saveButton = document.getElementById("save-button");
    let runButton = document.getElementById("run-button");
    let qrCodeButton = document.getElementById("qr-code-button");
    let fileName = document.getElementById("file-name");
    let openOtherWindow = document.getElementById("open-other-window");

    openOtherWindow.removeEventListener("click", openInOtherWindow);
    saveButton.removeEventListener("click", pushSaveButton);
    runButton.removeEventListener("click", pushRunButton);
    qrCodeButton.removeEventListener("click", showQRCode);

    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "get",
            path: path
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        let editorElm = document.getElementById("editor");
        resetEditor();
        if (data.fileType == "text") {
            READONLY = false;
            editorElm.style.display = "block";
            editor.setValue(data.content);
            mode = "ace/mode/" + extToLang(path.split(".").pop());
            DEBUG && console.log(path.split(".").pop());
            DEBUG && console.log(mode);
            editor.getSession().setMode(mode);
            editor.setReadOnly(false);
            editor.gotoLine(0);
        }
        else if (data.fileType == "image") {
            previewImage(data.content);
        }
        else {
            editorElm.style.display = "none";
            READONLY = true;
            editorBlockMessage("このファイルは表示できません。");
            console.error("Invalid file type");
        }

        FILENAME = path;
        FILECHANGED = false;
        fileName.innerHTML = FILENAME;
        openOtherWindow.addEventListener("click", openInOtherWindow);
        saveButton.addEventListener("click", pushSaveButton);
        runButton.addEventListener("click", pushRunButton);
        qrCodeButton.addEventListener("click", showQRCode);
        DEBUG && console.log("File loaded");

    });

    oldSelectedFile = document.getElementsByClassName("selected-file");
    for (let i = 0; i < oldSelectedFile.length; i++) {
        oldSelectedFile[i].classList.remove("selected-file");
    }
    fileElement.classList.add("selected-file");
    editor.focus();
}

async function pushSaveButton() {
    let logOutput = document.getElementById("log-output");
    logOutput.innerHTML = "";
    if (!FILENAME || READONLY) {
        return;
    }
    let content = editor.getValue();
    saveFile(FILENAME, content).then(() => {
        phpSyntaxCheck(FILENAME);
    });
}

async function pushRunButton() {
    let logOutput = document.getElementById("log-output");
    logOutput.innerHTML = "";
    if (!FILENAME || READONLY) {
        return;
    }
    saveFile(FILENAME, editor.getValue()).then(() => {
        runFile(FILENAME);
    });
}



async function saveFile(path, content) {
    let logOutput = document.getElementById("log-output");
    await fetch("/api/file_manager.php", {
        method: "POST",
        headere: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "save",
            path: path,
            content: content
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File saved");
        logOutput.innerHTML += "<span class=\"success\">File saved</span><br>";
        logOutput.scrollTop = logOutput.scrollHeight;
    })
}


async function renameFile(path, newPath) {
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "rename",
            path: path,
            newPath: newPath,
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File renamed");
        localnewPath = data.newPath;
    })
    return localnewPath;
}

async function duplicateFile(path) {
    if(FILENAME && !READONLY && FILECHANGED) {
        await saveFile(FILENAME, editor.getValue());
    }
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "duplicate",
            path: path,
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File duplicated");
        newPath = data.newPath;
    })
    return newPath;
}

async function deleteFile(path) {
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "delete",
            path: path,
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File deleted");
    })
}


async function runFile(path) {
    let logOutput = document.getElementById("log-output");
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "run",
            path: path
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File run");

        if (data.result) {
            console.log("run error: " + data.message);
        }
        else {
            console.log("run ok");
        }
        data.message.forEach(message => {
            $categoryStr = message.split(":")[0];
            if ($categoryStr.indexOf("error") > -1) {
                logOutput.innerHTML += "<span class=\"error\">" + message.replaceAll("\n", "<br>") + "</span><br>";
            }
            else if ($categoryStr.indexOf("Warning") > -1) {
                logOutput.innerHTML += "<span class=\"warning\">" + message.replaceAll("\n", "<br>") + "</span><br>";
            }
            else {
                logOutput.innerHTML += "<span class=\"info\">" + message.replaceAll("\n", "<br>") + "</span><br>";
            }
        })

        logOutput.scrollTop = logOutput.scrollHeight;
    });
}



async function createFile(path) {
    ret = "";
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "touch",
            path: path
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        DEBUG && console.log("File created");
        ret = data.createdFilePath;
    });
    return ret;
}




async function newFileDialog() {
    if (NEWFILEDISABLED) {
        return;
    }
    NEWFILEDISABLED = true;

    let dialog = document.createElement("div");
    dialog.style.position = "absolute";
    dialog.style.padding = ".5rem";
    dialog.style.backgroundColor = "var(--color-bg-alt)";
    dialog.style.color = "var(--color-text-alt)";
    dialog.style.border = "1px solid #666";
    dialog.style.top = "50%";
    dialog.style.left = "50%";
    dialog.style.zIndex = "1000";
    dialog.style.transform = "translate(-50%, -50%)";


    func = () => {
        let fileName = document.getElementById("new-file-name").value;
        if (!fileNameCheck(fileName)) {
            console.error("Invalid file name");
            return;
        }
        dialog.remove();
        NEWFILEDISABLED = false;
        createFile(fileName).then(path => {
            DEBUG && console.log(path);
            loadExplorer().then(() => {
                loadFile(path);
            })
        });
        loadExplorer();
    }

    let newFileName = document.createElement("input");
    newFileName.type = "text";
    newFileName.id = "new-file-name";
    newFileName.placeholder = "File name";
    newFileName.addEventListener("change", () => {
        if (!fileNameCheck(newFileName.value)) {
            newFileName.style.borderColor = "red";
        }
        else {
            newFileName.style.borderColor = "initial";
        }
    })
    newFileName.addEventListener("keydown", async (e) => {
        if (e.key == "Enter") {
            func();
        }
    })
    dialog.appendChild(newFileName);


    let controls = document.createElement("div");
    controls.style.display = "flex";
    controls.style.flexDirection = "row-reverse";
    controls.style.marginTop = ".2rem";

    let createButton = document.createElement("button");
    createButton.id = "create-file";
    createButton.innerHTML = "<i class=\"fa-solid fa-check\"></i>作成";
    createButton.addEventListener("click", func);
    controls.appendChild(createButton);

    let cancelButton = document.createElement("button");
    cancelButton.innerHTML = "<i class=\"fa-solid fa-ban\"></i>キャンセル";
    cancelButton.addEventListener("click", () => {
        dialog.remove();
        NEWFILEDISABLED = false;
    });
    controls.appendChild(cancelButton);


    dialog.appendChild(controls);

    document.body.appendChild(dialog);

    document.addEventListener("keydown", function a(e){
        if (e.key == "Escape") {
            dialog.remove();
            NEWFILEDISABLED = false;
        }
        document.removeEventListener("keydown", (e) => a);
    });

    newFileName.focus();
}



async function uploadFiles() {
    let input = document.getElementById("file-input");
    files = input.files;
    const fd = new FormData();
    fd.append("action", "upload");
    for (let i = 0; i < files.length; i++) {
        fd.append(i, files[i]);
    }
    await fetch("/api/file_upload.php", {
        method: "POST",
        body: fd,
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }
        ret = data.paths;
        DEBUG && console.log("Files uploaded");
    }).then(() => {
        loadExplorer();
    });
    return ret;
}



async function fileUploadDialog() {
    if (UPLOADDISABLED) {
        return;
    }
    UPLOADDISABLED = true;

    upload = () => {
        uploadFiles();
        dialog.remove();
        UPLOADDISABLED = false;
    }

    let dialog = document.createElement("dic");
    dialog.classList.add("upload-dialog");

    let fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.multiple = true;
    fileInput.id = "file-input";
    dialog.appendChild(fileInput);

    let controls = document.createElement("div");
    controls.classList.add("upload-dialog-controls");

    let uploadButton = document.createElement("button");
    uploadButton.innerHTML = "<i class=\"fa-solid fa-check\"></i>アップロード";
    uploadButton.addEventListener("click", upload);
    controls.appendChild(uploadButton);

    let cancelButton = document.createElement("button");
    cancelButton.innerHTML = "<i class=\"fa-solid fa-ban\"></i>キャンセル";
    cancelButton.addEventListener("click", () => {
        dialog.remove();
        UPLOADDISABLED = false;
    });
    controls.appendChild(cancelButton);

    dialog.appendChild(controls);

    document.body.appendChild(dialog);
    
    document.addEventListener("keydown", function a(e){
        if (e.key == "Escape") {
            dialog.remove();
            UPLOADDISABLED = false;
        }
        document.removeEventListener("keydown", (e) => a);
    });
}

async function phpSyntaxCheck(path) {
    let logOutput = document.getElementById("log-output");
    await fetch("/api/file_manager.php", {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            action: "syntax_check",
            path: path
        })
    }).then(response => response.json()).then(data => {
        DEBUG && console.log(data);
        if (data.status == "error") {
            console.error(data.error);
            return;
        }
        if (data.status == "session_error") {
            sessionError();
            return;
        }

        if (data.result) {
            console.log("syntax error: " + data.message);
            data.message.forEach(message => {
                $categoryStr = message.split(":")[0];
                if ($categoryStr.indexOf("error") > -1) {
                    logOutput.innerHTML += "<span class=\"error\">" + message.replaceAll("\n", "<br>") + "</span><br>";
                }
                else if ($categoryStr.indexOf("warning") > -1) {
                    logOutput.innerHTML += "<span class=\"warning\">" + message.replaceAll("\n", "<br>") + "</span><br>";
                }
                else {
                    logOutput.innerHTML += "<span class=\"info\">" + message.replaceAll("\n", "<br>") + "</span><br>";
                }
            });
        }
        else {
            console.log("syntax ok");
            logOutput.innerHTML += "<span class=\"success\">No syntax error occurred</span><br>";
        }

        logOutput.scrollTop = logOutput.scrollHeight;
    })
}

function phpRun(path) { }



document.getElementById("newFile").addEventListener("click", newFileDialog);
document.getElementById("uploadFile").addEventListener("click", fileUploadDialog);

loadExplorer();
