// client.js — Browser JS for sender page (standalone, no template literals)
// This file is read by server.js at startup and injected into senderHtml.

(function() {
'use strict';

window.onerror = function(msg, url, line) {
  var statusText = document.getElementById('statusText');
  var progressWrap = document.getElementById('progressWrap');
  if (progressWrap) progressWrap.classList.add('active');
  if (statusText) {
    statusText.innerHTML = 'JS ERROR: ' + msg + ' (line ' + line + ')';
    statusText.style.color = '#fff';
  }
};

// --- DOM refs ---
var dropZone = document.getElementById('dropZone');
var fileInput = document.getElementById('fileInput');
var folderInput = document.getElementById('folderInput');
var selectFolderBtn = document.getElementById('selectFolderBtn');
var selectFilesBtn = document.getElementById('selectFilesBtn');
var sendBtn = document.getElementById('sendBtn');
var stopBtn = document.getElementById('stopBtn');
var resendBtn = document.getElementById('resendBtn');
var retryBtn = document.getElementById('retryBtn');
var progressWrap = document.getElementById('progressWrap');
var barFill = document.getElementById('barFill');
var pctText = document.getElementById('pctText');
var countText = document.getElementById('countText');
var speedText = document.getElementById('speedText');
var fileInfo = document.getElementById('fileInfo');
var statusText = document.getElementById('statusText');
var failedWrap = document.getElementById('failedWrap');
var failedTitle = document.getElementById('failedTitle');
var logPanel = document.getElementById('logPanel');
var savedCountEl = document.getElementById('savedCount');
var skipCountEl = document.getElementById('skipCount');
var failCountEl = document.getElementById('failCount');
var summaryBar = document.getElementById('summaryBar');
var destBrowser = document.getElementById('destBrowser');
var dbBreadcrumb = document.getElementById('dbBreadcrumb');
var dbList = document.getElementById('dbList');
var dbUseBtn = document.getElementById('dbUseBtn');
var dbRootBtn = document.getElementById('dbRootBtn');
var dbCancelBtn = document.getElementById('dbCancelBtn');
var destBrowseBtn = document.getElementById('destBrowseBtn');
var destResetBtn = document.getElementById('destResetBtn');
var destLabel = document.getElementById('destLabel');
var saveToLabel = document.getElementById('saveToLabel');
var preflightBox = document.getElementById('preflightBox');
var pfDest = document.getElementById('pfDest');
var pfSummary = document.getElementById('pfSummary');
var pfBreakdown = document.getElementById('pfBreakdown');
var pfEta = document.getElementById('pfEta');
var pfSkipDup = document.getElementById('pfSkipDup');
var pfNote = document.getElementById('pfNote');
var startSendBtn = document.getElementById('startSendBtn');
var pfCancelBtn = document.getElementById('pfCancelBtn');

// --- State ---
var destPath = '';
var saveDir = 'File Transfer';
var selectedFiles = [];
var transferAbort = null;
var transferActive = false;
var localFailed = [];
var localSaved = 0;
var localSkipped = 0;
var localFailedCount = 0;
var localSavedBytes = 0;
var localSkippedBytes = 0;
var localFailedBytes = 0;
var lastLogId = 0;
var activeFilter = 'all';
var allLogs = [];
var preflight = null; // upfront duplicate check from receiver
var skipDuplicates = true;
var lastSpeedBps = (function(){ try{ var v = Number(localStorage.getItem('ftLastSpeedBps') || 0); return (isFinite(v) && v > 0) ? v : 0; }catch(e){ return 0; } })();
var DEFAULT_EST_BPS = 15 * 1024 * 1024; // 15 MB/s conservative LAN fallback

// --- Helpers ---
function fmtGB(b) {
  if (b >= 1073741824) return (b / 1073741824).toFixed(1) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(0) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(0) + ' KB';
  return b + ' B';
}

function fmtSpeed(bps) {
  if (!isFinite(bps) || bps < 0) bps = 0;
  if (bps >= 1048576) return (bps / 1048576).toFixed(1) + ' MB/s';
  if (bps >= 1024) return Math.round(bps / 1024) + ' KB/s';
  return Math.round(bps) + ' B/s';
}

function fmtEta(bytes, bps) {
  if (!bytes || bytes <= 0) return '0s';
  var rate = (bps && bps > 0) ? bps : DEFAULT_EST_BPS;
  var sec = Math.max(1, Math.round(bytes / rate));
  if (sec < 60) return '~' + sec + 's';
  var min = Math.floor(sec / 60);
  var rem = sec % 60;
  if (min < 60) return '~' + min + 'm' + (rem ? ' ' + rem + 's' : '');
  var hr = Math.floor(min / 60);
  var rmin = min % 60;
  return '~' + hr + 'h' + (rmin ? ' ' + rmin + 'm' : '');
}

function normalizePath(p) {
  return p.split('\\').join('/');
}

// --- Skip folders (localStorage) ---
var defaultSkipFolders = ['node_modules'];
var skipFolders = JSON.parse(localStorage.getItem('skipFolders') || 'null') || defaultSkipFolders.slice();

function saveSkipFolders() {
  localStorage.setItem('skipFolders', JSON.stringify(skipFolders));
}

function renderSkipTags() {
  var el = document.getElementById('skipTags');
  var cnt = document.getElementById('skipCount');
  if (!el) return;
  el.innerHTML = '';
  skipFolders.forEach(function(name) {
    var tag = document.createElement('span');
    tag.className = 'skip-tag';
    tag.innerHTML = name + '<span class="x" data-skip="' + name + '">&times;</span>';
    el.appendChild(tag);
  });
  if (cnt) cnt.textContent = skipFolders.length + ' rules';
  el.querySelectorAll('.x').forEach(function(x) {
    x.addEventListener('click', function() {
      skipFolders = skipFolders.filter(function(s) { return s !== x.getAttribute('data-skip'); });
      saveSkipFolders();
      renderSkipTags();
    });
  });
}

function initSkipPanel() {
  var head = document.getElementById('skipPanelHead');
  var body = document.getElementById('skipPanelBody');
  var input = document.getElementById('skipInput');
  var addBtn = document.getElementById('skipAddBtn');
  if (head) head.addEventListener('click', function() {
    body.style.display = body.style.display === 'none' ? '' : 'none';
  });
  if (addBtn) addBtn.addEventListener('click', function() {
    var val = input.value.trim();
    if (val && skipFolders.indexOf(val) === -1) {
      skipFolders.push(val);
      saveSkipFolders();
      renderSkipTags();
    }
    input.value = '';
    input.focus();
  });
  if (input) input.addEventListener('keydown', function(e) {
    if (e.key === 'Enter') addBtn.click();
  });
  renderSkipTags();
}

// --- Destination root + subpath (localStorage + server sync across IP changes) ---
function formatDestLabel() {
  var display = destPath ? (saveDir + '\\' + destPath.split('/').join('\\')) : (saveDir + ' (root)');
  if (destLabel) destLabel.textContent = display;
  if (saveToLabel) saveToLabel.textContent = 'Saves to ' + (destPath ? (saveDir + '\\' + destPath.split('/').join('\\')) : saveDir);
}
function persistDest() {
  try {
    localStorage.setItem('ftDestPath', destPath);
    localStorage.setItem('destPath', destPath);
    if (saveDir) localStorage.setItem('destRoot', saveDir);
  } catch(e) {}
  fetch('/prefs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ destPath: destPath })
  }).catch(function() {});
}

// --- Stop / Send-more ---
stopBtn.addEventListener('click', function() {
  if (transferAbort) transferAbort.abort();
  transferActive = false;
  stopBtn.style.display = 'none';
  statusText.textContent = 'Stopped — hit Retry to continue with the same files.';
  statusText.style.color = '#fff';
  // allow retry with same selection
  sendBtn.style.display = '';
  sendBtn.disabled = selectedFiles.length ? false : true;
  sendBtn.textContent = 'Retry Send';
});

resendBtn.addEventListener('click', function() {
  // After a completed batch this button means "send another batch":
  // clear the old selection and restore the picker cleanly.
  resendBtn.style.display = 'none';
  transferDone = false;
  selectedFiles = [];
  fileInfo.innerHTML = '';
  fileInfo.style.display = 'none';
  var sub = document.getElementById('subfolderList');
  if (sub) { sub.style.display = 'none'; sub.innerHTML = ''; }
  if (dropZone) dropZone.style.display = '';
  progressWrap.classList.remove('active');
  barFill.style.width = '0%';
  pctText.textContent = '0%';
  countText.textContent = '0 / 0';
  statusText.textContent = '';
  sendBtn.style.display = '';
  sendBtn.textContent = 'Check & Send';
  sendBtn.disabled = true;
});

// --- Counts & logs ---
function updateCounts() {
  savedCountEl.textContent = localSaved + ' (' + fmtGB(localSavedBytes) + ')';
  skipCountEl.textContent = localSkipped + ' (' + fmtGB(localSkippedBytes) + ')';
  failCountEl.textContent = localFailedCount + ' (' + fmtGB(localFailedBytes) + ')';
  if (localSaved + localSkipped + localFailedCount > 0) {
    summaryBar.classList.add('active');
    summaryBar.innerHTML =
      '<div class="item"><span class="dot green"></span> Saved: ' + fmtGB(localSavedBytes) + '</div>' +
      '<div class="item"><span class="dot yellow"></span> Skipped: ' + fmtGB(localSkippedBytes) + '</div>' +
      '<div class="item"><span class="dot red"></span> Failed: ' + fmtGB(localFailedBytes) + '</div>';
  }
}

function renderLogs() {
  logPanel.innerHTML = '';
  var filtered = activeFilter === 'all' ? allLogs : allLogs.filter(function(l) { return l.type === activeFilter; });
  if (!filtered.length) {
    logPanel.innerHTML = '<div style="color:#666">No entries yet</div>';
    return;
  }
  filtered.forEach(function(l) {
    var d = document.createElement('div');
    var icon = '';
    var cls = l.type;
    if (l.type === 'saved') icon = '\u2705 ';
    else if (l.type === 'skip') {
      if (l.dedupKey && l.dedupKey.startsWith('folder:')) { icon = '\ud83d\udcc1 '; cls = 'folder-skip'; }
      else icon = '\u23f3 ';
    }
    else if (l.type === 'error') icon = '\u274c ';
    else if (l.type === 'info') icon = '\u2139\ufe0f ';
    d.className = cls;
    d.innerHTML = '<span class="time">[' + l.time + ']</span> ' + icon + l.msg;
    logPanel.appendChild(d);
  });
  logPanel.scrollTop = logPanel.scrollHeight;
}

function addLog(entry) {
  allLogs.push(entry);
  if (!entry._noCount) {
    if (entry.type === 'saved') { localSaved++; localSavedBytes += (entry.size || 0); }
    else if (entry.type === 'skip') { localSkipped++; localSkippedBytes += (entry.size || 0); }
    else if (entry.type === 'error') { localFailedCount++; localFailedBytes += (entry.size || 0); }
  }
  updateCounts();
  renderLogs();
}

function addLocalSkipLog(msg, size, dedupKey) {
  addLog({ time: new Date().toLocaleTimeString(), msg: msg, type: 'skip', size: size, dedupKey: dedupKey });
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fileIcon(name) {
  var n = (name || '').toLowerCase();
  if (/\.(jpg|jpeg|png|gif|webp|bmp|heic)$/.test(n)) return '🖼️';
  if (/\.(mp4|mkv|mov|avi|webm)$/.test(n)) return '🎬';
  if (/\.(mp3|wav|ogg|m4a|flac)$/.test(n)) return '🎵';
  if (/\.(pdf)$/.test(n)) return '📕';
  if (/\.(zip|rar|7z|tar|gz)$/.test(n)) return '📦';
  return '📄';
}

var transferDone = false;

function setFiles(files) {
  if (transferActive) return;
  files.forEach(function(f) {
    if (!f._relativePath) f._relativePath = f.webkitRelativePath || f.name;
  });
  selectedFiles = files;
  transferDone = false;
  var totalBytes = files.reduce(function(s, f) { return s + f.size; }, 0);
  var dest = destPath ? saveDir + '\\' + destPath.split('/').join('\\') : saveDir;

  var topFolders = new Set();
  var topFiles = [];
  files.forEach(function(f) {
    var rel = f._relativePath || f.name;
    var parts = rel.split('/');
    if (parts.length > 1) topFolders.add(parts[0]);
    else topFiles.push(f.name);
  });

  var savePreview = dest;
  if (topFolders.size === 1 && topFiles.length === 0) {
    savePreview += '\\' + Array.from(topFolders)[0];
  } else if (topFolders.size > 0) {
    savePreview += '\\' + Array.from(topFolders)[0] + (topFolders.size > 1 ? ' (+ ' + (topFolders.size - 1) + ' more)' : '');
  } else if (topFiles.length === 1) {
    savePreview += '\\' + topFiles[0];
  }

  fileInfo.style.display = files.length ? '' : 'none';
  fileInfo.innerHTML = files.length
    ? ('<b>' + files.length + '</b> file' + (files.length === 1 ? '' : 's') + ' · <b>' + fmtGB(totalBytes) + '</b>' +
      ' <a href="#" id="clearSel" style="color:#aaa;font-size:12px;margin-left:8px;text-decoration:underline">Clear</a>')
    : '';
  var clearLink = document.getElementById('clearSel');
  if (clearLink) {
    clearLink.addEventListener('click', function(e) {
      e.preventDefault();
      if (transferActive) return;
      selectedFiles = [];
      fileInfo.textContent = '';
      fileInfo.style.display = 'none';
      var sub = document.getElementById('subfolderList');
      if (sub) { sub.style.display = 'none'; sub.innerHTML = ''; }
      sendBtn.disabled = true;
      sendBtn.style.display = '';
      resendBtn.style.display = 'none';
    });
  }
  renderSelectedPreview();
  stopBtn.style.display = 'none';
  transferActive = false;
  preflight = null;
  if (dropZone) dropZone.style.display = '';
  if (preflightBox) preflightBox.classList.remove('active');
  // Fresh selection → show Send, hide "send more"
  resendBtn.style.display = 'none';
  sendBtn.style.display = '';
  sendBtn.textContent = 'Check & Send';
  sendBtn.disabled = files.length ? false : true;
}

function renderSelectedPreview() {
  var sub = document.getElementById('subfolderList');
  if (!sub) return;
  if (!selectedFiles.length || transferActive || transferDone) {
    if (!transferDone) { sub.style.display = 'none'; sub.innerHTML = ''; }
    return;
  }
  var MAX_ROWS = 150;
  var html = '<div style="display:flex;justify-content:space-between;align-items:center;padding:.15rem .2rem .4rem;font-size:.8rem;color:#888">' +
    '<span>' + selectedFiles.length + ' selected</span>' +
    '<span style="color:#666">' + fmtGB(selectedFiles.reduce(function(s, f) { return s + f.size; }, 0)) + '</span></div>';
  selectedFiles.slice(0, MAX_ROWS).forEach(function(f, idx) {
    var rel = f._relativePath || f.name;
    html += '<div style="display:flex;align-items:center;gap:.5rem;padding:.3rem .4rem;border-bottom:1px solid #222;font-size:.78rem">' +
      '<span>' + fileIcon(rel) + '</span>' +
      '<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#ddd" title="' + escHtml(rel) + '">' + escHtml(rel) + '</span>' +
      '<span style="color:#888;white-space:nowrap">' + fmtGB(f.size) + '</span>' +
      '<button data-rmsel="' + idx + '" style="background:none;border:none;color:#fff;cursor:pointer;font-size:.85rem">✕</button></div>';
  });
  if (selectedFiles.length > MAX_ROWS) {
    html += '<div style="padding:.4rem;text-align:center;color:#666;font-size:.78rem">… + ' + (selectedFiles.length - MAX_ROWS) + ' more (all will be sent)</div>';
  }
  sub.innerHTML = html;
  sub.style.display = 'block';
  sub.querySelectorAll('[data-rmsel]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      if (transferActive) return;
      var i = parseInt(btn.getAttribute('data-rmsel'), 10);
      selectedFiles.splice(i, 1);
      if (!selectedFiles.length) {
        fileInfo.textContent = '';
        sub.style.display = 'none'; sub.innerHTML = '';
        sendBtn.disabled = true;
      } else {
        setFiles(selectedFiles);
      }
    });
  });
}

