/* Pictures for a poem: one image, or several as a slideshow. Kept in this browser, sent with the selection. */
(function () {
  var MAX = 12;
  var EDGE = 1600;
  var PUBLIC_VOICE_SERVER = 'https://poem-voices.jfeldman777.workers.dev';
  var dbPromise = null;
  var urls = new Map();
  var watchers = new Map();
  // Serialize IndexedDB writes so «выгрузить подборку» never races with an in-flight
  // addFiles/fit/saveImages — otherwise later poems can still be empty when pushAll runs.
  var pendingWrites = Promise.resolve();

  function voiceBase() {
    var host = location.hostname;
    if (host === '127.0.0.1' || host === 'localhost') return '';
    return PUBLIC_VOICE_SERVER.replace(/\/$/, '');
  }
  function voiceUrl(path) {
    var base = voiceBase();
    return base ? base + path : path;
  }
  function remote() {
    var host = location.hostname;
    return host !== '127.0.0.1' && host !== 'localhost';
  }
  function trackWrite(p) {
    pendingWrites = Promise.all([pendingWrites, Promise.resolve(p)]).then(function () {}, function () {});
    return p;
  }
  function whenWritesDone() { return pendingWrites; }
  function storeId(site, key) { return site + '\n' + key; }
  function idsOf(images) { return images.map(function (img) { return img.id; }).join(','); }
  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }
  function uid() {
    var bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    var out = '';
    for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
    return out;
  }

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no idb')); return; }
      var req = indexedDB.open('poem-art', 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains('poems')) req.result.createObjectStore('poems', { keyPath: 'id' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { dbPromise = null; reject(req.error); };
    });
    return dbPromise;
  }
  function readRecord(id) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction('poems', 'readonly').objectStore('poems').get(id);
        req.onsuccess = function () { resolve(req.result || null); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }
  function writeRecord(rec) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('poems', 'readwrite');
        tx.objectStore('poems').put(rec);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function watch(id, fn) {
    var set = watchers.get(id);
    if (!set) { set = new Set(); watchers.set(id, set); }
    set.add(fn);
    return function () { set.delete(fn); };
  }
  function notify(id) {
    var set = watchers.get(id);
    if (!set) return;
    Array.from(set).forEach(function (fn) { fn(); });
  }
  function urlFor(img) {
    var hit = urls.get(img.id);
    if (hit) return hit;
    var url = URL.createObjectURL(img.blob);
    urls.set(img.id, url);
    return url;
  }
  function forget(id) {
    var url = urls.get(id);
    if (!url) return;
    URL.revokeObjectURL(url);
    urls.delete(id);
  }

  function decode(file) {
    if (window.createImageBitmap) {
      return createImageBitmap(file).catch(function () { return decodeImg(file); });
    }
    return decodeImg(file);
  }
  function decodeImg(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }
  function fit(file) {
    if (!file || String(file.type || '').indexOf('image/') !== 0) return Promise.reject(new Error('type'));
    if (file.type === 'image/gif' && file.size <= 1500000) return Promise.resolve({ blob: file, type: 'image/gif' });
    return decode(file).then(function (bmp) {
      var w = bmp.width || bmp.naturalWidth;
      var h = bmp.height || bmp.naturalHeight;
      var scale = Math.min(1, EDGE / Math.max(w, h));
      w = Math.max(1, Math.round(w * scale));
      h = Math.max(1, Math.round(h * scale));
      var canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(bmp, 0, 0, w, h);
      if (bmp.close) bmp.close();
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (!blob) reject(new Error('blob'));
          else resolve({ blob: blob, type: 'image/jpeg' });
        }, 'image/jpeg', 0.82);
      });
    });
  }

  function markSelectionDirty(site) {
    var sync = window.PoemVoice && PoemVoice.selectionFor ? PoemVoice.selectionFor(site) : null;
    if (sync && sync.note) sync.note();
  }

  function saveImages(site, key, images, server) {
    var id = storeId(site, key);
    var marker = server == null ? null : server;
    return trackWrite(writeRecord({ id: id, images: images, server: marker }).then(function () {
      notify(id);
      if (images.length && (marker == null || marker !== idsOf(images))) markSelectionDirty(site);
    }));
  }

  function addFiles(site, key, fileList) {
    var incoming = Array.prototype.filter.call(fileList || [], function (file) {
      return file && String(file.type || '').indexOf('image/') === 0;
    });
    if (!incoming.length) {
      if (fileList && fileList.length) alert('Нужны файлы картинок');
      return Promise.resolve();
    }
    var id = storeId(site, key);
    return trackWrite(readRecord(id).then(function (rec) {
      var images = rec && rec.images ? rec.images.slice() : [];
      var server = rec && typeof rec.server === 'string' ? rec.server : null;
      var room = MAX - images.length;
      if (room <= 0) { alert('К одному стихотворению можно приложить не больше ' + MAX + ' картинок'); return; }
      var skipped = 0;
      var queue = incoming.slice(0, room);
      if (incoming.length > room) alert('К одному стихотворению можно приложить не больше ' + MAX + ' картинок');
      function next() {
        if (!queue.length) {
          return writeRecord({ id: id, images: images, server: server == null ? null : server }).then(function () {
            notify(id);
            markSelectionDirty(site);
          });
        }
        return fit(queue.shift()).then(function (packed) {
          images.push({ id: uid(), type: packed.type, blob: packed.blob });
          return next();
        }).catch(function () {
          skipped++;
          return next();
        });
      }
      return next().then(function () {
        if (skipped) alert(skipped === 1 ? 'Одну картинку не удалось открыть' : 'Некоторые картинки не удалось открыть');
      });
    }).catch(function () {
      alert('Не удалось сохранить картинки в этом браузере');
    }));
  }

  function button(cls, text, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    if (label) b.setAttribute('aria-label', label);
    return b;
  }

  var fullLock = null;
  function clearFullEsc(root) {
    if (root && root._fullEsc) {
      document.removeEventListener('keydown', root._fullEsc);
      root._fullEsc = null;
    }
  }
  function setFull(frame, root, on) {
    var want = !!on;
    if (!frame || !root) return;
    if (want && fullLock && fullLock !== frame) setFull(fullLock, fullLock._artRoot, false);
    frame.classList.toggle('is-full', want);
    root._full = want;
    frame._artRoot = root;
    var zoom = frame.querySelector('.art-zoom');
    if (zoom) {
      zoom.textContent = want ? '✕' : '⛶';
      zoom.setAttribute('aria-label', want ? 'Свернуть картинку' : 'На весь экран');
      zoom.title = want ? 'Свернуть' : 'На весь экран';
    }
    clearFullEsc(root);
    if (want) {
      fullLock = frame;
      root._fullEsc = function (e) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setFull(frame, root, false);
        }
      };
      document.addEventListener('keydown', root._fullEsc);
      document.documentElement.classList.add('art-full-open');
      try { frame.focus({ preventScroll: true }); } catch (e) { try { frame.focus(); } catch (e2) {} }
    } else {
      if (fullLock === frame) fullLock = null;
      document.documentElement.classList.remove('art-full-open');
    }
  }

  function paint(root, site, key, rec) {
    if (root._timer) { clearInterval(root._timer); root._timer = null; }
    var images = rec && rec.images ? rec.images : [];
    var server = rec && typeof rec.server === 'string' ? rec.server : null;
    var pending = images.length ? (server == null || server !== idsOf(images)) : (server != null && server !== '');
    var index = images.length ? Math.min(root._i || 0, images.length - 1) : 0;
    var show = function () {};
    var wasFull = !!root._full;
    root._i = index;
    clearFullEsc(root);
    if (fullLock && fullLock._artRoot === root) fullLock = null;
    root.textContent = '';

    if (images.length) {
      var frame = document.createElement('div');
      frame.className = 'art-frame';
      frame.tabIndex = 0;
      frame.setAttribute('role', 'group');
      frame.setAttribute('aria-label', 'Иллюстрации');
      var img = document.createElement('img');
      img.alt = 'Иллюстрация' + (images.length > 1 ? ', ' + (index + 1) + ' из ' + images.length : '');
      img.src = urlFor(images[index]);
      img.style.cursor = 'zoom-in';
      frame.appendChild(img);
      var zoom = button('art-zoom', '⛶', 'На весь экран');
      zoom.title = 'На весь экран';
      zoom.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        root._play = false;
        setFull(frame, root, !frame.classList.contains('is-full'));
        syncPlay();
      });
      frame.appendChild(zoom);
      img.addEventListener('click', function (e) {
        e.preventDefault();
        root._play = false;
        setFull(frame, root, !frame.classList.contains('is-full'));
        syncPlay();
      });
      var count = null;
      var thumbs = [];
      show = function (n) {
        if (!images.length) return;
        index = (n + images.length) % images.length;
        root._i = index;
        img.src = urlFor(images[index]);
        img.alt = images.length > 1 ? 'Иллюстрация, ' + (index + 1) + ' из ' + images.length : 'Иллюстрация';
        if (count) count.textContent = (index + 1) + ' из ' + images.length;
        thumbs.forEach(function (thumb, i) { thumb.classList.toggle('is-on', i === index); });
      }
      if (images.length > 1) {
        var prev = button('art-nav prev', '‹', 'Предыдущая картинка');
        var next = button('art-nav next', '›', 'Следующая картинка');
        prev.addEventListener('click', function (e) { e.stopPropagation(); root._play = false; show(index - 1); syncPlay(); });
        next.addEventListener('click', function (e) { e.stopPropagation(); root._play = false; show(index + 1); syncPlay(); });
        frame.addEventListener('keydown', function (e) {
          if (e.key === 'ArrowLeft') { e.preventDefault(); root._play = false; show(index - 1); syncPlay(); }
          if (e.key === 'ArrowRight') { e.preventDefault(); root._play = false; show(index + 1); syncPlay(); }
        });
        count = document.createElement('span');
        count.className = 'art-count';
        count.textContent = (index + 1) + ' из ' + images.length;
        frame.appendChild(prev);
        frame.appendChild(next);
        frame.appendChild(count);
      }
      root.appendChild(frame);
      if (wasFull) setFull(frame, root, true);
    } else if (wasFull) {
      root._full = false;
      document.documentElement.classList.remove('art-full-open');
      fullLock = null;
    }

    var tools = document.createElement('div');
    tools.className = 'art-tools';
    var add = button('art-add', images.length ? 'Ещё картинка' : 'Картинки', images.length ? 'Добавить ещё картинку' : 'Добавить картинки: одну или несколько. В подборке они сменяют друг друга');
    add.title = add.getAttribute('aria-label');
    var input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;
    input.hidden = true;
    add.addEventListener('click', function () { input.click(); });
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = '';
      addFiles(site, key, files);
    });
    tools.appendChild(add);
    tools.appendChild(input);
    var playBtn = null;
    if (images.length > 1) {
      playBtn = button('art-add', root._play ? 'Стоп' : 'Показ', root._play ? 'Остановить показ' : 'Показать картинки по очереди');
      playBtn.addEventListener('click', function () {
        root._play = !root._play;
        syncPlay();
      });
      tools.appendChild(playBtn);
    }
    root.appendChild(tools);

    if (images.length) {
      var strip = document.createElement('div');
      strip.className = 'art-thumbs';
      images.forEach(function (image, i) {
        var thumb = document.createElement('div');
        thumb.className = 'art-thumb' + (i === index ? ' is-on' : '');
        thumb.draggable = true;
        thumb.title = 'Перетащите, чтобы поменять порядок';
        var pic = document.createElement('img');
        pic.alt = '';
        pic.src = urlFor(image);
        var remove = button('art-x', '×', 'Убрать картинку');
        remove.addEventListener('click', function (e) {
          e.stopPropagation();
          forget(image.id);
          var next = images.filter(function (item) { return item.id !== image.id; });
          if (root._i >= next.length) root._i = Math.max(0, next.length - 1);
          saveImages(site, key, next, server);
        });
        thumb.addEventListener('click', function () { root._i = i; root._play = false; paint(root, site, key, rec); });
        thumb.addEventListener('dragstart', function (e) {
          root._drag = image.id;
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', image.id);
        });
        thumb.addEventListener('dragover', function (e) { e.preventDefault(); });
        thumb.addEventListener('drop', function (e) {
          e.preventDefault();
          e.stopPropagation();
          var from = root._drag;
          if (!from || from === image.id) return;
          var next = images.slice();
          var a = next.findIndex(function (item) { return item.id === from; });
          var b = next.findIndex(function (item) { return item.id === image.id; });
          if (a < 0 || b < 0) return;
          next.splice(b, 0, next.splice(a, 1)[0]);
          root._i = b;
          saveImages(site, key, next, server);
        });
        thumb.appendChild(pic);
        thumb.appendChild(remove);
        strip.appendChild(thumb);
        thumbs.push(thumb);
      });
      root.appendChild(strip);
    }

    if (images.length && pending) {
      var note = document.createElement('div');
      note.className = 'art-note';
      var line = document.createElement('p');
      line.textContent = 'Картинки пока только в этом браузере.';
      note.appendChild(line);
      var upload = button('art-add art-upload', 'Выгрузить подборку на сервер', 'Сохранить подборку и картинки на сервере');
      upload.title = upload.getAttribute('aria-label');
      upload.addEventListener('click', function () {
        var sync = window.PoemVoice && PoemVoice.selectionFor ? PoemVoice.selectionFor(site) : null;
        if (sync && sync.upload) sync.upload();
        else alert('Откройте страницу подборки и нажмите «Выгрузить подборку на сервер».');
      });
      note.appendChild(upload);
      root.appendChild(note);
    }

    function syncPlay() {
      if (root._timer) { clearInterval(root._timer); root._timer = null; }
      if (playBtn) {
        playBtn.textContent = root._play ? 'Стоп' : 'Показ';
        playBtn.setAttribute('aria-label', root._play ? 'Остановить показ' : 'Показать картинки по очереди');
      }
      if (!root._play || images.length < 2) return;
      root._timer = setInterval(function () {
        if (!root.isConnected) { clearInterval(root._timer); root._timer = null; return; }
        show(index + 1);
      }, 4000);
    }
    syncPlay();
  }

  function list(site, key) {
    var id = storeId(site, key);
    return whenWritesDone().then(function () {
      return readRecord(id).then(function (rec) {
        var images = rec && rec.images ? rec.images : [];
        return images.map(function (img) {
          return { id: img.id, url: urlFor(img) };
        });
      }).catch(function () { return []; });
    }).catch(function () { return []; });
  }

  function mount(site, key) {
    var id = storeId(site, key);
    var root = document.createElement('div');
    root.className = 'art-box';
    var seen = false;
    function draw() {
      if (root.isConnected) seen = true;
      else if (seen) {
        if (root._timer) clearInterval(root._timer);
        if (root._full) {
          root._full = false;
          clearFullEsc(root);
          document.documentElement.classList.remove('art-full-open');
          if (fullLock && fullLock._artRoot === root) fullLock = null;
        }
        var set = watchers.get(id);
        if (set) set.delete(draw);
        return;
      }
      readRecord(id).then(function (rec) {
        if (seen && !root.isConnected) return;
        paint(root, site, key, rec);
      }).catch(function () { paint(root, site, key, null); });
    }
    root.addEventListener('dragover', function (e) {
      if (!e.dataTransfer) return;
      e.preventDefault();
    });
    root.addEventListener('drop', function (e) {
      if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
      var image = Array.prototype.some.call(e.dataTransfer.files, function (file) {
        return String(file.type || '').indexOf('image/') === 0;
      });
      if (!image) return;
      e.preventDefault();
      addFiles(site, key, e.dataTransfer.files);
    });
    watch(id, draw);
    draw();
    return root;
  }

  function blobToB64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var text = String(reader.result || '');
        var cut = text.indexOf(',');
        resolve(cut >= 0 ? text.slice(cut + 1) : text);
      };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsDataURL(blob);
    });
  }

  function postArtOnce(site, key, files, pin) {
    var headers = { 'Content-Type': 'application/json', 'X-Voice-Key': String(key) };
    if (pin) headers['X-Voice-Pin'] = pin;
    return fetch(voiceUrl('/voices/art/' + site), {
      method: 'POST',
      headers: headers,
      body: JSON.stringify({ key: key, files: files }),
    }).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        if (!res.ok) return false;
        if (data && data.error) return false;
        return true;
      });
    });
  }

  function postArt(site, key, images) {
    var pin = window.PoemVoice && PoemVoice.pinHeader ? PoemVoice.pinHeader() : '';
    if (remote() && !/^\d{4}$/.test(pin)) return Promise.resolve(false);
    return Promise.all(images.map(function (img) {
      if (!img || !img.blob) return Promise.reject(new Error('blob'));
      return blobToB64(img.blob).then(function (data) {
        return { id: img.id, type: img.type, data: data };
      });
    })).then(function (files) {
      function attempt(left) {
        return postArtOnce(site, key, files, pin).then(function (ok) {
          if (ok) return true;
          if (left <= 0) return false;
          return sleep(400 * (3 - left)).then(function () { return attempt(left - 1); });
        }).catch(function () {
          if (left <= 0) return false;
          return sleep(400 * (3 - left)).then(function () { return attempt(left - 1); });
        });
      }
      return attempt(2);
    }).catch(function () { return false; });
  }

  function isPendingRec(rec) {
    var images = rec && Array.isArray(rec.images) ? rec.images : [];
    var server = rec && typeof rec.server === 'string' ? rec.server : null;
    if (images.length) return server == null || server !== idsOf(images);
    return false;
  }

  // True when any poem in the selection still has local-only pictures to upload.
  function hasPending(site, list, keyOf) {
    var keys = [];
    (list || []).forEach(function (item) {
      var key = keyOf(item);
      if (key) keys.push(String(key));
    });
    return whenWritesDone().then(function () {
      return keys.reduce(function (chain, key) {
        return chain.then(function (found) {
          if (found) return true;
          return readRecord(storeId(site, key)).then(function (rec) {
            return isPendingRec(rec);
          }).catch(function () { return false; });
        });
      }, Promise.resolve(false));
    });
  }

  function pushAll(site, list, keyOf) {
    var keys = [];
    (list || []).forEach(function (item) {
      var key = keyOf(item);
      if (key) keys.push(String(key));
    });
    return whenWritesDone().then(function () {
      return keys.reduce(function (chain, key) {
        return chain.then(function (stat) {
          return readRecord(storeId(site, key)).then(function (rec) {
            var images = rec && Array.isArray(rec.images) ? rec.images : [];
            var server = rec && typeof rec.server === 'string' ? rec.server : null;
            if (!images.length && (server == null || server === '')) return stat;
            stat.need++;
            return postArt(site, key, images).then(function (ok) {
              if (!ok) { stat.fail++; return stat; }
              return saveImages(site, key, images, idsOf(images)).then(function () {
                stat.ok++;
                return stat;
              });
            });
          }).catch(function () { stat.need++; stat.fail++; return stat; });
        });
      }, Promise.resolve({ need: 0, ok: 0, fail: 0 }));
    }).then(function (stat) {
      if (!stat.need) return '';
      if (!stat.fail) return 'Картинки тоже на сервере';
      if (!stat.ok) return 'Картинки остались в этом браузере';
      return 'Часть картинок осталась в этом браузере';
    }).catch(function () { return 'Картинки остались в этом браузере'; });
  }

  function pullOne(site, key) {
    return fetch(voiceUrl('/voices/art/' + site + '?key=' + encodeURIComponent(key)), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error();
      return res.json();
    }).then(function (data) {
      if (!data || !data.saved || !Array.isArray(data.files)) return;
      return Promise.all(data.files.map(function (file) {
        if (!file || !file.id) return null;
        return fetch(voiceUrl('/voices/art-file/' + site + '?key=' + encodeURIComponent(key) + '&id=' + encodeURIComponent(file.id)), { cache: 'no-store' }).then(function (res) {
          if (!res.ok) throw new Error();
          return res.blob();
        }).then(function (blob) {
          return { id: file.id, type: file.type || blob.type || 'image/jpeg', blob: blob };
        });
      })).then(function (images) {
        images = images.filter(Boolean);
        return saveImages(site, key, images, idsOf(images));
      });
    }).catch(function () {});
  }

  function pullAll(site, list, keyOf) {
    var keys = [];
    (list || []).forEach(function (item) {
      var key = keyOf(item);
      if (key) keys.push(String(key));
    });
    return whenWritesDone().then(function () {
      return keys.reduce(function (chain, key) {
        return chain.then(function () { return pullOne(site, key); });
      }, Promise.resolve());
    });
  }

  function inject() {
    var css = document.createElement('style');
    css.textContent = [
      '.art-box{margin:.35rem 0 1.15rem}',
      '.art-frame{position:relative;width:75%;max-width:31.5rem;background:#141210;border-radius:12px;overflow:hidden}',
      '.art-frame img{display:block;width:100%;max-height:51vh;object-fit:contain;background:#141210;-webkit-tap-highlight-color:transparent}',
      '@media (max-width:700px){.art-frame{width:90vw;max-width:90vw;margin-left:calc(50% - 45vw)}.art-frame img{max-height:90vh}}',
      '.art-zoom{position:absolute;top:.45rem;right:.45rem;z-index:3;width:2.25rem;height:2.25rem;padding:0;border:0;border-radius:999px;background:rgba(0,0,0,.55);color:#fff;font:600 1.05rem/2.25rem system-ui,sans-serif;cursor:pointer;text-align:center;backdrop-filter:blur(4px);-webkit-tap-highlight-color:transparent}',
      '.art-zoom:hover,.art-zoom:focus-visible{background:rgba(0,0,0,.75);outline:2px solid #fff;outline-offset:2px}',
      '.art-frame.is-full{position:fixed;inset:0;z-index:10000;width:100%!important;max-width:none!important;height:100%;margin:0!important;border-radius:0;background:#0a0908}',
      '.art-frame.is-full img{width:100%;height:100%;max-height:none;object-fit:contain;cursor:zoom-out}',
      '.art-frame.is-full .art-zoom{top:max(.6rem,env(safe-area-inset-top));right:max(.6rem,env(safe-area-inset-right));width:2.75rem;height:2.75rem;font-size:1.2rem;line-height:2.75rem}',
      '.art-frame.is-full .art-nav{width:28%;max-width:7rem}',
      '.art-frame.is-full .art-count{bottom:max(.75rem,env(safe-area-inset-bottom))}',
      'html.art-full-open,html.art-full-open body{overflow:hidden!important;touch-action:none}',
      '.art-nav{position:absolute;top:0;bottom:0;width:22%;border:0;background:linear-gradient(90deg,rgba(0,0,0,.35),transparent);color:#fff;font:400 2rem/1 Georgia,serif;cursor:pointer;text-shadow:0 1px 4px #000;-webkit-tap-highlight-color:transparent}',
      '.art-nav.next{right:0;left:auto;background:linear-gradient(270deg,rgba(0,0,0,.35),transparent)}',
      '.art-nav.prev{left:0;text-align:left;padding-left:.35rem}',
      '.art-nav.next{text-align:right;padding-right:.35rem}',
      '.art-count{position:absolute;left:50%;bottom:.55rem;transform:translateX(-50%);background:rgba(0,0,0,.55);color:#fff;border-radius:999px;padding:.18rem .6rem;font:600 .75rem/1.3 system-ui,sans-serif}',
      '.art-tools{display:flex;flex-wrap:wrap;gap:.45rem;margin-top:.55rem}',
      '.art-add{font:600 .85rem/1 system-ui,sans-serif;padding:.45rem .85rem;border-radius:999px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}',
      '.art-thumbs{display:flex;flex-wrap:wrap;gap:.4rem;margin-top:.55rem}',
      '.art-thumb{position:relative;width:4.5rem;height:4.5rem;border-radius:8px;overflow:hidden;border:2px solid transparent;cursor:grab;background:#141210}',
      '.art-thumb.is-on{border-color:#a68456}',
      '.art-thumb img{width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}',
      '.art-x{position:absolute;top:2px;right:2px;width:1.25rem;height:1.25rem;padding:0;border:0;border-radius:999px;background:rgba(0,0,0,.7);color:#fff;cursor:pointer;line-height:1.25rem;font-size:.9rem}',
      '.art-note{margin:.4rem 0 0;font:.8rem/1.35 system-ui,sans-serif;opacity:.9}',
      '.art-note p{margin:0 0 .45rem;opacity:.72}',
      '.art-note .art-upload{display:inline-block}',
      '.sel-poem.folded .art-box,.book-poem.folded .art-box{display:none}'
    ].join('');
    document.head.appendChild(css);
  }

  inject();
  window.PoemArt = { mount: mount, list: list, pushAll: pushAll, pullAll: pullAll, hasPending: hasPending };
})();
