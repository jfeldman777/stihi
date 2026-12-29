(function () {
  'use strict';

  const data = window.STIHI;
  const poems = data.poems;
  const sections = data.sections.map((name, index) => ({ name, index, poems: [] }));
  poems.forEach((p, i) => {
    p.index = i;
    p.title = p.title || '* * *';
    p.lines = [p.title, ...p.text.split('\n')];
    p.normLines = p.lines.map(normalize);
    p.spans = [];
    p.normAll = '';
    p.normLines.forEach((line, li) => {
      if (!line) return;
      if (p.normAll) p.normAll += ' ';
      p.spans.push({ li, start: p.normAll.length, end: p.normAll.length + line.length });
      p.normAll += line;
    });
    sections[p.s].poems.push(p);
  });
  const byId = new Map(poems.map(p => [p.id, p]));

  const root = document.documentElement;
  const main = document.getElementById('main');
  const sidebar = document.getElementById('sidebar');
  const search = document.getElementById('search');
  const bookCount = document.getElementById('bookCount');

  const ABOUT_URL = 'https://aromatic-keyboard-369.notion.site/22522db3cb0880f1a1fffd512d49ceba';
  const BOOK_KEY = 'stihi.book';
  const SETTINGS_KEY = 'stihi.bookSettings';
  let book = loadBook();
  const foldedPoems = new Set();

  function normalize(s) {
    return s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value == null) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (typeof value === 'function') node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children) if (child != null) node.append(child);
    return node;
  }

  function plural(n, forms) {
    const m10 = n % 10, m100 = n % 100;
    const form = m10 === 1 && m100 !== 11 ? 0 : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 1 : 2;
    return n + ' ' + forms[form];
  }
  const poemsWord = n => plural(n, ['стихотворение', 'стихотворения', 'стихотворений']);

  // ---- Book selection ----

  function loadBook() {
    try {
      return (JSON.parse(localStorage.getItem(BOOK_KEY)) || []).filter(id => byId.has(id));
    } catch (e) {
      return [];
    }
  }

  let selectionSync = null;

  function saveBook() {
    localStorage.setItem(BOOK_KEY, JSON.stringify(book));
    updateBookMarks();
    if (selectionSync) selectionSync.note(book.slice());
  }

  const inBook = id => book.includes(id);

  function setInBook(ids, include) {
    const set = new Set(ids);
    book = book.filter(id => !set.has(id));
    if (include) book.push(...ids);
    saveBook();
  }

  function updateBookMarks() {
    const count = book.length ? String(book.length) : '';
    bookCount.textContent = count;
    const sideCount = document.getElementById('sideBookCount');
    if (sideCount) sideCount.textContent = count;
    for (const link of sidebar.querySelectorAll('a[data-id]')) {
      link.classList.toggle('in-book', inBook(link.dataset.id));
    }
  }

  if (window.PoemVoice && PoemVoice.syncSelection) {
    selectionSync = PoemVoice.syncSelection('stihi', {
      loadLocal: () => book.slice(),
      key: id => id,
      saveLocal: (ids) => {
        book = (Array.isArray(ids) ? ids : []).map(String).filter(id => byId.has(id));
        localStorage.setItem(BOOK_KEY, JSON.stringify(book));
      },
      onChange: () => {
        updateBookMarks();
        const hash = decodeURIComponent(location.hash.slice(1));
        if (hash === '/book' || isSlideshowHash(hash)) refresh();
      },
    });
    selectionSync.pull();
  }

  function loadSettings() {
    const defaults = {
      title: 'Стихотворения',
      author: data.author,
      about: data.author + '\n\nСтраница автора на Стихи.ру:\n' + data.authorUrl.replace(/^https?:\/\//, ''),
      photo: !!data.photo,
      newPagePerPoem: true,
      toc: true,
    };
    try {
      return Object.assign(defaults, JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {});
    } catch (e) {
      return defaults;
    }
  }

  function saveSettings(settings) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  function bookToggle(p, compact) {
    const on = inBook(p.id);
    return el('button', {
      class: 'book-toggle' + (on ? ' on' : '') + (compact ? ' compact' : ''),
      title: on ? 'Убрать из подборки' : 'Добавить в подборку',
      onclick: e => {
        e.preventDefault();
        setInBook([p.id], !inBook(p.id));
        refresh();
      },
    }, compact ? (on ? '✓' : '+') : (on ? '✓ В подборке' : '+ В подборку'));
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    return new Promise((resolve, reject) => {
      const ta = el('textarea', { readonly: true });
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy') ? resolve() : reject(); } catch (e) { reject(e); }
      ta.remove();
    });
  }

  function copyButton(p) {
    const label = 'Скопировать стихотворение';
    const btn = el('button', { class: 'book-toggle', title: 'Название, текст, автор и ссылка' }, label);
    btn.addEventListener('click', () => {
      const text = [p.title, p.text, '© ' + data.author, location.href].join('\n\n');
      copyText(text).then(
        () => { btn.textContent = '✓ Скопировано'; },
        () => { btn.textContent = 'Не удалось скопировать'; })
        .then(() => setTimeout(() => { btn.textContent = label; }, 1600));
    });
    return btn;
  }

  // ---- Views ----

  const aboutLink = cls => el('a', { class: cls, href: ABOUT_URL, target: '_blank', rel: 'noopener', text: 'Об авторе' });

  function buildSidebar() {
    sidebar.append(el('a', { class: 'sidebar-book', href: '#/book' },
      'Подборка',
      el('span', { class: 'count', id: 'sideBookCount' })));
    for (const sec of sections) {
      const list = el('ul', { class: 'toc' }, ...sec.poems.map(p =>
        el('li', {},
          el('a', { href: '#/p/' + p.id, 'data-id': p.id, text: p.title }),
          PoemVoice.play(voiceKey(p.id)))));
      sidebar.append(el('details', { 'data-section': sec.index },
        el('summary', {}, el('span', { text: sec.name }), el('span', { class: 'count', text: sec.poems.length })),
        list));
    }
    sidebar.append(aboutLink('sidebar-about'));
  }

  function openSection(index) {
    const details = sidebar.querySelector(`details[data-section="${index}"]`);
    if (details) details.open = true;
  }

  function markActive(id) {
    const prev = sidebar.querySelector('a.active');
    if (prev) prev.classList.remove('active');
    const bookLink = sidebar.querySelector('.sidebar-book');
    if (bookLink) bookLink.classList.toggle('active', id === 'book');
    const link = id && id !== 'book' && sidebar.querySelector(`a[data-id="${id}"]`);
    if (link) {
      link.classList.add('active');
      link.scrollIntoView({ block: 'nearest' });
    }
  }

  function poemList(list, extra) {
    return el('ul', { class: 'poem-list' }, ...list.map(p => el('li', {},
      el('div', { class: 'poem-row' },
        el('a', { href: '#/p/' + p.id },
          el('span', { class: 'num', text: p.id }),
          el('span', { class: 'title', text: p.title })),
        PoemVoice.play(voiceKey(p.id)),
        bookToggle(p, true)),
      extra ? extra(p) : null)));
  }

  // Crude Russian stemming: cut the ending so that "зимой" also finds "зима", "дороги" — "дорога".
  const stem = w => w.length >= 5 ? w.slice(0, -2) : w.length === 4 ? w.slice(0, -1) : w;

  // Levels: 4 — phrase inside one line, 3 — phrase across lines, 2 — all words in one line, 1 — all words in the poem.
  function findPoems(raw) {
    const query = normalize(raw);
    if (query.length < 2) return { words: [], results: [] };
    const words = query.split(' ').map(stem);
    const results = [];
    for (const p of poems) {
      let match = null;
      const phraseLine = p.normLines.findIndex(line => line.includes(query));
      const at = phraseLine < 0 ? p.normAll.indexOf(query) : -1;
      if (phraseLine >= 0) {
        match = { level: 4, lines: [phraseLine] };
      } else if (at >= 0) {
        const end = at + query.length;
        match = { level: 3, lines: p.spans.filter(s => s.end > at && s.start < end).map(s => s.li) };
      } else {
        const wordsLine = p.normLines.findIndex(line => words.every(w => line.includes(w)));
        if (wordsLine >= 0) {
          match = { level: 2, lines: [wordsLine] };
        } else if (words.every(w => p.normAll.includes(w))) {
          let best = 0, bestCount = -1;
          p.normLines.forEach((line, li) => {
            const count = words.filter(w => line.includes(w)).length;
            if (count > bestCount) {
              best = li;
              bestCount = count;
            }
          });
          match = { level: 1, lines: [best] };
        }
      }
      if (match) results.push(Object.assign({ poem: p }, match));
    }
    results.sort((a, b) => b.level - a.level || a.poem.index - b.poem.index);
    return { words, results };
  }

  function highlight(text, words) {
    const long = words.filter(w => w.length > 1);
    const pattern = (long.length ? long : words)
      .slice().sort((a, b) => b.length - a.length)
      .map(w => '[\\p{L}\\p{N}]*' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/е/g, '[её]') + '[\\p{L}\\p{N}]*')
      .join('|');
    const parts = [];
    let last = 0;
    for (const m of text.matchAll(new RegExp(pattern, 'giu'))) {
      parts.push(text.slice(last, m.index), el('mark', { text: m[0] }));
      last = m.index + m[0].length;
    }
    parts.push(text.slice(last));
    return parts;
  }

  function voiceKey(id) { return 's:' + id; }

  const channel = main.querySelector('.tg-channel');

  function setView(title, ...nodes) {
    if (window.PoemVoice) PoemVoice.stop();
    document.title = title;
    main.replaceChildren(...nodes.filter(Boolean));
    if (channel && !main.querySelector('.slideshow')) main.append(channel);
    window.scrollTo(0, 0);
  }

  function showHome() {
    markActive(null);
    const last = byId.get(localStorage.getItem('stihi.last'));
    setView(data.author + ' — стихи',
      el('h1', { class: 'home-title', text: data.author }),
      el('p', { class: 'muted' }, poemsWord(poems.length) + ' в ' + sections.length + ' разделах · ', aboutLink(), ' · ',
        el('a', { class: 'tg-nav', href: 'https://t.me/tuai_school', target: '_blank', rel: 'me noopener', title: 'Инженер-философия | Яков Фельдман', text: 'Telegram-канал' })),
      last ? el('p', { class: 'continue' }, 'Продолжить чтение: ',
        el('a', { href: '#/p/' + last.id, text: last.title })) : null,
      el('div', { class: 'cards' }, ...sections.map(sec =>
        el('a', { class: 'card', href: '#/s/' + sec.index },
          el('span', { class: 'card-title', text: sec.name }),
          el('span', { class: 'muted', text: poemsWord(sec.poems.length) })))));
  }

  function showSection(sec) {
    markActive(null);
    openSection(sec.index);
    const ids = sec.poems.map(p => p.id);
    const all = ids.every(inBook);
    setView(sec.name + ' — ' + data.author,
      el('p', { class: 'crumbs' }, el('a', { href: '#/', text: '← Главная' })),
      el('h1', { text: sec.name }),
      el('div', { class: 'section-head' },
        el('span', { class: 'muted', text: poemsWord(sec.poems.length) }),
        el('button', {
          class: 'book-toggle' + (all ? ' on' : ''),
          onclick: () => {
            setInBook(ids, !all);
            refresh();
          },
        }, all ? '✓ Весь раздел в подборке' : '+ Весь раздел в подборку')),
      poemList(sec.poems));
  }

  function showPoem(p) {
    const sec = sections[p.s];
    const prev = poems[p.index - 1];
    const next = poems[p.index + 1];
    const pagerLink = (target, label, cls) => target
      ? el('a', { href: '#/p/' + target.id, class: cls }, el('small', { text: label }), el('span', { text: target.title }))
      : el('span');

    setView(p.title + ' — ' + data.author,
      el('article', { class: 'poem' },
        el('p', { class: 'crumbs' },
          el('span', {},
            el('a', { href: '#/', text: '← Главная' }),
            el('span', { class: 'muted', text: ' / ' }),
            el('a', { href: '#/s/' + sec.index, text: sec.name })),
          el('span', { class: 'num', text: '№ ' + p.id })),
        el('h1', { text: p.title }),
        PoemVoice.bar(voiceKey(p.id)),
        window.PoemArt ? PoemArt.mount('stihi', p.id) : null,
        el('div', { class: 'poem-text', text: p.text }),
        el('div', { class: 'poem-foot' },
          el('p', { class: 'meta' },
            p.info && p.url ? p.info + ' · ' : p.info || null,
            p.url ? el('a', { href: p.url, target: '_blank', rel: 'noopener', text: 'на Стихи.ру' }) : null),
          el('div', { class: 'poem-actions' }, copyButton(p), bookToggle(p)))),
      el('nav', { class: 'pager' },
        pagerLink(prev, '← Предыдущее', 'prev'),
        pagerLink(next, 'Следующее →', 'next')));

    openSection(p.s);
    markActive(p.id);
    localStorage.setItem('stihi.last', p.id);
  }

  function showSearch(raw) {
    markActive(null);
    const { words, results } = findPoems(raw);
    const snippets = new Map(results.map(r => [r.poem, el('div', { class: 'snippet' },
      ...highlight(r.lines.map(li => r.poem.lines[li].trim()).join(' / '), words))]));
    const extra = p => snippets.get(p);
    const exact = results.filter(r => r.level >= 3).map(r => r.poem);
    const partial = results.filter(r => r.level < 3).map(r => r.poem);
    setView('Поиск: ' + raw,
      el('h1', { text: 'Поиск: «' + raw.trim() + '»' }),
      el('p', { class: 'muted', text: results.length
        ? 'Найдено ' + poemsWord(results.length)
        : 'Ничего не найдено. Попробуйте оставить только несколько самых запоминающихся слов.' }),
      exact.length && partial.length ? el('h2', { class: 'result-group', text: 'Точное совпадение' }) : null,
      exact.length ? poemList(exact, extra) : null,
      partial.length ? el('h2', { class: 'result-group', text: 'Все слова есть, но не подряд' }) : null,
      partial.length ? poemList(partial, extra) : null);
  }

  // ---- Book view ----

  const dateKey = p => {
    const m = p.info.match(/(\d\d)\.(\d\d)\.(\d{4})/);
    return m ? m[3] + m[2] + m[1] : '';
  };

  const SORTS = [
    ['Как на сайте', list => list.sort((a, b) => a.index - b.index)],
    ['По названию', list => list.sort((a, b) => a.title.localeCompare(b.title, 'ru'))],
    ['По дате', list => list.sort((a, b) => dateKey(a).localeCompare(dateKey(b)) || a.index - b.index)],
    ['Обратный порядок', list => list.reverse()],
  ];

  function moveInBook(from, to) {
    if (to < 0 || to >= book.length || from === to) return;
    book.splice(to, 0, book.splice(from, 1)[0]);
    saveBook();
    refresh();
  }

  function svgIcon(d) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    return svg;
  }

  function bookOps(i, id) {
    return el('div', { class: 'book-ops' },
      el('button', {
        class: 'icon-btn',
        type: 'button',
        title: 'Исключить',
        'aria-label': 'Исключить',
        onclick: () => {
          setInBook([id], false);
          refresh();
        },
      }, svgIcon('M6 6l12 12M18 6L6 18')),
      el('button', {
        class: 'icon-btn',
        type: 'button',
        title: 'Вверх',
        'aria-label': 'Вверх',
        disabled: i === 0,
        onclick: () => moveInBook(i, i - 1),
      }, svgIcon('M12 19V5M6 12l6-6 6 6')),
      el('button', {
        class: 'icon-btn',
        type: 'button',
        title: 'Вниз',
        'aria-label': 'Вниз',
        disabled: i === book.length - 1,
        onclick: () => moveInBook(i, i + 1),
      }, svgIcon('M12 5v14M6 12l6 6 6-6')));
  }

  function docxOptions(settings) {
    return {
      title: settings.title.trim() || 'Стихотворения',
      author: settings.author.trim(),
      about: settings.about,
      photo: settings.photo ? data.photo : null,
      newPagePerPoem: settings.newPagePerPoem,
      toc: settings.toc,
    };
  }

  function makeFile(settings, kind) {
    const opts = docxOptions(settings);
    const list = book.map(id => byId.get(id));
    const blob = kind === 'feed' ? window.Docx.buildFeed(list, opts) : window.Docx.buildBooklet(list, opts);
    const suffix = kind === 'feed' ? ' (лента)' : ' (книжка)';
    const name = (opts.author + ' — ' + opts.title + suffix).replace(/[\\/:*?"<>|]/g, '_') + '.docx';
    return new File([blob], name, { type: blob.type });
  }

  function downloadFile(file) {
    const link = el('a', { href: URL.createObjectURL(file), download: file.name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  }

  const canShareFiles = () => {
    try {
      return !!(navigator.canShare && navigator.canShare({
        files: [new File([''], 'test.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })],
      }));
    } catch (e) {
      return false;
    }
  };

  async function shareFile(file, settings) {
    try {
      await navigator.share({ files: [file], title: file.name, text: settings.author + ' — ' + settings.title });
    } catch (e) {
      if (e.name !== 'AbortError') downloadFile(file);
    }
  }

  function showBook() {
    markActive('book');
    const settings = loadSettings();
    const list = book.map(id => byId.get(id));
    const bookletStats = el('p', { class: 'muted' });

    function updateStats() {
      if (!list.length) return;
      const lay = window.Docx.layout(list, docxOptions(settings));
      const sheets = lay.total / 4;
      bookletStats.replaceChildren(...[
        plural(lay.total, ['страница', 'страницы', 'страниц']) + ' А5 · ' + plural(sheets, ['лист', 'листа', 'листов']) + ' А4',
        sheets > 12 ? el('span', { class: 'warn', text: ' — для скрепки многовато, обычно сшивают до 10–12 листов' }) : null,
      ].filter(Boolean));
    }

    const field = (label, input) => el('label', { class: 'field' }, el('span', { text: label }), input);
    const textInput = (key, tag) => {
      const input = el(tag || 'input', tag ? { rows: 5, text: settings[key] } : { type: 'text', value: settings[key] });
      input.addEventListener('input', () => {
        settings[key] = input.value;
        saveSettings(settings);
      });
      return input;
    };
    const checkbox = (key, label, disabled) => {
      const input = el('input', { type: 'checkbox', checked: settings[key] && !disabled, disabled: !!disabled });
      input.addEventListener('change', () => {
        settings[key] = input.checked;
        saveSettings(settings);
        updateStats();
      });
      return el('label', { class: 'check' }, input, ' ' + label);
    };

    const localMark = id => (selectionSync && selectionSync.isLocal(id)
      ? el('span', { class: 'local-mark', text: 'только в браузере' })
      : null);
    let dragFrom = null;
    const listEl = el('ol', { class: 'book-list' }, ...list.map((p, i) => el('li', { draggable: 'true', 'data-pos': i },
      el('span', { class: 'handle', title: 'Перетащите, чтобы поменять порядок', text: '⋮⋮' }),
      el('span', { class: 'num', text: i + 1 }),
        el('div', { class: 'book-item' },
          el('span', { class: 'book-title-line' },
            el('a', { href: '#/p/' + p.id, text: p.title }),
            PoemVoice.durationMark(voiceKey(p.id)),
            localMark(p.id))),
        PoemVoice.play(voiceKey(p.id)),
        bookOps(i, p.id))));

    const clearDropMarks = () => listEl.querySelectorAll('.drop-target, .dragging')
      .forEach(li => li.classList.remove('drop-target', 'dragging'));
    listEl.addEventListener('dragstart', e => {
      const li = e.target.closest('li');
      if (!li) return;
      dragFrom = +li.dataset.pos;
      li.classList.add('dragging');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', li.dataset.pos);
    });
    listEl.addEventListener('dragover', e => {
      const li = e.target.closest('li');
      if (dragFrom === null || !li) return;
      e.preventDefault();
      listEl.querySelectorAll('.drop-target').forEach(x => x.classList.remove('drop-target'));
      li.classList.add('drop-target');
    });
    listEl.addEventListener('drop', e => {
      const li = e.target.closest('li');
      if (dragFrom === null || !li) return;
      e.preventDefault();
      const from = dragFrom;
      dragFrom = null;
      moveInBook(from, +li.dataset.pos);
    });
    listEl.addEventListener('dragend', () => {
      dragFrom = null;
      clearDropMarks();
    });

    const empty = !list.length;
    const syncStatus = el('p', { class: 'muted' });
    const takeBtn = el('button', {
      class: 'secondary',
      type: 'button',
      onclick: () => { if (selectionSync) selectionSync.take(); },
    }, 'Взять подборку с сервера');
    const syncBtn = el('button', {
      class: 'secondary',
      type: 'button',
      hidden: true,
      onclick: () => { if (selectionSync) selectionSync.upload(); },
    }, 'Выгрузить подборку на сервер');
    if (selectionSync) {
      selectionSync.setStatus(text => { syncStatus.textContent = text || ''; });
      selectionSync.bind(syncBtn);
    }
    setView('Подборка — ' + data.author,
      el('h1', { text: 'Подборка' }),
      el('p', { class: 'book-stats' }, empty
        ? 'Подборка пока пуста. Откройте стихотворение или раздел и нажмите «+ В подборку».'
        : el('b', { text: poemsWord(list.length) })),
      list.length ? el('div', { class: 'book-actions slideshow-start' },
        el('button', {
          class: 'primary',
          type: 'button',
          onclick: () => {
            slideshowAt = 0;
            location.hash = '#/book/slideshow';
          },
        }, 'Слайд-шоу'),
        el('button', {
          class: 'primary',
          type: 'button',
          onclick: () => {
            slideshowAt = 0;
            location.hash = '#/book/slideshow2';
          },
        }, 'Слайд-шоу 2')) : null,
      el('div', { class: 'book-actions' }, takeBtn, syncBtn),
      syncStatus,
      list.length ? el('section', { class: 'book-read' },
        ...list.map((p, i) => {
          const folded = foldedPoems.has(p.id);
          const article = el('article', { class: 'book-poem' + (folded ? ' folded' : '') });
          const fold = el('button', {
            class: 'fold',
            type: 'button',
            title: folded ? 'Развернуть' : 'Свернуть',
            'aria-expanded': folded ? 'false' : 'true',
            'aria-label': folded ? 'Развернуть' : 'Свернуть',
            onclick: () => {
              const now = article.classList.toggle('folded');
              if (now) foldedPoems.add(p.id); else foldedPoems.delete(p.id);
              const label = now ? 'Развернуть' : 'Свернуть';
              fold.title = label;
              fold.setAttribute('aria-label', label);
              fold.setAttribute('aria-expanded', String(!now));
              fold.textContent = now ? '▸' : '▾';
            },
          }, folded ? '▸' : '▾');
          article.append(...[
            el('div', { class: 'book-poem-head' },
              fold,
              el('h2', {},
                el('span', { class: 'num', text: (i + 1) + '. ' }),
                el('a', { href: '#/p/' + p.id, text: p.title }),
                PoemVoice.durationMark(voiceKey(p.id)),
                localMark(p.id)),
              bookOps(i, p.id)),
            PoemVoice.bar(voiceKey(p.id)),
            window.PoemArt ? PoemArt.mount('stihi', p.id) : null,
            el('div', { class: 'poem-text', text: p.text }),
          ].filter(Boolean));
          return article;
        })) : null,
      list.length ? el('div', { class: 'book-toolbar' },
        el('span', { class: 'muted', text: 'Сортировать:' }),
        ...SORTS.map(([label, sort]) => el('button', {
          class: 'chip',
          onclick: () => {
            book = sort(book.map(id => byId.get(id))).map(p => p.id);
            saveBook();
            refresh();
          },
        }, label))) : null,
      list.length ? listEl : null,
      list.length ? el('div', { class: 'book-actions' },
        el('button', {
          class: 'secondary',
          onclick: () => {
            if (confirm('Убрать все стихотворения из подборки?')) {
              setInBook(book.slice(), false);
              refresh();
            }
          },
        }, 'Очистить подборку')) : null,
      el('section', { class: 'book-settings' },
        el('h2', { text: 'Оформление' }),
        field('Название', textInput('title')),
        field('Автор', textInput('author')),
        field('Об авторе (в конце)', textInput('about', 'textarea')),
        checkbox('photo', 'Фото автора', !data.photo)),
      el('div', { class: 'outputs' },
        el('section', { class: 'output-card' },
          el('h2', { text: '1. Книжка для печати' }),
          el('p', { text: 'Брошюра А5: печатается с двух сторон на листах А4, складывается пополам и скрепляется по сгибу. Обложка, содержание, страница об авторе на задней обложке.' }),
          empty ? null : bookletStats,
          checkbox('newPagePerPoem', 'Каждое стихотворение с новой страницы'),
          checkbox('toc', 'Содержание с номерами страниц'),
          el('div', { class: 'book-actions' },
            el('button', { class: 'primary', disabled: empty, onclick: () => downloadFile(makeFile(settings, 'booklet')) }, 'Скачать книжку (.docx)')),
          el('details', { class: 'help' },
            el('summary', { text: 'Как напечатать' }),
            el('ol', {},
              el('li', { text: 'Откройте файл в Microsoft Word. Страницы уже настроены как брошюра: каждая страница — половина листа А4.' }),
              el('li', { text: 'Файл → Печать → «Двусторонняя печать», переворачивать относительно короткого края. Если принтер не умеет печатать с двух сторон — «Печать вручную на обеих сторонах».' }),
              el('li', { text: 'Сложите стопку листов пополам и скрепите степлером по сгибу.' })))),
        el('section', { class: 'output-card' },
          el('h2', { text: '2. Лента для почты' }),
          el('p', { text: 'Все стихи подряд одним файлом Word (А4), в конце — об авторе. Удобно отправить письмом и читать с экрана.' }),
          el('div', { class: 'book-actions' },
            el('button', { class: 'primary', disabled: empty, onclick: () => downloadFile(makeFile(settings, 'feed')) }, 'Скачать ленту (.docx)'),
            canShareFiles() ? el('button', {
              class: 'secondary',
              disabled: empty,
              onclick: () => shareFile(makeFile(settings, 'feed'), settings),
            }, 'Отправить…') : null),
          el('p', { class: 'muted', text: canShareFiles()
            ? '«Отправить…» откроет меню, где можно выбрать почту или мессенджер — файл приложится сам.'
            : 'Скачайте файл и приложите его к письму.' }))));

    updateStats();
  }

  let slideshowGen = 0;
  let slideshowAt = 0;
  let slideshowSlides = [];
  let slideshowMode = 1;

  function isSlideshowHash(hash) {
    return hash === '/book/slideshow' || hash === '/book/slideshow2';
  }

  function slideshowModeFromHash(hash) {
    return hash === '/book/slideshow2' ? 2 : 1;
  }

  function exitSlideshow() {
    slideshowAt = 0;
    location.hash = '#/book';
  }

  function stepSlideshow(delta) {
    const next = slideshowAt + delta;
    if (next < 0 || next >= slideshowSlides.length) return;
    slideshowAt = next;
    paintSlideshow();
  }

  function loadSlideImages(ids) {
    if (!window.PoemArt || !PoemArt.list) return Promise.resolve(ids.map(() => []));
    return Promise.all(ids.map(id => PoemArt.list('stihi', id)));
  }

  function buildSlides(list, imagesByPoem) {
    const slides = [];
    list.forEach((p, i) => {
      slides.push({ kind: 'poem', poem: p });
      (imagesByPoem[i] || []).forEach(img => {
        slides.push({ kind: 'image', poem: p, url: img.url });
      });
    });
    return slides;
  }

  function buildPictureSlides(list, imagesByPoem) {
    const slides = [];
    list.forEach((p, i) => {
      const caption = (i + 1) + '. ' + p.title;
      const images = imagesByPoem[i] || [];
      if (!images.length) {
        slides.push({ kind: 'title', poem: p, caption });
        return;
      }
      images.forEach(img => {
        slides.push({ kind: 'image', poem: p, url: img.url, caption });
      });
    });
    return slides;
  }

  function slideshowNav(i, total) {
    const back = el('button', {
      class: 'secondary',
      type: 'button',
      disabled: i <= 0,
      onclick: () => stepSlideshow(-1),
    }, 'Назад');
    const next = el('button', {
      class: 'primary',
      type: 'button',
      disabled: !total || i === total - 1,
      onclick: () => stepSlideshow(1),
    }, 'Далее');
    return el('div', { class: 'slideshow-nav' },
      back,
      next,
      el('button', { class: 'secondary slideshow-exit', type: 'button', onclick: exitSlideshow }, 'Выйти'));
  }

  function paintSlideshow() {
    const rootEl = main.querySelector('.slideshow');
    if (!rootEl || !slideshowSlides.length) return;
    const i = Math.max(0, Math.min(slideshowAt, slideshowSlides.length - 1));
    slideshowAt = i;
    const slide = slideshowSlides[i];
    const stage = el('div', {
      class: 'slideshow-stage'
        + (slide.kind === 'image' ? ' is-image' : '')
        + (slide.kind === 'title' ? ' is-title' : '')
        + (slide.caption && slide.kind === 'image' ? ' has-caption' : ''),
    });
    if (slide.kind === 'poem') {
      stage.append(
        el('h1', { text: slide.poem.title }),
        el('div', { class: 'poem-text', text: slide.poem.text }));
    } else if (slide.kind === 'title') {
      stage.append(el('h1', { text: slide.caption }));
    } else {
      stage.append(el('img', { src: slide.url, alt: 'Иллюстрация к стихотворению «' + slide.poem.title + '»' }));
      if (slide.caption) stage.append(el('p', { class: 'slideshow-caption', text: slide.caption }));
    }
    rootEl.replaceChildren(stage, slideshowNav(i, slideshowSlides.length));
    stage.scrollTop = 0;
  }

  function showSlideshow() {
    markActive('book');
    const list = book.map(id => byId.get(id));
    if (!list.length) {
      location.hash = '#/book';
      return;
    }
    const hash = decodeURIComponent(location.hash.slice(1));
    slideshowMode = slideshowModeFromHash(hash);
    const gen = ++slideshowGen;
    document.body.classList.add('slideshow-on');
    setView((slideshowMode === 2 ? 'Слайд-шоу 2' : 'Слайд-шоу') + ' — ' + data.author,
      el('div', { class: 'slideshow' },
        el('div', { class: 'slideshow-stage slideshow-wait', text: 'Загрузка…' })));
    loadSlideImages(list.map(p => p.id)).then(imagesByPoem => {
      if (gen !== slideshowGen) return;
      if (decodeURIComponent(location.hash.slice(1)) !== hash) return;
      slideshowSlides = slideshowMode === 2
        ? buildPictureSlides(list, imagesByPoem)
        : buildSlides(list, imagesByPoem);
      if (slideshowAt >= slideshowSlides.length) slideshowAt = 0;
      paintSlideshow();
    });
  }

  // ---- Routing ----

  function route() {
    const hash = decodeURIComponent(location.hash.slice(1)) || '/';
    if (!isSlideshowHash(hash)) {
      document.body.classList.remove('slideshow-on');
      slideshowGen++;
    }
    let m;
    if ((m = hash.match(/^\/search\/(.*)$/s))) {
      if (search.value !== m[1]) search.value = m[1];
      showSearch(m[1]);
    } else {
      search.value = '';
      if ((m = hash.match(/^\/p\/(\d+)$/)) && byId.has(m[1])) showPoem(byId.get(m[1]));
      else if ((m = hash.match(/^\/s\/(\d+)$/)) && sections[+m[1]]) showSection(sections[+m[1]]);
      else if (isSlideshowHash(hash)) showSlideshow();
      else if (hash === '/book') showBook();
      else showHome();
    }
    document.body.classList.remove('menu-open');
  }

  function refresh() {
    const y = window.scrollY;
    route();
    window.scrollTo(0, y);
  }

  search.addEventListener('input', () => {
    const value = search.value;
    if (!value.trim()) {
      location.hash = '#/';
      return;
    }
    const target = '#/search/' + encodeURIComponent(value);
    if (location.hash.startsWith('#/search/')) {
      history.replaceState(null, '', target);
      route();
    } else {
      location.hash = target;
    }
  });

  document.getElementById('randomBtn').addEventListener('click', () => {
    location.hash = '#/p/' + poems[Math.floor(Math.random() * poems.length)].id;
  });

  function changeSize(delta) {
    const current = parseFloat(getComputedStyle(root).getPropertyValue('--poem-size')) || 1.2;
    const size = Math.min(2.2, Math.max(0.9, Math.round((current + delta) * 10) / 10));
    root.style.setProperty('--poem-size', size + 'rem');
    localStorage.setItem('stihi.size', size);
  }
  document.getElementById('smallerBtn').addEventListener('click', () => changeSize(-0.1));
  document.getElementById('largerBtn').addEventListener('click', () => changeSize(0.1));

  document.getElementById('themeBtn').addEventListener('click', () => {
    const dark = root.getAttribute('data-theme')
      ? root.getAttribute('data-theme') === 'dark'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = dark ? 'light' : 'dark';
    root.setAttribute('data-theme', theme);
    localStorage.setItem('stihi.theme', theme);
  });

  document.getElementById('qrBtn').addEventListener('click', () => {
    const local = !/^https?:$/.test(location.protocol) || /^(localhost|127\.|\[::1\])/.test(location.hostname);
    const site = local ? 'https://jfeldman777.github.io/stihi/' : location.origin + location.pathname;
    const targets = [{ label: 'Сайт', url: site }];
    if (location.hash && location.hash !== '#/') targets.push({ label: 'Эта страница', url: site + location.hash });
    window.QR.show(data.author + ' — стихи', targets);
  });

  document.getElementById('menuBtn').addEventListener('click', () => document.body.classList.toggle('menu-open'));
  document.getElementById('backdrop').addEventListener('click', () => document.body.classList.remove('menu-open'));

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea') || e.altKey || e.ctrlKey || e.metaKey) return;
    if (document.body.classList.contains('slideshow-on')) {
      if (e.key === 'Escape') {
        e.preventDefault();
        exitSlideshow();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepSlideshow(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepSlideshow(1);
      }
      return;
    }
    if (e.key === '/') {
      e.preventDefault();
      search.focus();
      return;
    }
    const m = location.hash.match(/^#\/p\/(\d+)$/);
    const current = m && byId.get(m[1]);
    if (!current) return;
    const target = e.key === 'ArrowLeft' ? poems[current.index - 1]
      : e.key === 'ArrowRight' ? poems[current.index + 1] : null;
    if (target) location.hash = '#/p/' + target.id;
  });

  document.getElementById('brand').textContent = data.author;
  buildSidebar();
  updateBookMarks();
  window.addEventListener('hashchange', route);
  route();
})();