// --- Drag & drop ---
dropZone.addEventListener('dragover', function(e) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', function() { dropZone.classList.remove('dragover'); });
dropZone.addEventListener('drop', function(e) {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  var allFiles = [];
  var pending = [];
  Array.from(e.dataTransfer.items).forEach(function(item) {
    var entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
    if (entry) pending.push(scanEntry(entry, ''));
  });
  if (!pending.length) {
    Array.from(e.dataTransfer.files).forEach(function(f) { f._relativePath = f.name; allFiles.push(f); });
    finish();
    return;
  }
  Promise.all(pending).then(finish);
  function finish() {
    if (allFiles.length) setFiles(allFiles);
  }
  function scanEntry(entry, base) {
    return new Promise(function(res) {
      if (entry.isFile) {
        entry.file(function(f) { f._relativePath = base + f.name; allFiles.push(f); res(); }, function() { res(); });
      } else if (entry.isDirectory) {
        var reader = entry.createReader();
        var dirPath = base + entry.name + '/';
        (function readAll() {
          reader.readEntries(function(batch) {
            if (!batch.length) { res(); return; }
            Promise.all(Array.from(batch).map(function(e2) { return scanEntry(e2, dirPath); })).then(readAll);
          }, function() { res(); });
        })();
      } else res();
    });
  }
});

// --- File input ---
selectFilesBtn.addEventListener('click', function() { fileInput.click(); });
fileInput.addEventListener('change', function() {
  if (!fileInput.files.length) return;
  var fileArr = Array.from(fileInput.files);
  fileArr.forEach(function(f) { f._relativePath = f.name; });
  setFiles(fileArr);
});

// --- Browse Folder: native local folder picker ---
selectFolderBtn.addEventListener('click', function() {
  folderInput.value = '';
  folderInput.click();
});
folderInput.addEventListener('change', function() {
  if (!folderInput.files.length) return;
  var fileArr = Array.from(folderInput.files);
  fileArr.forEach(function(f) { f._relativePath = f.webkitRelativePath || f.name; });
  setFiles(fileArr);
});

// --- Destination browser (server-side /dir-tree) ---
var dbCurrentAbs = '';

async function dbLoadDrives() {
  dbList.innerHTML = '<div class="fb-empty">Loading drives...</div>';
  dbBreadcrumb.innerHTML = '<span class="fb-crumb">This PC</span>';
  try {
    var resp = await fetch('/drives');
    var drives = await resp.json();
    if (!drives.length) {
      dbList.innerHTML = '<div class="fb-empty">No drives found</div>';
      return;
    }
    var html = '';
    drives.forEach(function(d) {
      var label = d.letter;
      if (d.name) label += ' (' + d.name + ')';
      var freeStr = d.free > 0 ? ' - ' + fmtGB(d.free) + ' free' : '';
      html += '<div class="fb-folder" data-dbdrive="' + d.letter + '\\">' +
        '<span style="font-size:1.1rem;margin-right:.4rem">\ud83d\udcbe</span>' +
        '<div style="flex:1"><div style="font-weight:600">' + label + '</div>' +
        '<div style="font-size:.7rem;color:#888">' + freeStr + '</div></div>' +
        '<span style="font-size:.75rem;color:#555">\u25b6</span></div>';
    });
    dbList.innerHTML = html;
    dbList.querySelectorAll('.fb-folder').forEach(function(el) {
      el.addEventListener('click', function() {
        dbLoadAbs(el.getAttribute('data-dbdrive'));
      });
    });
    dbUseBtn.textContent = '\ud83d\udccd Use current save folder';
    dbRootBtn.style.display = 'none';
  } catch(e) {
    dbList.innerHTML = '<div class="fb-empty">Error loading drives: ' + e.message + '</div>';
  }
}

async function dbLoadAbs(absPath) {
  absPath = normalizePath(absPath);
  if (/^[A-Za-z]:$/.test(absPath)) absPath = absPath + '\\';
  dbCurrentAbs = absPath;
  dbList.innerHTML = '<div class="fb-empty">Loading...</div>';
  var bcHtml = '<span class="fb-crumb" data-dbabs="">This PC</span>';
  var parts = absPath.split('/').filter(Boolean);
  var acc = '';
  for (var i = 0; i < parts.length; i++) {
    acc = i === 0 ? parts[0] : acc + '/' + parts[i];
    var label = i === 0 ? parts[0] : parts[i];
    bcHtml += '<span class="fb-sep">/</span><span class="fb-crumb" data-dbabs="' + acc + '">' + label + '</span>';
  }
  dbBreadcrumb.innerHTML = bcHtml;
  dbBreadcrumb.querySelectorAll('.fb-crumb').forEach(function(el) {
    el.addEventListener('click', function() {
      var p = el.getAttribute('data-dbabs');
      if (!p) dbLoadDrives(); else dbLoadAbs(p);
    });
  });
  try {
    var resp = await fetch('/dir-tree?abs=' + encodeURIComponent(absPath));
    var dirs = await resp.json();
    if (!dirs.length) {
      dbList.innerHTML = '<div class="fb-empty">No subfolders here</div>';
    } else {
      var html = '';
      dirs.forEach(function(d) {
        html += '<div class="fb-folder" data-dbsub="' + d + '">' +
          '<span style="font-size:1.1rem;margin-right:.4rem">\ud83d\udcc1</span>' +
          '<div style="flex:1"><div style="font-weight:600">' + d + '</div></div>' +
          '<span style="font-size:.75rem;color:#555">\u25b6</span></div>';
      });
      dbList.innerHTML = html;
      dbList.querySelectorAll('.fb-folder').forEach(function(el) {
        el.addEventListener('click', function() {
          var sep = absPath.charAt(absPath.length - 1) === '/' ? '' : '/';
          dbLoadAbs(absPath + sep + el.getAttribute('data-dbsub'));
        });
      });
    }
    dbUseBtn.textContent = '\ud83d\udccd Use: ' + absPath;
    dbRootBtn.style.display = '';
    dbRootBtn.textContent = '\u2b06\ufe0f Set as Root';
    dbRootBtn.style.opacity = '1';
  } catch(e) {
    dbList.innerHTML = '<div class="fb-empty">Error: ' + e.message + '</div>';
  }
}

destBrowseBtn.addEventListener('click', function() {
  destBrowser.classList.add('active');
  dbLoadDrives();
});

if (destResetBtn) {
  destResetBtn.addEventListener('click', async function() {
    try {
      localStorage.removeItem('ftDestPath');
      localStorage.removeItem('destPath');
      localStorage.removeItem('destRoot');
    } catch(e) {}
    destPath = '';
    try {
      var r = await fetch('/prefs/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetRoot: true })
      });
      var d = await r.json();
      if (d.root) saveDir = d.root;
    } catch(e) {}
    formatDestLabel();
    addLocalSkipLog('Destination reset to default: ' + saveDir, 0);
    if (preflightBox && preflightBox.classList.contains('active') && selectedFiles.length) startSend();
  });
}

