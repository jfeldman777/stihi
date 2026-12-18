/* Record a poem, then save it into the voice library folder by button. */
(function () {
  var pending = new Map();
  var saved = {};
  var urls = new Map();
  var widgets = new Set();
  var audio = new Audio();
  var playingKey = null;
  var recorder = null;
  var recKey = null;
  var recGen = 0;
  var recTimer = null;
  var authorPin = '';
  // Measured lengths in seconds, keyed like voice files (s:0096).
  var durations = {};
  var measuring = {};
  // Filled after the worker is deployed. Empty means the public site only plays in this tab.
  var PUBLIC_VOICE_SERVER = 'https://poem-voices.jfeldman777.workers.dev';

  function voiceBase() {
    var host = location.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return '';
    return PUBLIC_VOICE_SERVER.replace(/\/$/, '');
  }

  function voiceUrl(path) {
    var base = voiceBase();
    return base ? base + path : path;
  }

  function askPin(purpose) {
    if (!voiceBase()) return '';
    if (/^\d{4}$/.test(authorPin)) return authorPin;
    var entered = window.prompt(purpose || 'Код из 4 цифр, чтобы сохранить запись на сервер');
    if (entered == null) return null;
    entered = String(entered).trim();
    if (!/^\d{4}$/.test(entered)) return false;
    authorPin = entered;
    return authorPin;
  }

  audio.addEventListener('ended', function () {
    playingKey = null;
    paintAll();
  });

  function has(key) { return pending.has(key) || Object.prototype.hasOwnProperty.call(saved, key); }

  function loadLibrary() {
    if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost' && !voiceBase()) return;
    fetch(voiceUrl('/voices/index.json'), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error();
      return res.json();
    }).then(function (data) {
      saved = data && typeof data === 'object' ? data : {};
      paintAll();
    }).catch(function () {});
  }

  function clearDuration(key) {
    delete durations[key];
    delete measuring[key];
  }

  function hold(key, blob) {
    if (urls.has(key)) URL.revokeObjectURL(urls.get(key));
    urls.set(key, URL.createObjectURL(blob));
    pending.set(key, blob);
    clearDuration(key);
    paintAll();
  }

  function dropLocal(key) {
    if (playingKey === key) {
      audio.pause();
      playingKey = null;
    }
    pending.delete(key);
    if (urls.has(key)) {
      URL.revokeObjectURL(urls.get(key));
      urls.delete(key);
    }
    clearDuration(key);
  }

  function forget(key) {
    var onServer = Object.prototype.hasOwnProperty.call(saved, key);
    if (onServer) {
      var pin = askPin();
      if (pin === null || pin === false) return;
      var headers = { 'X-Voice-Key': key };
      if (pin) headers['X-Voice-Pin'] = pin;
      fetch(voiceUrl('/voices/delete'), { method: 'POST', headers: headers }).then(function (res) {
        if (res.status === 401) authorPin = '';
        if (!res.ok) return;
        dropLocal(key);
        delete saved[key];
        paintAll();
      }).catch(function () {});
      return;
    }
    dropLocal(key);
    paintAll();
  }

  function readFailure(res) {
    return res.json().catch(function () { return {}; }).then(function (body) {
      var err = new Error((body && body.error) || 'fail');
      err.status = res.status;
      throw err;
    });
  }

  function saveToLibrary(key, status) {
    var blob = pending.get(key);
    if (!blob) {
      status.textContent = 'Сначала запишите';
      return;
    }
    if (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost' && !voiceBase()) {
      status.textContent = 'Сервер записей ещё не подключён. Послушать можно, пока страница открыта.';
      return;
    }
    var pin = askPin();
    if (pin === null) return;
    if (pin === false) {
      status.textContent = 'Нужны 4 цифры';
      return;
    }
    status.textContent = 'Сохраняю…';
    var headers = { 'Content-Type': blob.type || 'audio/webm', 'X-Voice-Key': key };
    if (pin) headers['X-Voice-Pin'] = pin;
    fetch(voiceUrl('/voices/save'), { method: 'POST', headers: headers, body: blob }).then(function (res) {
      if (!res.ok) return readFailure(res);
      return res.json();
    }).then(function (info) {
      saved[key] = info.file;
      pending.delete(key);
      if (urls.has(key)) {
        URL.revokeObjectURL(urls.get(key));
        urls.delete(key);
      }
      status.textContent = 'Сохранено в библиотеку';
      paintAll();
    }).catch(function (err) {
      if (err && err.status === 401) authorPin = '';
      status.textContent = (err && err.status && err.message) ? err.message : 'Не удалось записать в библиотеку';
    });
  }

  loadLibrary();

  function paintAll() {
    widgets.forEach(function (w) {
      if (w.node.isConnected) {
        w.seen = true;
        w.paint();
      } else if (w.seen) widgets.delete(w);
    });
  }

  function track(node, paint) {
    var w = { node: node, paint: paint, seen: false };
    widgets.add(w);
    paint();
    var left = 8;
    function wait() {
      requestAnimationFrame(function () {
        if (!widgets.has(w)) return;
        if (w.node.isConnected) {
          w.seen = true;
          w.paint();
        } else if (left > 0) {
          left -= 1;
          wait();
        }
      });
    }
    wait();
  }

  function mimeType() {
    if (!window.MediaRecorder) return '';
    var types = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    for (var i = 0; i < types.length; i++) {
      if (MediaRecorder.isTypeSupported(types[i])) return types[i];
    }
    return '';
  }

  function clock(ms) {
    var s = Math.floor(ms / 1000);
    return formatSeconds(s);
  }

  function formatSeconds(sec) {
    var s = Math.max(0, Math.floor(sec + 1e-6));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function usableDuration(value) {
    return typeof value === 'number' && isFinite(value) && value > 0 ? value : null;
  }

  function decodeBlobDuration(blob) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !blob) return Promise.resolve(null);
    var ctx = new AC();
    return blob.arrayBuffer().then(function (buf) {
      return ctx.decodeAudioData(buf.slice(0));
    }).then(function (decoded) {
      var sec = usableDuration(decoded.duration);
      return ctx.close().catch(function () {}).then(function () { return sec; });
    }).catch(function () {
      try { ctx.close(); } catch (e) {}
      return null;
    });
  }

  function elementDuration(url) {
    return new Promise(function (resolve) {
      var probe = document.createElement('audio');
      probe.preload = 'metadata';
      var settled = false;
      function finish(sec) {
        if (settled) return;
        settled = true;
        probe.removeAttribute('src');
        try { probe.load(); } catch (e) {}
        resolve(usableDuration(sec));
      }
      function tryFinish() {
        var sec = usableDuration(probe.duration);
        if (sec) finish(sec);
      }
      probe.addEventListener('loadedmetadata', function () {
        if (usableDuration(probe.duration)) {
          finish(probe.duration);
          return;
        }
        // WebM/Opus often reports Infinity until a far seek forces the real length.
        try { probe.currentTime = 1e101; } catch (e) {}
      });
      probe.addEventListener('durationchange', tryFinish);
      probe.addEventListener('timeupdate', tryFinish);
      probe.addEventListener('seeked', tryFinish);
      probe.addEventListener('error', function () { finish(null); });
      setTimeout(function () { finish(null); }, 8000);
      probe.src = url;
    });
  }

  function measureDuration(key) {
    if (!has(key)) return Promise.resolve(null);
    if (usableDuration(durations[key])) return Promise.resolve(durations[key]);
    if (measuring[key]) return measuring[key];
    measuring[key] = urlFor(key).then(function (url) {
      if (!url) return null;
      var blob = pending.get(key) || null;
      return elementDuration(url).then(function (sec) {
        if (sec) return sec;
        return blob ? decodeBlobDuration(blob) : null;
      });
    }).then(function (sec) {
      delete measuring[key];
      if (sec && has(key)) {
        durations[key] = sec;
        paintAll();
      }
      return sec;
    }).catch(function () {
      delete measuring[key];
      return null;
    });
    return measuring[key];
  }

  // Span with «(M:SS)» next to a title when this key has a recording.
  function durationMark(key) {
    var span = document.createElement('span');
    span.className = 'voice-dur';
    span.hidden = true;
    track(span, function () {
      if (!has(key)) {
        span.hidden = true;
        span.textContent = '';
        return;
      }
      var sec = usableDuration(durations[key]);
      if (sec) {
        span.textContent = '(' + formatSeconds(sec) + ')';
        span.hidden = false;
        return;
      }
      span.hidden = true;
      span.textContent = '';
      measureDuration(key);
    });
    return span;
  }

  function stopPlayback() {
    if (!audio.paused) audio.pause();
    playingKey = null;
  }

  function urlFor(key) {
    if (pending.has(key)) {
      if (!urls.has(key)) urls.set(key, URL.createObjectURL(pending.get(key)));
      return Promise.resolve(urls.get(key));
    }
    if (saved[key]) return Promise.resolve(voiceUrl('/voices/file/' + encodeURIComponent(saved[key])));
    return Promise.resolve(null);
  }

  function togglePlay(key) {
    if (!has(key)) return;
    if (playingKey === key && !audio.paused) {
      stopPlayback();
      paintAll();
      return;
    }
    if (recorder && recorder.state === 'recording') return;
    urlFor(key).then(function (url) {
      if (!url) return;
      stopPlayback();
      audio.src = url;
      playingKey = key;
      audio.play().catch(function () { playingKey = null; paintAll(); });
      paintAll();
    });
  }

  function stopRecording() {
    recGen += 1;
    if (recTimer) {
      clearInterval(recTimer);
      recTimer = null;
    }
    if (recorder && recorder.state === 'recording') recorder.stop();
    recorder = null;
    recKey = null;
  }

  function startRecording(key, status) {
    if (!navigator.mediaDevices || !window.MediaRecorder) {
      status.textContent = 'Этот браузер не пишет звук';
      return;
    }
    stopPlayback();
    stopRecording();
    var gen = recGen;
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      if (gen !== recGen) {
        stream.getTracks().forEach(function (t) { t.stop(); });
        return;
      }
      var type = mimeType();
      var rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      var chunks = [];
      var started = Date.now();
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        if (recTimer) {
          clearInterval(recTimer);
          recTimer = null;
        }
        var blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
        recorder = null;
        recKey = null;
        if (blob.size) {
          hold(key, blob);
          status.textContent = 'Нажмите «Сохранить»';
        } else paintAll();
      };
      recorder = rec;
      recKey = key;
      rec.start();
      status.textContent = '0:00';
      recTimer = setInterval(function () { status.textContent = clock(Date.now() - started); }, 250);
      paintAll();
    }).catch(function () {
      status.textContent = 'Нет доступа к микрофону';
    });
  }

  function button(className, label) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('mousedown', function (e) { e.stopPropagation(); });
    btn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    return btn;
  }

  function bar(key) {
    var root = document.createElement('div');
    root.className = 'voice-bar';
    var recBtn = button('voice-rec', 'Записать');
    var playBtn = button('voice-listen', 'Слушать');
    var saveBtn = button('voice-save', 'Сохранить');
    var delBtn = button('voice-del', 'Удалить');
    var status = document.createElement('span');
    status.className = 'voice-status';
    recBtn.title = 'Запись пока только здесь. В библиотеку она попадёт по кнопке «Сохранить»';
    saveBtn.title = 'Положить файл в библиотеку голоса';
    root.append(recBtn, playBtn, saveBtn, delBtn, status);

    recBtn.addEventListener('click', function () {
      if (recorder && recKey === key && recorder.state === 'recording') stopRecording();
      else startRecording(key, status);
    });
    playBtn.addEventListener('click', function () { togglePlay(key); });
    saveBtn.addEventListener('click', function () { saveToLibrary(key, status); });
    delBtn.addEventListener('click', function () {
      if (confirm('Удалить запись?')) {
        forget(key);
        status.textContent = '';
      }
    });

    track(root, function () {
      var recording = !!(recorder && recKey === key && recorder.state === 'recording');
      var mine = playingKey === key && !audio.paused;
      recBtn.textContent = recording ? 'Стоп' : (has(key) ? 'Заново' : 'Записать');
      recBtn.classList.toggle('is-on', recording);
      playBtn.hidden = !has(key) || recording;
      playBtn.textContent = mine ? 'Пауза' : 'Слушать';
      saveBtn.hidden = !pending.has(key) || recording;
      delBtn.hidden = !has(key) || recording;
    });
    return root;
  }

  function play(key) {
    var btn = button('voice-mini', '▶');
    btn.title = 'Слушать запись';
    btn.setAttribute('aria-label', 'Слушать запись');
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      togglePlay(key);
    });
    track(btn, function () {
      var mine = playingKey === key && !audio.paused;
      btn.hidden = !has(key);
      btn.textContent = mine ? '❚❚' : '▶';
      btn.title = mine ? 'Пауза' : 'Слушать запись';
    });
    return btn;
  }

  function stop() {
    stopPlayback();
    stopRecording();
    paintAll();
  }

  inject();

  function inject() {
    var css = document.createElement('style');
    css.textContent = [
      '.voice-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:.7rem 0 1rem}',
      '.voice-bar button,.voice-mini{font:600 .85rem/1 system-ui,sans-serif;padding:.45rem .85rem;border-radius:999px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}',
      '.voice-bar .is-on{background:#8c2f2f;color:#fff;border-color:#8c2f2f}',
      '.voice-save{border-color:#8c2f2f;color:#8c2f2f}',
      '.voice-status{font:500 .85rem/1 system-ui,sans-serif;opacity:.7}',
      '.voice-mini{width:1.85rem;height:1.85rem;padding:0;display:inline-grid;place-items:center;flex:none}',
      '.voice-mini[hidden]{display:none}',
      '.voice-dur{font:500 .9em/1.2 system-ui,sans-serif;opacity:.7;white-space:nowrap;margin-left:.35rem}',
      '.voice-dur[hidden]{display:none}',
      '.book-title-line{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 .15rem;min-width:0}',
      '.book-title-line>a{min-width:0}',
      '.local-mark{font:600 .75rem/1.2 system-ui,sans-serif;margin-left:.45rem;padding:.1rem .45rem;border:1px solid currentColor;border-radius:999px;opacity:.75;white-space:nowrap}',
      '.sidebar .toc li{display:flex;align-items:center;gap:4px}',
      '.sidebar .toc li>a{flex:1;min-width:0}',
      '.voice-line{display:flex;align-items:center;gap:.5rem}',
      '.voice-line a{min-width:0}',
      'ol.toc li{grid-template-columns:2.2rem minmax(0,1fr) auto minmax(0,1fr)}',
      'ol.toc .voice-slot{display:flex;align-items:center}',
      '@media (max-width:680px){ol.toc li{grid-template-columns:2rem minmax(0,1fr) auto}ol.toc .en{grid-column:2}ol.toc .voice-slot{grid-column:3;grid-row:1}}'
    ].join('');
    document.head.appendChild(css);
  }

  var selections = {};

  function syncSelection(name, hooks) {
    var dirtyKey = 'selection-pending:' + name;
    var fromKey = 'selection-from-server:' + name;
    var saved = null;
    var button = null;
    var statusFn = null;
    var gen = 0;
    var paintGen = 0;

    function keyOf(item) { return hooks.key ? String(hooks.key(item)) : String(item); }
    function isDirty() {
      try { return localStorage.getItem(dirtyKey) === '1'; } catch (e) { return false; }
    }
    function serverKeys() {
      try {
        var v = JSON.parse(localStorage.getItem(fromKey) || 'null');
        return Array.isArray(v) ? v : null;
      } catch (e) { return null; }
    }
    function remember(keys) {
      try { localStorage.setItem(fromKey, JSON.stringify(keys)); } catch (e) {}
    }
    function paintButton() {
      if (!button) return;
      var local = hooks.loadLocal() || [];
      var keys = serverKeys();
      var have = {};
      if (keys) keys.forEach(function (k) { have[k] = true; });
      var extra = keys ? local.some(function (item) { return !have[keyOf(item)]; }) : false;
      // saved===null (before pull) must not flash the button; only show once we know
      // there is no server copy, or local changes / pictures still need upload.
      var offer = isDirty() || extra || (saved === false && local.length > 0);
      button.hidden = !offer;
      if (offer || !(window.PoemArt && PoemArt.hasPending)) return;
      var my = ++paintGen;
      PoemArt.hasPending(name, local, keyOf).then(function (pending) {
        if (my !== paintGen || !button || !pending) return;
        try { localStorage.setItem(dirtyKey, '1'); } catch (e) {}
        button.hidden = false;
      });
    }
    function setDirty(on) {
      try {
        if (on) localStorage.setItem(dirtyKey, '1');
        else localStorage.removeItem(dirtyKey);
      } catch (e) {}
      paintButton();
    }
    function say(text) { if (statusFn) statusFn(text || ''); }

    function pull() {
      var host = location.hostname;
      if (host !== '127.0.0.1' && host !== 'localhost' && !voiceBase()) return Promise.resolve();
      return fetch(voiceUrl('/voices/selection/' + name), { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error();
        return res.json();
      }).then(function (data) {
        saved = !!(data && data.saved);
        paintButton();
      }).catch(function () { paintButton(); });
    }

    function take() {
      var host = location.hostname;
      if (host !== '127.0.0.1' && host !== 'localhost' && !voiceBase()) {
        say('Сервер записей ещё не подключён');
        return Promise.resolve(false);
      }
      return fetch(voiceUrl('/voices/selection/' + name), { cache: 'no-store' }).then(function (res) {
        if (!res.ok) throw new Error();
        return res.json();
      }).then(function (data) {
        var serverItems = data && data.saved && Array.isArray(data.items) ? data.items : [];
        var have = {};
        var keys = serverItems.map(function (item) { var k = keyOf(item); have[k] = true; return k; });
        var local = hooks.loadLocal() || [];
        var extras = local.filter(function (item) { return !have[keyOf(item)]; });
        saved = !!(data && data.saved);
        remember(keys);
        hooks.saveLocal(serverItems.concat(extras));
        var art = (window.PoemArt && PoemArt.pullAll) ? PoemArt.pullAll(name, serverItems, keyOf) : Promise.resolve();
        return art.then(function () {
          hooks.onChange(hooks.loadLocal() || []);
          if (!saved) say(extras.length ? 'На сервере подборки ещё нет. Эти пункты только в браузере.' : 'На сервере подборки ещё нет');
          else if (extras.length) say('С сервера взято. ' + extras.length + ' ещё только в браузере.');
          else say('Подборка взята с сервера');
          paintButton();
          return true;
        });
      }).catch(function () {
        say('Не удалось взять подборку с сервера');
        return false;
      });
    }

    function push(list, prompt) {
      var pin = '';
      if (voiceBase()) {
        if (prompt) {
          pin = askPin('Код из 4 цифр, чтобы сохранить подборку на сервер');
          if (pin === null) return Promise.resolve(false);
          if (pin === false) { say('Нужны 4 цифры'); setDirty(true); return Promise.resolve(false); }
        } else if (!/^\d{4}$/.test(authorPin)) {
          setDirty(true);
          return Promise.resolve(false);
        } else pin = authorPin;
      }
      var my = ++gen;
      var headers = { 'Content-Type': 'application/json' };
      if (pin) headers['X-Voice-Pin'] = pin;
      return fetch(voiceUrl('/voices/selection/' + name), {
        method: 'POST',
        headers: headers,
        body: JSON.stringify(list),
      }).then(function (res) {
        if (!res.ok) return readFailure(res);
        return res.json();
      }).then(function () {
        var art = (window.PoemArt && PoemArt.pushAll) ? PoemArt.pushAll(name, list, keyOf) : Promise.resolve('');
        return art.then(function (artNote) {
          saved = true;
          remember(list.map(keyOf));
          var check = (window.PoemArt && PoemArt.hasPending)
            ? PoemArt.hasPending(name, list, keyOf)
            : Promise.resolve(false);
          return check.then(function (pending) {
            // Keep «НА СЕРВЕР» when pictures stayed local after a partial/failed art POST.
            if (my === gen) setDirty(!!pending);
            say('Подборка сохранена на сервере' + (artNote ? '. ' + artNote : ''));
            if (hooks.onChange) hooks.onChange(hooks.loadLocal() || list);
            return true;
          });
        });
      }).catch(function (err) {
        if (err && err.status === 401) authorPin = '';
        if (my === gen) setDirty(true);
        say((err && err.status && err.message) ? err.message : 'Не удалось сохранить подборку');
        return false;
      });
    }

    var api = {
      pull: pull,
      take: take,
      isLocal: function (item) {
        var keys = serverKeys();
        if (!keys) return false;
        var have = {};
        keys.forEach(function (k) { have[k] = true; });
        return !have[keyOf(item)];
      },
      note: function () { setDirty(true); return Promise.resolve(false); },
      upload: function () { return push(hooks.loadLocal() || [], true); },
      bind: function (node) { button = node; paintButton(); },
      setStatus: function (fn) { statusFn = fn; },
    };
    selections[name] = api;
    return api;
  }

  function selectionFor(name) {
    return selections[name] || null;
  }

  function pinHeader() {
    return /^\d{4}$/.test(authorPin) ? authorPin : '';
  }

  window.PoemVoice = {
    bar: bar,
    play: play,
    stop: stop,
    has: has,
    durationMark: durationMark,
    syncSelection: syncSelection,
    selectionFor: selectionFor,
    pinHeader: pinHeader,
  };
})();