dbCancelBtn.addEventListener('click', function() {
  destBrowser.classList.remove('active');
});

dbUseBtn.addEventListener('click', function() {
  if (dbCurrentAbs) {
    var normCurrent = normalizePath(dbCurrentAbs);
    var normSave = normalizePath(saveDir);
    if (normCurrent === normSave) {
      destPath = '';
    } else if (normCurrent.startsWith(normSave + '/')) {
      destPath = normCurrent.slice(normSave.length + 1);
    } else {
      statusText.textContent = 'Use "Set as Root" first to save to a different drive.';
      statusText.style.color = '#fff';
      progressWrap.classList.add('active');
      setTimeout(function() { progressWrap.classList.remove('active'); }, 3000);
      return;
    }
  } else {
    destPath = '';
  }
  var displayParts = [saveDir];
  if (destPath) { displayParts.push(destPath.split('/').join('\\')); }
  var display = displayParts.join('\\') + (destPath ? '' : ' (root)');
  destLabel.textContent = display;
  persistDest();
  destBrowser.classList.remove('active');
  if (preflightBox && preflightBox.classList.contains('active') && selectedFiles.length) startSend();
});

dbRootBtn.addEventListener('click', async function() {
  if (!dbCurrentAbs) return;
  try {
    var resp = await fetch('/set-dest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ root: dbCurrentAbs })
    });
    var result = await resp.json();
    if (result.root) {
      saveDir = result.root;
      persistDest();
      destPath = '';
      try { localStorage.setItem('ftDestPath', ''); localStorage.setItem('destPath', ''); } catch(e) {}
      destLabel.textContent = saveDir + ' (root)';
      if (saveToLabel) saveToLabel.textContent = 'Saves to ' + saveDir + ' \u2022 smart folder skip';
      addLocalSkipLog('Destination root changed to: ' + saveDir, 0);
      destBrowser.classList.remove('active');
      if (preflightBox && preflightBox.classList.contains('active') && selectedFiles.length) startSend();
    } else {
      statusText.textContent = 'Error: ' + (result.error || 'Unknown');
      statusText.style.color = '#fff';
      progressWrap.classList.add('active');
      setTimeout(function() { progressWrap.classList.remove('active'); }, 3000);
    }
  } catch(e) {
    statusText.textContent = 'Error changing root: ' + e.message;
    statusText.style.color = '#fff';
    progressWrap.classList.add('active');
    setTimeout(function() { progressWrap.classList.remove('active'); }, 3000);
  }
});

// --- Log tabs ---
document.querySelectorAll('.log-tab').forEach(function(tab) {
  tab.addEventListener('click', function() {
    document.querySelectorAll('.log-tab').forEach(function(t) { t.classList.remove('active'); });
    tab.classList.add('active');
    activeFilter = tab.dataset.tab;
    renderLogs();
  });
});

// --- Fetch server logs ---
async function fetchLogs() {
  try {
    var r = await fetch('/log-events?since=' + lastLogId);
    var data = await r.json();
    if (data.length) {
      var existingDedupKeys = new Set(allLogs.filter(function(l) { return l.dedupKey; }).map(function(l) { return l.dedupKey; }));
      data.forEach(function(e) {
        if (e.dedupKey && existingDedupKeys.has(e.dedupKey)) return;
        addLog(e);
      });
      lastLogId = data[data.length - 1].id;
      updateCounts();
      renderLogs();
    }
  } catch(e) {}
}
// Pause log polling while uploading: frees a browser connection slot
// (HTTP/1.1 allows ~6 per host) and CPU for the transfer itself.
setInterval(function() { if (!transferActive) fetchLogs(); }, 1000);
initSkipPanel();

// Init dest label from server (survives IP/URL changes) and sync with localStorage
(async function() {
  try {
    var r = await fetch('/dest-root');
    var d = await r.json();
    if (d.root) saveDir = d.root;
    if (typeof d.destPath === 'string') destPath = d.destPath;
    try {
      if (saveDir) localStorage.setItem('destRoot', saveDir);
      localStorage.setItem('ftDestPath', destPath || '');
      localStorage.setItem('destPath', destPath || '');
    } catch(e) {}
    formatDestLabel();
  } catch(e) {}
})();

// --- Upfront duplicate check at receiver save destination ---
function buildUploadList() {
  return selectedFiles.map(function(f) {
    var relPath = f._relativePath || f.webkitRelativePath || f.name;
    var uploadName = destPath ? destPath + '/' + relPath : relPath;
    return { _file: f, name: uploadName, size: f.size };
  }).filter(function(f) {
    var lower = normalizePath(f.name).toLowerCase();
    return lower.indexOf('.git/') === -1 && lower.indexOf('.git\\') === -1 && lower !== '.git';
  }).sort(function(a, b) { return a.size - b.size; });
}

async function startSend() {
  if (!selectedFiles.length || transferActive) return;
  var list = buildUploadList();
  if (!list.length) return;
  // Reset counters/logs only when starting a fresh preflight review
  failedWrap.classList.remove('active');
  localSaved = 0; localSkipped = 0; localFailedCount = 0;
  localSavedBytes = 0; localSkippedBytes = 0; localFailedBytes = 0;
  allLogs = [];
  updateCounts();
  renderLogs();

  // Hide picker and file list while checking / sending so UI stays clean
  if (dropZone) dropZone.style.display = 'none';
  var subHide = document.getElementById('subfolderList');
  if (subHide) subHide.style.display = 'none';
  if (fileInfo) fileInfo.style.display = 'none';
  preflightBox.classList.add('active');
  sendBtn.style.display = 'none';
  if (pfDest) pfDest.textContent = '';
  pfSummary.textContent = '';
  pfBreakdown.innerHTML = '<div class="pf-line"><span>Checking receiver folder…</span><span></span></div>';
  if (pfEta) pfEta.textContent = '';
  pfNote.textContent = '';
  startSendBtn.disabled = true;
  startSendBtn.textContent = 'Checking…';
  try {
    var resp = await fetch('/preflight', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: list.map(function(f) { return { name: f.name, size: f.size }; }) })
    });
    preflight = await resp.json();
    renderPreflight(list);
  } catch(e) {
    preflight = null;
    var totalBytes = list.reduce(function(s, f) { return s + f.size; }, 0);
    pfSummary.textContent = list.length + ' selected (' + fmtGB(totalBytes) + ')';
    pfBreakdown.innerHTML = '<div class="pf-line"><span>Duplicate check</span><span>Failed</span></div>';
    pfNote.textContent = 'Could not reach the receiver. No files will be skipped.';
    startSendBtn.disabled = false;
    startSendBtn.textContent = 'Start sending (' + list.length + ' files · ' + fmtGB(totalBytes) + ')';
  }
}

function renderPreflight(list) {
  if (!preflight || !list) return;
  var pf = preflight;
  var total = pf.totalFiles || 0, totalSize = pf.totalSize || 0;
  var dupCount = pf.duplicateCount || 0, dupSize = pf.duplicateSize || 0;
  var willSkip = skipDuplicates && pf.checkable;
  var sendCount = willSkip ? (pf.toSendCount || 0) : total;
  var sendSize = willSkip ? (pf.toSendSize || 0) : totalSize;

  if (pfDest) pfDest.textContent = '';
  pfBreakdown.innerHTML =
    '<div class="pf-line"><span>Selected</span><span>' + total + ' · ' + fmtGB(totalSize) + '</span></div>' +
    (dupCount ? '<div class="pf-line"><span>Duplicates (' + (willSkip ? 'skipped' : 'overwrite') + ')</span><span>' + dupCount + ' · ' + fmtGB(dupSize) + '</span></div>' : '') +
    (pf.differentSizeCount ? '<div class="pf-line"><span>Changed size</span><span>' + pf.differentSizeCount + '</span></div>' : '') +
    '<div class="pf-line"><span>Will send</span><span>' + sendCount + ' · ' + fmtGB(sendSize) + '</span></div>';

  var estBps = (pf.estimatedSpeedBps && pf.estimatedSpeedBps > 0) ? pf.estimatedSpeedBps : (lastSpeedBps || DEFAULT_EST_BPS);
  if (pfEta) {
    if (sendCount === 0) {
      pfEta.textContent = 'All files already exist at destination.';
    } else {
      var etaText = 'Est. time: ' + fmtEta(sendSize, estBps) + ' (~' + fmtSpeed(estBps) + ')';
      if (willSkip && dupSize > 0) {
        etaText += ' · saves ' + fmtEta(dupSize, estBps);
      }
      pfEta.textContent = etaText;
    }
  }

  var notes = [];
  if (!pf.checkable) notes.push(pf.note || 'Receiver storage cannot be checked; no files will be skipped.');
  else if (willSkip && sendCount === 0) notes.push('Uncheck "Skip duplicates" to overwrite all.');
  else if (!skipDuplicates && dupCount) notes.push('Matching files will be overwritten.');
  pfNote.textContent = notes.join(' ');

  startSendBtn.disabled = (willSkip && sendCount === 0);
  startSendBtn.textContent = (willSkip && sendCount === 0)
    ? 'Nothing new to send'
    : 'Send ' + sendCount + (sendCount === 1 ? ' file' : ' files');
}

if (pfSkipDup) pfSkipDup.addEventListener('change', function() {
  skipDuplicates = pfSkipDup.checked;
  renderPreflight(buildUploadList());
});
if (pfCancelBtn) pfCancelBtn.addEventListener('click', function() {
  preflightBox.classList.remove('active');
  if (dropZone) dropZone.style.display = '';
  if (fileInfo && selectedFiles.length) fileInfo.style.display = '';
  renderSelectedPreview();
  sendBtn.style.display = '';
});

function executeSend() {
  var full = buildUploadList();
  var willSkip = !!(skipDuplicates && preflight && preflight.checkable && preflight.toSend);
  var files = willSkip
    ? preflight.toSend.map(function(x) { return full[x.idx]; }).filter(Boolean)
    : full;
  var skippedCount = willSkip ? (full.length - files.length) : 0;
  var skippedBytes = skippedCount
    ? full.reduce(function(s, f) { return s + f.size; }, 0) - files.reduce(function(s, f) { return s + f.size; }, 0)
    : 0;
  preflightBox.classList.remove('active');
  sendFiles(files, { skipDuplicates: willSkip, skippedCount: skippedCount, skippedBytes: skippedBytes });
}

// --- Send files (only called after explicit "Start sending") ---
async function sendFiles(files, options) {
  options = options || {};
  var willSkip = !!options.skipDuplicates;
  var skippedCount = options.skippedCount || 0;
  var skippedBytes = options.skippedBytes || 0;
  if (skippedCount) {
    localSkipped = skippedCount;
    localSkippedBytes = skippedBytes;
    addLog({ time: new Date().toLocaleTimeString(), msg: 'SKIP: ' + skippedCount + ' duplicates already at destination (' + fmtGB(skippedBytes) + ') — same name + exact size', type: 'skip', size: skippedBytes, dedupKey: 'preflight-skip', _noCount: true });
    updateCounts();
  }
  sendBtn.style.display = 'none';
  stopBtn.style.display = '';
  resendBtn.style.display = 'none';
  if (dropZone) dropZone.style.display = 'none';
  if (fileInfo) fileInfo.style.display = 'none';
  var subStart = document.getElementById('subfolderList');
  if (subStart) subStart.style.display = 'none';
  retryBtn.disabled = true;
  progressWrap.classList.add('active');
  barFill.style.width = '0%';
  pctText.textContent = '0%';
  statusText.textContent = 'Starting transfer...';
  statusText.style.color = '';
  transferActive = true;
  transferAbort = new AbortController();

  var missingFiles = files.slice().sort(function(a, b) { return a.size - b.size; });
  var total = missingFiles.length;
  var completed = 0;
  var bytesTotal = missingFiles.reduce(function(s, f) { return s + f.size; }, 0);
  var bytesSent = 0;
  var startTime = Date.now();
  var lastTickBytes = 0;
  var lastTickTime = Date.now();
  var peakBps = 0;
  localFailed = [];

  function fmtSpeed(bps) {
    if (!isFinite(bps) || bps < 0) bps = 0;
    if (bps >= 1048576) return (bps / 1048576).toFixed(1) + ' MB/s';
    if (bps >= 1024) return Math.round(bps / 1024) + ' KB/s';
    return Math.round(bps) + ' B/s';
  }

  // Live bytes = finished files + in-flight progress (fetch has no
  // upload-progress events, so uploads below use XHR instead).
  function liveBytes() {
    var live = bytesSent;
    for (var li = 0; li < missingFiles.length; li++) live += (missingFiles[li]._loaded || 0);
    if (live > bytesTotal) live = bytesTotal;
    return live;
  }

  function updateUI() {
    var live = liveBytes();
    var pct = bytesTotal > 0 ? Math.round((live / bytesTotal) * 100) : 0;
    if (pct > 100) pct = 100;
    barFill.style.width = pct + '%';
    pctText.textContent = pct + '%';
    countText.textContent = completed + ' / ' + total;
    var now = Date.now();
    var elapsed = (now - startTime) / 1000;
    var tickDt = (now - lastTickTime) / 1000;
    var inst = tickDt > 0 ? (live - lastTickBytes) / tickDt : 0;
    if (inst < 0) inst = 0;
    var avg = elapsed > 0 ? live / elapsed : 0;
    // Prefer instantaneous speed while moving; fall back to average when idle.
    var show = (live < bytesTotal && inst > 0) ? inst : avg;
    if (show > peakBps) peakBps = show;
    if (elapsed > 0.2 || completed === total) speedText.textContent = fmtSpeed(show);
    lastTickBytes = live;
    lastTickTime = now;
  }

  var uiTimer = setInterval(function() { if (transferActive) updateUI(); }, 250);

  // XHR upload with real upload-progress (fetch can't report it,
  // which is why speed used to stick at 0 until a file finished).
  function uploadFileXHR(url, file, item) {
    return new Promise(function(resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      if (transferAbort) {
        transferAbort.signal.addEventListener('abort', function() { try { xhr.abort(); } catch(e) {} });
      }
      xhr.upload.onprogress = function(e) {
        if (e.lengthComputable) {
          item._loaded = e.loaded;
        } else {
          item._loaded = 0;
        }
      };
      xhr.onload = function() {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.responseText);
        else {
          var err = new Error('HTTP ' + xhr.status);
          err.status = xhr.status;
          reject(err);
        }
      };
      xhr.onerror = function() { reject(new Error('Network error')); };
      xhr.onabort = function() {
        var err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      };
      try { xhr.send(file); } catch(e) { reject(e); }
    });
  }

  // Register batch with host PC so the receiver dashboard shows live progress too
  var activeTransferId = null;
  try {
    var dRes = await fetch('/devices');
    if (dRes.ok) {
      var devs = await dRes.json();
      var hostDev = Array.isArray(devs) ? devs.find(function(d) { return d.isHost; }) : null;
      if (hostDev) {
        var qRes = await fetch('/send-to-device', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetDeviceId: hostDev.id,
            senderId: 'direct_sender',
            senderName: 'Direct Upload',
            files: missingFiles.map(function(f) { return { name: f.name, size: f.size }; }),
            skipDuplicates: willSkip,
            skippedCount: skippedCount,
            skippedBytes: skippedBytes
          })
        });
        if (qRes.ok) {
          var qData = await qRes.json();
          if (qData && qData.transferId) activeTransferId = qData.transferId;
        }
      }
    }
  } catch(e) {}

  // Smart adaptive concurrency: 6 parallel for small files, 3 for medium, 2 for huge videos
  var queue = missingFiles.slice();
  var activeWorkers = 0;
  var activeBytes = 0;
  var activeLarge = 0;
  var lastUIUpdate = Date.now();

  function maxAllowed(nextSize) {
    if (nextSize >= 50 * 1024 * 1024) return 2;
    if (nextSize >= 10 * 1024 * 1024) return 3;
    return 6;
  }

  statusText.textContent = 'Sending ' + total + ' files (smart parallel)...';

  function pump() {
    while (queue.length && transferActive) {
      var nextItem = queue[0];
      var isLarge = nextItem.size >= 50 * 1024 * 1024;
      var cap = maxAllowed(nextItem.size);
      if (activeWorkers >= cap) break;
      if (isLarge && activeLarge >= 2) break;
      if (activeWorkers > 0 && activeBytes >= 150 * 1024 * 1024 && activeWorkers >= 2) break;

      queue.shift();
      activeWorkers++;
      activeBytes += nextItem.size;
      if (isLarge) activeLarge++;

      (function(item, lg) {
        uploadOne(item).then(function() {
          activeWorkers--;
          activeBytes -= item.size;
          if (lg) activeLarge--;
          if (transferActive) pump();
        }, function() {
          activeWorkers--;
          activeBytes -= item.size;
          if (lg) activeLarge--;
          if (transferActive) pump();
        });
      })(nextItem, isLarge);
    }
  }

  async function uploadOne(item) {
    if (!transferActive) return;
    item._loaded = 0;
    try {
      var upUrl = '/upload?name=' + encodeURIComponent(item.name) + '&size=' + item.size +
        (activeTransferId ? '&transferId=' + encodeURIComponent(activeTransferId) : '') +
        '&skipDuplicates=' + (willSkip ? '1' : '0');
      await uploadFileXHR(upUrl, item._file, item);
      item._loaded = 0;
      completed++;
      bytesSent += item.size;
      var now = Date.now();
      if (now - lastUIUpdate > 300 || completed === total) {
        updateUI();
        lastUIUpdate = now;
      }
    } catch(err) {
      item._loaded = 0;
      if (err.name === 'AbortError') {
        statusText.textContent = 'Stopped — hit Retry to continue with the same files.';
        statusText.style.color = '#fff';
        stopBtn.style.display = 'none';
        transferActive = false;
        try { clearInterval(uiTimer); } catch(e) {}
        sendBtn.style.display = '';
        sendBtn.disabled = false;
        sendBtn.textContent = 'Retry Send';
        return;
      }
      // Safe retry queue (never uses idx--, so the same file is NEVER uploaded multiple times at once)
      if ((err.message === 'Network error' || err.name === 'TypeError' || (err.status && err.status >= 500)) && (item._retries || 0) < 2) {
        item._retries = (item._retries || 0) + 1;
        await new Promise(function(r) { setTimeout(r, 800 * item._retries); });
        if (transferActive) queue.push(item);
        return;
      }
      completed++;
      bytesSent += item.size;
      localFailed.push({ file: item._file, reason: err.message });
      updateUI();
    }
  }

  pump();
  await new Promise(function(resolve) {
    var check = setInterval(function() {
      if (!transferActive || (queue.length === 0 && activeWorkers === 0)) { clearInterval(check); resolve(); }
    }, 100);
  });

  try { clearInterval(uiTimer); } catch(e) {}
  if (!transferActive) return; // stopped or disconnected — keep that message
  updateUI();
  var elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  var avgBps = bytesSent / ((Date.now() - startTime) / 1000 || 1);
  var avgSpeed = fmtSpeed(avgBps);
  if (bytesSent >= 1024 * 100 && avgBps > 0 && isFinite(avgBps)) {
    lastSpeedBps = lastSpeedBps > 0 ? Math.round(lastSpeedBps * 0.6 + avgBps * 0.4) : Math.round(avgBps);
    try { localStorage.setItem('ftLastSpeedBps', String(lastSpeedBps)); } catch(e) {}
    fetch('/prefs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lastSpeedBps: lastSpeedBps }) }).catch(function() {});
  }
  speedText.textContent = avgSpeed;
  statusText.innerHTML = 'Done. ' + completed + ' files processed (' + elapsed + 's, avg ' + avgSpeed + ', peak ' + fmtSpeed(peakBps) + ')<br>' +
    '<span style="color:#fff">Sent: ' + fmtGB(bytesSent) + '</span> &bull; ' +
    '<span style="color:#fff">Skipped: ' + fmtGB(localSkippedBytes) + '</span> &bull; ' +
    '<span style="color:#fff">Failed: ' + fmtGB(localFailedBytes) + '</span>';
  statusText.style.color = '#fff';
  barFill.style.width = '100%';
  pctText.textContent = '100%';
  stopBtn.style.display = 'none';
  transferActive = false;
  transferDone = true;

  if (localFailed.length) {
    failedWrap.classList.add('active');
    failedTitle.textContent = 'Failed (' + localFailed.length + ')';
    retryBtn.disabled = false;
    retryBtn.onclick = function() {
      failedWrap.classList.remove('active');
      transferDone = false;
      sendBtn.style.display = '';
      sendFiles(localFailed.map(function(f) { return f.file; }), { skipDuplicates: false });
    };
  }
  // Batch done → hide Send for good, show "Send more" to start a fresh batch.
  sendBtn.style.display = 'none';
  resendBtn.style.display = '';
  resendBtn.textContent = 'Send more';
  var subDone = document.getElementById('subfolderList');
  if (subDone) { subDone.style.display = 'none'; subDone.innerHTML = ''; }
  if (dropZone) dropZone.style.display = 'none';
  if (fileInfo) { fileInfo.innerHTML = ''; fileInfo.style.display = 'none'; }
}

sendBtn.addEventListener('click', function() {
  if (!selectedFiles.length) return;
  startSend(); // runs preflight review only — upload starts on "Start sending"
});
if (startSendBtn) startSendBtn.addEventListener('click', executeSend);

})();
