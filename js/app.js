// 도전과제 생성기의 화면부. 계산은 model.js(AM), 압축은 zip.js(AMZip)가 맡는다.
(function () {
  'use strict';

  const STORE_KEY = 'advmaker.project';
  const state = { project: load(), selected: '' };
  // (되돌리기의 출발점은 아래 "시작"에서 잡는다)
  state.selected = state.project.advancements[0] ? state.project.advancements[0].uid : '';

  const $ = (id) => document.getElementById(id);

  // ── 작은 도구들 ──────────────────────────────────────────

  /** 요소 만들기. props 의 on* 은 이벤트, 나머지는 속성. */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid === null || kid === undefined || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function field(label, control, opts) {
    opts = opts || {};
    return h('label', { class: 'field' + (opts.wide ? ' wide' : '') },
      h('span', null, label), control, opts.hint ? h('p', { class: 'hint' }, opts.hint) : null);
  }

  /** 글 입력칸. 입력할 때마다 obj[key] 에 넣는다. */
  function text(obj, key, opts) {
    opts = opts || {};
    const input = h('input', {
      type: 'text',
      inputmode: opts.number ? 'decimal' : undefined,
      value: obj[key] === undefined ? '' : obj[key],
      placeholder: opts.placeholder,
      spellcheck: 'false',
      autocomplete: 'off',
      autocapitalize: 'off',
      oninput: (e) => { obj[key] = e.target.value; touch(); },
    });
    return opts.list ? withSuggestions(input, opts.list, !!opts.multi, opts.tags) : input;
  }

  // ── 추천 목록 ────────────────────────────────────────────

  /** ids.js 에 없는 짧은 목록들. */
  const SMALL_LISTS = {
    fluids: ['water', 'flowing_water', 'lava', 'flowing_lava'],
    moves: ['walk', 'sprint', 'sneak', 'swim', 'fly', 'glide'],
    dimensions: ['overworld', 'the_nether', 'the_end'],
    gamemodes: ['survival', 'adventure', 'creative', 'spectator'],
  };
  /** 추천 목록을 한 번에 그리는 개수. 끝까지 내리면 이만큼씩 더 그린다. */
  const SUGGEST_PAGE = 100;

  /**
   * 아이템 그림이 있는 곳. Rendermite 가 버전별로 그려 무료로 제공하는 그림을 그대로 불러 쓴다.
   * (그림 자체는 이 저장소에 담지 않는다. 인터넷이 안 되면 그림만 안 보인다)
   */
  const ICON_BASE = 'https://assets.rendermite.dev/icons/';

  const listName = (list) => (typeof list === 'function' ? list() : list);

  /** 목록 종류와 id 로 그림 주소를 만든다. 그림이 없는 종류면 빈 글. */
  function iconUrl(list, value) {
    const name = listName(list);
    if (Array.isArray(name)) return name; // 목록을 직접 넘긴 경우
    if (name !== 'items' && name !== 'blocks' && name !== 'entities') return '';
    value = String(value).replace(/^minecraft:/, '');
    const version = state.project.version === '26.2' ? '26.2' : '1.21.11';
    // 생명체는 따로 그림이 없어서 생성 알 그림으로 대신한다.
    const file = name === 'entities' ? value + '_spawn_egg' : value;
    return ICON_BASE + version + '/items/minecraft/' + file + '.webp';
  }

  function iconImg(list, value) {
    const url = iconUrl(list, value);
    if (!url) return null;
    return h('img', {
      class: 'item-icon',
      src: url,
      alt: '',
      loading: 'lazy',
      referrerpolicy: 'no-referrer',
      // 그림이 없는 것(물, 불, 플레이어 등)은 자리만 비워 둔다.
      onerror: (e) => { e.target.style.visibility = 'hidden'; },
    });
  }

  /** list 는 목록 이름이거나, 그때그때 목록 이름을 돌려주는 함수. */
  function suggestionList(list) {
    const name = listName(list);
    // "둘 다"일 때는 두 버전에 모두 있는 것만 보여 준다. (26.2 는 1.21.11 의 것을 모두 포함한다)
    const version = state.project.version === '26.2' ? '26.2' : '1.21.11';
    const byVersion = (window.AMIds && window.AMIds[version]) || {};
    return byVersion[name] || SMALL_LISTS[name] || [];
  }

  /**
   * 입력칸 아래에 추천 목록을 띄운다.
   * 누르면(포커스) 전체를, 글자를 치면 그 글자가 든 것만 보여 준다.
   * multi 면 쉼표로 나눈 마지막 토막만 보고, 고르면 그 토막만 바꾼다.
   */
  function withSuggestions(input, list, multi, tagRegistry) {
    /** 이 칸이 받는 #태그들. 못 받는 칸이면 빈 목록. */
    const tagList = () => (tagRegistry ? AM.tagNames(state.project, tagRegistry).map((name) => '#' + name) : []);
    const box = h('ul', {
      class: 'suggest',
      hidden: true,
      // 목록의 어디를 눌러도(스크롤 막대 포함) 입력칸의 포커스를 뺏지 않는다. 뺏기면 목록이 닫혀 버린다.
      onmousedown: (e) => e.preventDefault(),
      onclick: (e) => e.preventDefault(), // 이름표(label)가 입력칸을 다시 눌러 목록이 또 열리지 않게 한다
      onscroll: () => { if (box.scrollTop + box.clientHeight >= box.scrollHeight - 60) renderMore(); },
    });
    const preview = h('span', { class: 'icon-preview', hidden: true });
    const wrap = h('div', { class: 'suggest-wrap with-icons' }, preview, input, box);
    let active = -1;
    let found = [];
    let shown = 0;

    /** 입력칸에 적힌 것들의 그림을 칸 왼쪽에 보여 준다. (목록에 있는 이름만, 최대 4개) */
    function showPreview() {
      const known = new Set(suggestionList(list));
      const names = (multi ? input.value.split(',') : [input.value])
        .map((v) => v.trim().toLowerCase().replace(/^minecraft:/, ''))
        .filter((v) => known.has(v))
        .slice(0, 4);
      const imgs = names.map((v) => iconImg(list, v)).filter(Boolean);
      preview.replaceChildren(...imgs);
      preview.hidden = imgs.length === 0;
    }

    /** 아직 그리지 않은 항목을 한 묶음 더 그린다. */
    function renderMore() {
      const next = found.slice(shown, shown + SUGGEST_PAGE);
      shown += next.length;
      box.append(...next.map((v) => h('li', { role: 'option', 'data-v': v, onclick: () => choose(v) },
        // 여러 개를 고르는 칸은 체크 표시로 고른 것을 보여 주고, 눌러도 목록이 닫히지 않는다.
        multi ? h('input', { type: 'checkbox', class: 'pick', tabindex: '-1' }) : null,
        v.startsWith('#') ? h('span', { class: 'tag-mark' }, '묶음') : iconImg(list, v), v)));
      markPicked();
    }

    const lastPart = () => (multi ? input.value.split(',').pop() : input.value);
    const query = () => lastPart().trim().toLowerCase().replace(/^#/, '').replace(/^minecraft:/, '');

    function close() {
      box.hidden = true;
      active = -1;
    }

    const plain = (s) => {
      const v = s.trim().toLowerCase();
      return v.startsWith('#') ? '#' + v.slice(1).replace(/^minecraft:/, '') : v.replace(/^minecraft:/, '');
    };
    /** 입력칸에 적힌 것들. 같은 것이 두 번 적혀 있으면 하나만 남긴다. */
    const parts = () => {
      const seen = new Set();
      return input.value.split(',').map((s) => s.trim()).filter((s) => {
        if (!s || seen.has(plain(s))) return false;
        seen.add(plain(s));
        return true;
      });
    };
    let quiet = false; // 값만 바꾸고 목록은 다시 그리지 않을 때

    /** 목록의 체크 표시를 입력칸의 내용과 맞춘다. */
    function markPicked() {
      if (!multi) return;
      const picked = new Set(parts().map(plain));
      box.querySelectorAll('li[role="option"]').forEach((li) => {
        li.querySelector('input.pick').checked = picked.has(li.getAttribute('data-v'));
      });
    }

    function setQuietly(value) {
      input.value = value;
      quiet = true;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      quiet = false;
    }

    /** addOnly: 탭·엔터로 완성할 때. 이미 고른 것이라도 빼지 않는다. */
    function choose(value, addOnly) {
      if (!multi) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        return close();
      }
      const wasTag = lastPart().trim().startsWith('#');
      const now = parts();
      // 치다 만 글자(목록에 없는 마지막 토막)는 고른 것으로 바꾼다.
      const known = new Set(suggestionList(list).concat(tagList()));
      const typing = !/,\s*$/.test(input.value) && now.length > 0 && !known.has(plain(now[now.length - 1]));
      if (typing) now.pop();
      const at = now.findIndex((p) => plain(p) === value);
      if (at < 0) now.push(value);
      else if (!addOnly) now.splice(at, 1);
      // 끝에 쉼표를 두어 바로 다음 것을 치거나 고를 수 있게 한다. (칸을 벗어나면 정리된다)
      setQuietly(now.length ? now.join(', ') + ', ' : '');
      markPicked();
      if (typing) open(true, wasTag);
    }

    /** tagsOnly: 태그만 보여 준다 (# 으로 찾던 중에 하나를 고른 뒤 이어서 고를 때). */
    function open(showAll, tagsOnly) {
      const q = showAll ? '' : query();
      // # 으로 시작하면 태그만, 아니면 이름들 뒤에 태그를 이어서 보여 준다.
      const tagOnly = tagsOnly || (!showAll && lastPart().trim().startsWith('#'));
      const all = (tagOnly ? [] : suggestionList(list)).concat(tagList());
      const bare = (v) => v.replace(/^#/, '');
      const starts = all.filter((v) => bare(v).startsWith(q));
      const contains = q ? all.filter((v) => !bare(v).startsWith(q) && bare(v).includes(q)) : [];
      found = starts.concat(contains);
      if (found.length === 0) return close();
      shown = 0;
      box.replaceChildren();
      box.hidden = false;
      placeList(wrap, box);
      box.scrollTop = 0;
      active = -1;
      renderMore();
    }

    function move(step) {
      if (step > 0 && active >= shown - 1) renderMore();
      const options = box.querySelectorAll('li[role="option"]');
      if (options.length === 0) return;
      if (active >= 0 && options[active]) options[active].classList.remove('active');
      active = (active + step + options.length) % options.length;
      options[active].classList.add('active');
      options[active].scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('input', showPreview);
    showPreview();
    input.addEventListener('focus', () => open(true));
    input.addEventListener('click', () => { if (box.hidden) open(true); });
    input.addEventListener('input', () => { if (!quiet) open(false); });
    input.addEventListener('blur', () => {
      close();
      // 여러 개 고르기: 끝에 남은 쉼표를 지우고, 직접 적다가 겹친 것도 하나로 줄인다.
      if (multi) {
        const tidy = parts().join(', ');
        if (tidy !== input.value) setQuietly(tidy);
      }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return close();
      if (e.key === 'Tab' && !e.shiftKey && !box.hidden) {
        // 아무것도 치지 않았거나 이미 완성된 글이면 평소처럼 다음 칸으로 넘어간다.
        const typed = query();
        const pick = active >= 0 ? box.querySelectorAll('li[role="option"]')[active].getAttribute('data-v') : found[0];
        if (typed && pick && pick !== typed) {
          e.preventDefault();
          choose(pick, true);
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (box.hidden) open(false);
        return move(e.key === 'ArrowDown' ? 1 : -1);
      }
      if (e.key === 'Enter' && !box.hidden && active >= 0) {
        e.preventDefault();
        choose(box.querySelectorAll('li[role="option"]')[active].getAttribute('data-v'), true);
      }
    });
    return wrap;
  }

  /** 선택 상자. options 는 [값, 이름] 또는 { group, options } 묶음의 목록. */
  function select(obj, key, options, opts) {
    opts = opts || {};
    return dropdown(
      () => (obj[key] === undefined ? '' : obj[key]),
      (value) => { obj[key] = value; },
      options, opts);
  }

  /**
   * 직접 만든 선택 상자.
   * 브라우저 기본 선택 상자는 환경에 따라 긴 목록이 스크롤되지 않아서 쓰지 않는다.
   * 누르면 아래(자리가 없으면 위)에 목록이 뜨고, 목록 안에서 스크롤해 고른다.
   */
  function dropdown(get, set, options, opts) {
    const flat = [];
    for (const o of options) {
      if (Array.isArray(o)) flat.push({ value: o[0], label: o[1] });
      else {
        flat.push({ group: o.group });
        o.options.forEach(([value, label]) => flat.push({ value: value, label: label }));
      }
    }
    const choices = flat.filter((o) => !o.group);
    const currentIndex = () => Math.max(0, choices.findIndex((o) => String(o.value) === String(get())));

    const text = h('span', { class: 'select-text' });
    const button = h('button', { type: 'button', class: 'select', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
      text, h('span', { class: 'select-caret', 'aria-hidden': 'true' }, '▾'));
    const box = h('ul', {
      class: 'suggest',
      role: 'listbox',
      hidden: true,
      onmousedown: (e) => e.preventDefault(), // 버튼의 포커스를 뺏지 않는다 (뺏기면 닫힌다)
      onclick: (e) => e.preventDefault(),     // 이름표(label)가 버튼을 다시 누르지 않게 한다
    });
    const wrap = h('div', { class: 'suggest-wrap' }, button, box);
    let active = -1;

    const showLabel = () => { text.textContent = choices.length ? choices[currentIndex()].label : ''; };
    const optionEls = () => box.querySelectorAll('li[role="option"]');

    function close() {
      box.hidden = true;
      button.setAttribute('aria-expanded', 'false');
    }

    function choose(index) {
      set(choices[index].value);
      showLabel();
      close();
      if (opts.rerender) rerender();
      else touch();
    }

    function mark(index) {
      const els = optionEls();
      if (els[active]) els[active].classList.remove('active');
      active = index;
      if (els[active]) {
        els[active].classList.add('active');
        els[active].scrollIntoView({ block: 'nearest' });
      }
    }

    function open() {
      let n = -1;
      box.replaceChildren(...flat.map((o) => {
        if (o.group) return h('li', { class: 'group' }, o.group);
        n += 1;
        const index = n;
        return h('li', {
          role: 'option',
          class: index === currentIndex() ? 'selected' : '',
          onclick: () => choose(index),
        }, o.label);
      }));
      box.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      placeList(wrap, box);
      active = -1;
      mark(currentIndex());
    }

    button.addEventListener('click', (e) => {
      e.preventDefault();
      if (box.hidden) open();
      else close();
    });
    button.addEventListener('blur', close);
    button.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (box.hidden) return open();
        const count = choices.length;
        return mark((active + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
      }
      if ((e.key === 'Enter' || e.key === ' ') && !box.hidden && active >= 0) {
        e.preventDefault();
        choose(active);
      }
    });

    showLabel();
    return wrap;
  }

  /** 목록을 아래로 펼칠 자리가 모자라고 위가 더 넓으면 위로 펼친다. */
  function placeList(wrap, box) {
    const rect = wrap.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    box.classList.toggle('up', below < 260 && rect.top > below);
  }

  function check(obj, key, label, opts) {
    opts = opts || {};
    return h('label', { class: 'check' },
      h('input', {
        type: 'checkbox',
        checked: !!obj[key],
        onchange: (e) => { obj[key] = e.target.checked; opts.rerender ? rerender() : touch(); },
      }), label);
  }

  // ── 저장 ─────────────────────────────────────────────────

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return normalize(JSON.parse(raw));
    } catch (e) { /* 저장된 것이 깨졌으면 새로 시작 */ }
    return AM.newProject();
  }

  // ── 되돌리기 ──
  // 바뀔 때마다 잠깐 기다렸다가 그때의 작업을 한 단계로 적어 둔다. (이어서 친 글자는 한 단계로 묶인다)
  const history = { past: [], future: [], last: '', timer: 0 };
  const HISTORY_MAX = 100;

  function commitHistory() {
    clearTimeout(history.timer);
    history.timer = 0;
    const now = JSON.stringify(state.project);
    if (now === history.last) return;
    history.past.push(history.last);
    if (history.past.length > HISTORY_MAX) history.past.shift();
    history.future = [];
    history.last = now;
    showHistoryButtons();
  }

  function showHistoryButtons() {
    if (!$('btn-undo')) return;
    $('btn-undo').disabled = history.past.length === 0;
    $('btn-redo').disabled = history.future.length === 0;
  }

  /** back: true 면 되돌리기, false 면 다시 하기. */
  function stepHistory(back) {
    commitHistory();
    const from = back ? history.past : history.future;
    if (from.length === 0) return;
    (back ? history.future : history.past).push(history.last);
    history.last = from.pop();
    state.project = normalize(JSON.parse(history.last));
    if (!state.project.advancements.some((x) => x.uid === state.selected)) {
      state.selected = state.project.advancements[0] ? state.project.advancements[0].uid : '';
    }
    try { localStorage.setItem(STORE_KEY, history.last); } catch (e) { /* 넘어간다 */ }
    renderPack();
    renderList();
    renderEditor();
    showHistoryButtons();
  }

  function save() {
    clearTimeout(history.timer);
    history.timer = setTimeout(commitHistory, 500);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state.project));
    } catch (e) { /* 저장 공간을 못 쓰는 환경이면 그냥 넘어간다 */ }
  }

  /** 불러온 작업에 빠진 항목이 있으면 기본값으로 채운다. */
  function normalize(p) {
    if (!p || !Array.isArray(p.advancements)) throw new Error('도전과제 생성기의 작업 파일이 아닙니다.');
    const base = AM.newProject();
    const project = Object.assign(base, p);
    project.advancements = p.advancements.map((a) => {
      const adv = Object.assign(AM.newAdvancement({ advancements: [] }), a);
      adv.titleStyle = Object.assign(AM.blankStyle(), a.titleStyle);
      adv.descStyle = Object.assign(AM.blankStyle(), a.descStyle);
      for (const key of ['titleExtra', 'descExtra']) {
        adv[key] = (Array.isArray(a[key]) ? a[key] : []).map((p) => ({ kind: p.kind === 'translate' ? 'translate' : 'text', text: String(p.text || ''), style: Object.assign(AM.blankStyle(), p.style) }));
      }
      adv.iconComponents = a.iconComponents && typeof a.iconComponents === 'object' ? a.iconComponents : {};
      adv.requireGroups = Array.isArray(a.requireGroups) ? a.requireGroups.map((g) => g.slice()) : [];
      adv.criteria = (a.criteria || []).map((c) => {
        const fresh = AM.newCriterion(c.kind || 'vanilla', []);
        const out = Object.assign({}, fresh, c);
        out.fields = Object.assign({}, c.fields);
        out.extras = (c.extras || []).map((x) => ({ type: x.type, on: x.on || '', fields: Object.assign({}, x.fields) }));
        out.filters = Object.assign({}, fresh.filters, c.filters);
        out.filters.region = Object.assign({}, fresh.filters.region, (c.filters || {}).region);
        out.counting = Object.assign({}, fresh.counting, c.counting);
        return out;
      });
      return adv;
    });
    return project;
  }

  // ── 다시 그리기 ──────────────────────────────────────────

  /** 값만 바뀌었을 때: 입력 중인 칸은 그대로 두고 주변만 고친다. */
  function touch() {
    save();
    renderList();
    renderPreview();
    renderSummaries();
  }

  /** 구성이 바뀌었을 때: 편집 화면을 통째로 다시 그린다. */
  function rerender() {
    save();
    renderList();
    renderEditor();
  }

  function current() {
    return state.project.advancements.find((a) => a.uid === state.selected);
  }

  // ── 왼쪽: 팩 설정과 목록 ─────────────────────────────────

  function renderPack() {
    const p = state.project;
    $('pack-form').replaceChildren(
      h('div', { class: 'grid' },
        field('마인크래프트 버전', select(p, 'version', AM.VERSION_OPTIONS, { rerender: true }),
          { hint: '팩의 형식 번호와 입력칸의 추천 목록이 이 버전에 맞춰집니다.' }),
        field('이름공간', text(p, 'namespace', { placeholder: 'mypack' }),
          { hint: '도전과제 id 의 앞부분입니다. 영어 소문자·숫자·밑줄.' }),
        field('팩 설명', text(p, 'description', { placeholder: '내 도전과제 팩' }))));
  }

  /** 부모·자식 순서대로 늘어놓는다. [{ adv, depth }] */
  function ordered() {
    const all = state.project.advancements;
    const out = [];
    const seen = new Set();
    const visit = (adv, depth) => {
      if (seen.has(adv.uid)) return;
      seen.add(adv.uid);
      out.push({ adv: adv, depth: depth });
      all.filter((a) => a.parent === adv.uid).forEach((child) => visit(child, depth + 1));
    };
    all.filter((a) => !all.some((b) => b.uid === a.parent)).forEach((a) => visit(a, 0));
    all.forEach((a) => visit(a, 0)); // 서로 물려 있어 빠진 것
    return out;
  }

  /** 목록에 보일 이름. 번역 키로 된 제목은 바닐라의 한국어 제목이나 id 로 바꿔 보여 준다. */
  function shownTitle(adv) {
    if (adv.titleKind !== 'translate') return adv.title || adv.path;
    const found = AM.vanillaList(AM.targets(state.project)[0])
      .find(([id]) => 'advancements.' + id.replace(/\//g, '.') + '.title' === adv.title);
    return (found && found[1]) || adv.path;
  }

  function renderList() {
    const problems = new Set(AM.validate(state.project).map((p) => p.uid));
    const items = ordered().map(({ adv, depth }) =>
      h('li', null,
        h('button', {
          type: 'button',
          class: adv.uid === state.selected ? 'selected' : '',
          style: 'padding-left:' + (10 + depth * 16) + 'px',
          onclick: () => { state.selected = adv.uid; rerender(); scrollToEditor(); },
        },
          depth > 0 ? h('span', { class: 'branch' }, '└') : null,
          h('span', { class: 'name' }, shownTitle(adv)),
          adv.criteria.some((c) => c.kind === 'plugin') ? h('span', { class: 'badge' }, '플러그인') : null,
          problems.has(adv.uid) ? h('span', { class: 'badge warn' }, '확인 필요') : null)));
    $('adv-list').replaceChildren(...(items.length ? items : [h('li', { class: 'empty' }, '아직 없습니다. "+ 추가"를 눌러 만드세요.')]));
  }

  function scrollToEditor() {
    if (window.matchMedia('(max-width: 860px)').matches) $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // ── 오른쪽: 편집 ─────────────────────────────────────────

  function renderEditor() {
    const adv = current();
    if (!adv) {
      $('editor').replaceChildren(h('div', { class: 'card empty-state' },
        h('p', null, '왼쪽에서 도전과제를 고르거나 새로 추가하세요.')));
      return;
    }
    $('editor').replaceChildren(basicCard(adv), criteriaCard(adv), rewardCard(adv), previewCard());
    renderPreview();
    renderSummaries();
  }

  function basicCard(adv) {
    const project = state.project;
    const parentOptions = [['', '(없음 — 새 탭의 첫 도전과제)']]
      .concat(project.advancements.filter((a) => a.uid !== adv.uid).map((a) => [a.uid, a.title || a.path]))
      .concat([['@custom', '직접 입력 (바닐라·다른 팩의 도전과제)']]);
    const isRoot = adv.parent === '';

    return h('section', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', null, '기본 정보'),
        h('button', { type: 'button', class: 'small danger', onclick: () => removeAdvancement(adv) }, '이 도전과제 삭제')),
      h('div', { class: 'grid', style: 'margin-top:12px' },
        field('제목', text(adv, 'title')),
        field('id', text(adv, 'path', { placeholder: 'combat/first_blood' }),
          { hint: project.namespace + ':' + adv.path + ' — 영어 소문자·숫자·밑줄, / 로 폴더 구분' }),
        field('설명', text(adv, 'description'), { wide: true }),
        field('아이콘 아이템', text(adv, 'icon', { placeholder: 'diamond_sword', list: 'items' })),
        field('틀 모양', select(adv, 'frame', [['task', '일반 (네모)'], ['goal', '목표 (둥근)'], ['challenge', '도전 (뾰족, 달성 시 효과음)']])),
        field('부모 도전과제', select(adv, 'parent', parentOptions, { rerender: true })),
        adv.parent === '@custom'
          ? field('부모 도전과제 id', text(adv, 'parentCustom', { placeholder: 'minecraft:story/root' }))
          : null,
        isRoot
          ? field('탭 배경', select(adv, 'background', AM.BACKGROUNDS), { hint: '첫 도전과제에만 쓰입니다.' })
          : null),
      h('div', { class: 'checks', style: 'margin-top:14px' },
        check(adv, 'showToast', '달성 알림 띄우기'),
        check(adv, 'announce', '채팅에 알리기'),
        check(adv, 'hidden', '달성 전까지 숨기기')),
      iconComponentsBox(adv),
      displayDetails(adv));
  }

  /** 글 꾸밈 한 줄: 색과 굵게·기울임·밑줄. */
  function styleRow(label, style) {
    const named = AM.COLORS.some(([v]) => v === style.color);
    const options = AM.COLORS.concat([['@custom', '직접 (#rrggbb)']]);
    return h('div', { class: 'style-row' },
      h('strong', null, label),
      h('div', { class: 'style-color' }, dropdown(
        () => (named ? style.color : '@custom'),
        (v) => { style.color = v === '@custom' ? '#ffaa00' : v; },
        options, { rerender: true })),
      named ? null : text(style, 'color', { placeholder: '#ffaa00' }),
      h('div', { class: 'checks' },
        check(style, 'bold', '굵게'),
        check(style, 'italic', '기울임'),
        check(style, 'underlined', '밑줄'),
        check(style, 'strikethrough', '취소선'),
        check(style, 'obfuscated', '흐림 글자')));
  }

  const TEXT_KINDS = [['text', '적은 글 그대로'], ['translate', '번역 키 (게임 언어에 맞춰 보임)']];

  /** 제목(which: 'title')·설명('desc') 글의 세부: 종류, 꾸밈, 글꼴, 이어 붙이는 조각들. */
  function textBlock(adv, which, label) {
    const rawKey = which + 'Raw';
    if (adv[rawKey] !== undefined && adv[rawKey] !== null && adv[rawKey] !== '') {
      return h('div', { class: 'extra' },
        h('div', { class: 'extra-head' }, h('strong', null, label + ' — 가져온 글 구성을 그대로 쓰는 중'),
          h('button', { type: 'button', class: 'small danger', onclick: () => { delete adv[rawKey]; rerender(); } }, '지우고 다시 적기')),
        h('pre', { class: 'mini-code' }, JSON.stringify(adv[rawKey], null, 2)));
    }
    const extraKey = which + 'Extra';
    if (!Array.isArray(adv[extraKey])) adv[extraKey] = [];
    const pieces = adv[extraKey];
    if (!adv[which + 'Kind']) adv[which + 'Kind'] = 'text';
    return h('div', { class: 'extra' },
      styleRow(label, adv[which + 'Style']),
      h('div', { class: 'grid', style: 'margin-top:8px' },
        field(label + ' 글의 종류', select(adv, which + 'Kind', TEXT_KINDS), { hint: '번역 키를 고르면 위의 ' + label + ' 칸에 키를 적습니다. 예: advancements.story.root.title' }),
        field('글꼴 (선택)', text(adv[which + 'Style'], 'font', { placeholder: 'minecraft:default' }), { hint: '리소스팩의 글꼴 id. 비우면 기본 글꼴.' })),
      pieces.map((p, i) => h('div', { class: 'piece' },
        h('div', { class: 'extra-head' }, h('strong', null, '이어 붙이는 조각 ' + (i + 1)),
          h('button', { type: 'button', class: 'small danger', onclick: () => { pieces.splice(i, 1); rerender(); } }, '빼기')),
        h('div', { class: 'grid' },
          field('글', text(p, 'text')),
          field('종류', select(p, 'kind', TEXT_KINDS))),
        styleRow('꾸밈', p.style))),
      h('button', {
        type: 'button', class: 'small',
        onclick: () => { pieces.push({ kind: 'text', text: '', style: AM.blankStyle() }); rerender(); },
      }, '+ 다른 색·꾸밈의 글 이어 붙이기'));
  }

  /** 표시의 세부: 글 꾸밈, 아이콘 개수와 구성 요소, 통계 전송. */
  // ── 아이콘 구성 요소 ──
  // 아이콘 아이템에 붙는 꾸밈 (마법 부여 광택, 머리 주인, 염색 색 등). 자주 쓰는 것은 우리말로 고른다.
  const COMMON_COMPONENTS = [
    ['enchantment_glint_override', '마법 부여 광택 (반짝임)', true],
    ['item_model', '아이템 모델 (리소스팩의 모양으로 바꾸기)'],
    ['custom_model_data', '사용자 지정 모델 값 (리소스팩용)'],
    ['profile', '머리 주인 (플레이어 머리)'],
    ['dyed_color', '염색 색 (가죽 갑옷 등)'],
    ['potion_contents', '물약 내용 (물약 종류·색)'],
    ['enchantments', '마법 부여'],
    ['stored_enchantments', '책에 담긴 마법 부여'],
    ['trim', '갑옷 장식'],
    ['banner_patterns', '현수막 무늬'],
    ['base_color', '방패 바탕색'],
    ['firework_explosion', '폭죽 탄약 모양'],
    ['map_color', '지도 색'],
    ['damage', '닳은 정도 (내구도 막대)'],
    ['charged_projectiles', '장전된 발사체 (쇠뇌)'],
    ['bundle_contents', '꾸러미 내용'],
    ['pot_decorations', '도자기 무늬'],
    ['instrument', '염소 뿔 소리'],
  ];
  const COLOR_COMPONENTS = new Set(['minecraft:dyed_color', 'minecraft:map_color']);

  function iconComponentsBox(adv) {
    if (!adv.iconComponents) adv.iconComponents = {};
    const value = adv.iconComponents;
    const format = AM.targets(state.project)[0];
    const S = T.of(format);
    const node = T.typeAt(S, AM.rootOf(format, 'advancement'),
      { display: { icon: { id: 'minecraft:diamond', components: value } } }, ['display', 'icon', 'components']);
    if (!node) return null;
    const map = T.fieldsOf(S, node, value, null).maps[0];
    // 고른 버전 모두에 있는 구성 요소만 내놓는다.
    const available = AM.targets(state.project)
      .map((v) => Object.keys(T.of(v).disp['minecraft:data_component'] || {}))
      .reduce((x, y) => x.filter((k) => y.includes(k)));
    const label = (id) => {
      const found = COMMON_COMPONENTS.find((c) => 'minecraft:' + c[0] === id);
      return found ? found[1] : id.replace(/^minecraft:/, '');
    };
    const add = (name) => {
      const key = 'minecraft:' + name;
      if (!name || key in value) return;
      const preset = COMMON_COMPONENTS.find((c) => c[0] === name);
      value[key] = preset && preset.length > 2 ? preset[2] : T.defaultValue(S, map.t, { obj: value, key: key, parent: null });
    };
    const left = (name) => available.includes(name) && !('minecraft:' + name in value);
    const common = COMMON_COMPONENTS.filter((c) => left(c[0])).map((c) => [c[0], c[1]]);
    const others = available.filter((name) => left(name) && !COMMON_COMPONENTS.some((c) => c[0] === name)).sort().map((name) => [name, name]);

    const rows = Object.keys(value).map((key) => h('div', { class: 'extra' },
      h('div', { class: 'extra-head' },
        h('strong', null, label(key)),
        h('span', { class: 'hint' }, key),
        h('button', { type: 'button', class: 'small danger', onclick: () => { delete value[key]; rerender(); } }, '빼기')),
      COLOR_COMPONENTS.has(key) && typeof value[key] === 'number'
        ? h('label', { class: 'color-pick' }, '색 고르기 ',
          h('input', {
            type: 'color', value: '#' + (value[key] & 0xffffff).toString(16).padStart(6, '0'),
            onchange: (e) => { value[key] = parseInt(e.target.value.slice(1), 16); rerender(); },
          }))
        : null,
      h('div', { class: 'tree' },
        editNode(S, map.t, value[key], (v) => { value[key] = v; }, { obj: value, key: key, parent: null }, 0))));

    return h('div', { class: 'extras' },
      h('div', { class: 'extras-title' }, '아이콘 구성 요소 (선택)'),
      h('p', { class: 'hint' }, '아이콘 아이템에 붙이는 꾸밈입니다. 반짝이게 하거나, 플레이어 머리·염색 색·리소스팩 모양 등을 정합니다.'),
      rows,
      h('div', { class: 'tree-add' },
        dropdown(() => '', add,
          [['', '+ 구성 요소 넣기']].concat(
            common.length ? [{ group: '자주 쓰는 것', options: common }] : [],
            others.length ? [{ group: '그 밖의 것 (영어 이름, ' + others.length + '가지)', options: others }] : []),
          { rerender: true })));
  }

  function displayDetails(adv) {
    const s = adv.titleStyle;
    const d = adv.descStyle;
    const styledNow = (x) => !!(x.color || x.bold || x.italic || x.underlined || x.strikethrough || x.obfuscated || x.font);
    const used = !!(styledNow(s) || styledNow(d) || adv.titleKind === 'translate' || adv.descKind === 'translate'
      || (adv.titleExtra || []).length || (adv.descExtra || []).length || adv.titleRaw !== undefined || adv.descRaw !== undefined
      || String(adv.iconCount || '').trim() || adv.telemetry || adv.noDisplay);
    return h('details', { class: 'more', open: used },
      h('summary', null, '표시 세부 설정 (글 색·꾸밈·번역 키, 아이콘 개수)'),
      textBlock(adv, 'title', '제목'),
      textBlock(adv, 'desc', '설명'),
      h('div', { class: 'grid', style: 'margin-top:12px' },
        field('아이콘 개수', text(adv, 'iconCount', { placeholder: '1', number: true }), { hint: '아이콘 오른쪽 아래에 보이는 숫자 (1~99)' })),
      h('div', { class: 'checks', style: 'margin-top:12px' },
        check(adv, 'telemetry', '달성 기록을 통계 전송에 포함 (보통 끔)'),
        check(adv, 'noDisplay', '화면에 보이지 않는 도전과제로 만들기 (제목·아이콘 없이)')));
  }

  /** 조건을 직접 묶기: 모든 묶음을 채워야 달성, 묶음 안에서는 하나만 채우면 된다. */
  function requireGroupsBox(adv) {
    if (!Array.isArray(adv.requireGroups)) adv.requireGroups = [];
    if (adv.requireGroups.length === 0) adv.requireGroups.push(adv.criteria.map((c) => c.name));
    return h('div', { class: 'groups' },
      h('p', { class: 'hint' }, '모든 묶음을 채워야 달성됩니다. 한 묶음 안에서는 표시한 조건 중 하나만 채우면 됩니다.'),
      adv.requireGroups.map((group, i) => h('div', { class: 'extra' },
        h('div', { class: 'extra-head' }, h('strong', null, '묶음 ' + (i + 1)),
          h('button', {
            type: 'button', class: 'small danger',
            onclick: () => { adv.requireGroups.splice(i, 1); rerender(); },
          }, '묶음 빼기')),
        h('div', { class: 'checks' }, adv.criteria.map((c) => h('label', { class: 'check' },
          h('input', {
            type: 'checkbox',
            checked: group.includes(c.name),
            onchange: (e) => {
              adv.requireGroups[i] = e.target.checked ? group.concat([c.name]) : group.filter((n) => n !== c.name);
              rerender();
            },
          }), c.name))))),
      h('button', { type: 'button', class: 'small', onclick: () => { adv.requireGroups.push([]); rerender(); } }, '+ 묶음 추가'));
  }

  function criteriaCard(adv) {
    return h('section', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', null, '달성 조건'),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'small', onclick: () => addCriterion(adv, 'vanilla') }, '+ 기본 조건'),
          h('button', { type: 'button', class: 'small', onclick: () => addCriterion(adv, 'plugin') }, '+ 플러그인 조건'))),
      adv.criteria.length > 1
        ? h('div', { style: 'margin-top:12px; max-width:320px' },
          field('조건이 여러 개일 때', dropdown(
            () => AM.requireMode(adv),
            (value) => { adv.requireMode = value; adv.requireAll = value !== 'any'; },
            [['all', '모두 채워야 달성'], ['any', '하나만 채워도 달성'], ['custom', '직접 묶기 (예: A 와 B 중 하나, 그리고 C)']], { rerender: true })))
        : null,
      adv.criteria.length > 1 && AM.requireMode(adv) === 'custom' ? requireGroupsBox(adv) : null,
      adv.criteria.map((c, i) => criterionBox(adv, c, i)));
  }

  /** 조건 상자의 색 가짓수. 순서대로 돌아가며 쓴다. */
  const TONES = 6;

  function criterionBox(adv, c, index) {
    const kinds = [
      ['vanilla', '기본 조건 (플러그인 없이 동작)'],
      ['plugin', '플러그인 조건'],
      ['full', '전체 항목 (모든 세부 조건을 버튼으로)'],
      ['raw', '직접 입력 (json)'],
    ];
    let body;
    if (c.kind === 'plugin') body = pluginBody(c);
    else if (c.kind === 'raw') body = rawBody(c);
    else if (c.kind === 'full') body = fullBody(c);
    else body = vanillaBody(c);

    return h('div', { class: 'criterion ' + c.kind + ' tone-' + (index % TONES) },
      h('div', { class: 'criterion-title' }, h('span', { class: 'tone-chip' }, String(index + 1)), '번째 조건'),
      h('div', { class: 'criterion-head' },
        field('조건 이름', text(c, 'name')),
        field('종류', select(c, 'kind', kinds, { rerender: true })),
        h('button', {
          type: 'button', class: 'small danger',
          onclick: () => { adv.criteria = adv.criteria.filter((x) => x !== c); rerender(); },
        }, '삭제')),
      body);
  }

  /** [값, 이름] 목록을 이름의 가나다순으로. */
  function byName(options) {
    return options.slice().sort((x, y) => x[1].localeCompare(y[1], 'ko'));
  }

  function vanillaBody(c) {
    const preset = AM.PRESETS[c.preset] || AM.PRESETS.have_item;
    // 분류를 고르면 그 분류만, 안 고르면 전체를 가나다순으로 보여 준다.
    const groups = AM.presetGroups();
    const all = groups.flatMap((g) => g.options);
    const category = groups.some((g) => g.group === c.presetGroup) ? c.presetGroup : '';
    const shownOptions = byName(category ? groups.find((g) => g.group === category).options : all);
    // 지금 고른 것이 그 분류에 없어도 사라지지 않게 맨 위에 둔다.
    if (!shownOptions.some(([key]) => key === c.preset)) {
      const current = all.find(([key]) => key === c.preset);
      if (current) shownOptions.unshift([current[0], current[1] + ' (다른 분류)']);
    }
    return [
      h('div', { class: 'grid' },
        field('분류', dropdown(
          () => category,
          (v) => { c.presetGroup = v; },
          [['', '전체 (' + all.length + ')']].concat(groups.map((g) => [g.group, g.group + ' (' + g.options.length + ')'])),
          { rerender: true }), { hint: '고르면 그 분류의 것만 보입니다.' }),
        field('무엇을 하면', select(c, 'preset', shownOptions, { rerender: true }),
          { hint: '가나다순 · 바닐라 트리거: minecraft:' + preset.trigger })),
      preset.note ? h('p', { class: 'hint note' }, preset.note) : null,
      preset.fields.length
        ? h('div', { class: 'grid', style: 'margin-top:12px' }, preset.fields.map((f) => presetField(c, f)))
        : null,
      extrasBlock(c),
      h('div', { class: 'to-full' },
        h('button', {
          type: 'button', class: 'small',
          onclick: () => {
            try {
              const version = AM.targets(state.project)[0];
              c.full = AM.criterionJson(c, version);
              c.fullFormat = version;
              c.kind = 'full';
              rerender();
            } catch (e) {
              notice('전체 항목으로 펼칠 수 없습니다.', [e.message]);
            }
          },
        }, '전체 항목으로 펼쳐서 더 고치기'),
        h('span', { class: 'hint' }, '지금까지 채운 내용을 그대로 옮겨, 게임이 받는 모든 세부 항목을 버튼으로 넣을 수 있게 합니다.')),
      h('details', { open: !!String(c.extra || '').trim() },
        h('summary', null, '추가 조건 직접 적기 (json, 고급)'),
        field('conditions 에 덧붙일 내용', h('textarea', {
          spellcheck: 'false',
          style: 'min-height:90px',
          placeholder: '{ "player": { "equipment": { "head": { "items": "minecraft:turtle_helmet" } } } }',
          value: c.extra || '',
          oninput: (e) => { c.extra = e.target.value; touch(); },
        }), { hint: '위 입력칸으로 적을 수 없는 세부 조건을 넣습니다. 같은 이름의 항목은 합쳐집니다.' })),
    ];
  }

  /** 추가 조건: 종류를 고르면 칸이 생기고, 채우면 조건 json 의 알맞은 자리에 들어간다. */
  // ── 세부 상태(NBT) 고르기 ──
  /** 자주 보는 상태의 우리말 풀이. 없는 것은 영어 이름 그대로 보인다. */
  const NBT_KO = {
    powered: '충전됨 (크리퍼)', ignited: '불이 붙어 곧 터짐', Sitting: '앉아 있음', Sleeping: '자는 중', Sheared: '털이 깎임',
    HasNectar: '꿀을 묻힘', HasStung: '침을 쏨', IsScreamingGoat: '비명 지르는 염소', Tame: '길들여짐', Size: '크기 (0 이 가장 작음)',
    CanBreakDoors: '문을 부술 수 있음', LeftHanded: '왼손잡이', PersistenceRequired: '사라지지 않음', NoAI: '움직이지 않음 (NoAI)',
    Silent: '소리를 내지 않음', Glowing: '빛나는 윤곽', Invulnerable: '무적', NoGravity: '중력 없음', OnGround: '땅에 닿아 있음',
    Health: '체력', Fire: '불이 남은 시간 (틱)', Air: '남은 숨', CustomNameVisible: '이름이 항상 보임', CanPickUpLoot: '아이템을 주울 수 있음',
    Age: '나이 (음수면 새끼)', InLove: '사랑에 빠진 시간 (틱)', IsBaby: '새끼임', Variant: '변종', variant: '변종', Color: '색',
    CollarColor: '목줄 색', crit: '치명타', inGround: '땅에 박힘', pickup: '주울 수 있는지', Fuse: '터지기까지 (틱)', ExplosionRadius: '폭발 반경',
    Team: '팀', FallFlying: '겉날개로 나는 중', foodLevel: '허기', Score: '점수', SelectedItemSlot: '고른 핫바 칸 (0~8)',
    playerGameType: '게임 모드', seenCredits: '엔딩을 봄', XpLevel: '경험 레벨', AbsorptionAmount: '흡수 체력',
    HasVisualFire: '불타는 모습', TicksFrozen: '얼어붙은 시간 (틱)', PortalCooldown: '차원문 대기 시간', Saddle: '안장',
    EatingHaystack: '먹는 중', Bred: '교배로 태어남', ChestedHorse: '상자를 닮', Strength: '힘 (라마)', Anger: '화남',
    AngerTime: '화가 남은 시간', anger_end_time: '화가 끝나는 때', IsImmuneToZombification: '좀비화되지 않음', Johnny: '조니 (변명자)',
    PatrolLeader: '순찰대 대장', Patrolling: '순찰 중', BatFlags: '매달려 있음 (1)', PlayerCreated: '플레이어가 만듦', Peek: '열린 정도 (셜커)',
    Invul: '무적 시간 (위더)', carriedBlockState: '든 블록 (엔더맨)', DeathTime: '죽는 중인 시간', HurtTime: '맞은 뒤 시간',
  };
  const nbtLabel = (name) => (NBT_KO[name] ? NBT_KO[name] + ' — ' + name : name);

  function nbtStatesBox(c, ex) {
    if (!Array.isArray(ex.fields.states)) ex.fields.states = [];
    const picked = ex.fields.states;
    const ids = AM.extraEntityIds(c, ex);
    const all = AM.nbtStates(state.project, ids);
    const left = all.filter((s) => !picked.some((p) => p.name === s.name));
    // 우리말 풀이가 있는 것을 먼저, 가나다순으로.
    const named = left.filter((s) => NBT_KO[s.name]).sort((x, y) => NBT_KO[x.name].localeCompare(NBT_KO[y.name], 'ko'));
    const rest = left.filter((s) => !NBT_KO[s.name]);
    const who = ids.length === 0 ? '종류를 정하지 않아 모든 생명체의 상태가 다 보입니다. 위의 종류 칸을 채우면 그 생명체에 쓸 수 있는 것만 나옵니다.'
      : ids[0] === 'player' ? '플레이어에 쓸 수 있는 상태입니다.'
        : ids.join(', ') + ' 에 쓸 수 있는 상태입니다.';

    const valueInput = (s) => {
      const kind = Array.isArray(s.kind) ? s.kind[0] : s.kind;
      if (kind === 'b') {
        if (s.value === undefined) s.value = 'true';
        return select(s, 'value', [['true', '예'], ['false', '아니오']]);
      }
      if (kind === 'e' || kind === 'E') {
        const options = kind === 'e' ? s.kind[1].map((v) => [v, v]) : s.kind[2].map(([n, v]) => [String(v), n + ' (' + v + ')']);
        if (s.value === undefined && options.length) s.value = options[0][0];
        return select(s, 'value', options);
      }
      if (kind === 'S') return text(s, 'value', { placeholder: '글' });
      if (kind === 'o') return text(s, 'value', { placeholder: '값을 NBT 로 직접 적기. 예: {profession:"minecraft:farmer"}' });
      return text(s, 'value', { placeholder: '숫자 (정확히 이 값일 때)', number: true });
    };

    return h('div', { class: 'nbt-states' },
      h('div', { class: 'extras-title' }, '상태 고르기'),
      h('p', { class: 'hint' }, who + ' 값이 정확히 같을 때만 통과합니다.'),
      picked.map((s) => h('div', { class: 'nbt-row' },
        h('span', { class: 'nbt-name' }, nbtLabel(s.name)),
        valueInput(s),
        h('button', { type: 'button', class: 'small danger', onclick: () => { ex.fields.states = picked.filter((y) => y !== s); rerender(); } }, '빼기'))),
      left.length
        ? dropdown(() => '', (name) => {
          const s = all.find((y) => y.name === name);
          if (s) picked.push({ name: s.name, kind: s.kind });
        }, [['', '+ 상태 넣기 (' + left.length + '가지)']].concat(
          named.length ? [{ group: '우리말 풀이가 있는 것', options: named.map((s) => [s.name, nbtLabel(s.name)]) }] : [],
          rest.length ? [{ group: '그 밖의 것 (영어 이름)', options: rest.map((s) => [s.name, s.name]) }] : []), { rerender: true })
        : null);
  }

  function extrasBlock(c) {
    const groups = AM.extraGroups(c.preset);
    if (!c.extras) c.extras = [];
    if (groups.length === 0 && c.extras.length === 0) return null;
    const slots = AM.slotsOf(AM.PRESETS[c.preset]);

    const boxes = c.extras.map((ex) => {
      const x = AM.EXTRAS[ex.type];
      if (!x) return null;
      const remove = h('button', {
        type: 'button', class: 'small danger',
        onclick: () => { c.extras = c.extras.filter((y) => y !== ex); rerender(); },
      }, '빼기');
      const usable = !!AM.extraPath(slots, x, ex.on);
      // 붙일 대상이 여럿이면(예: 교배의 새끼·부모·짝) 어느 것에 붙일지 고른다.
      const targets = (x.slot === 'entity' || x.slot === 'item') ? (slots[x.slot] || []) : [];
      if (targets.length > 1 && !targets.some(([path]) => path === ex.on)) ex.on = targets[0][0];
      return h('div', { class: 'extra' + (usable ? '' : ' unused') },
        h('div', { class: 'extra-head' }, h('strong', null, x.label), remove),
        usable ? null : h('p', { class: 'hint' }, '지금 고른 "무엇을 하면"에는 붙일 수 없어 무시됩니다.'),
        targets.length > 1 ? h('div', { class: 'grid' }, field('어느 것에', select(ex, 'on', targets, { rerender: true }))) : null,
        x.states ? nbtStatesBox(c, ex) : null,
        h('div', { class: 'grid' },
          x.fields.map((f) => presetField(ex, f, AM.extraFieldTags(c.preset, ex, f)))));
    });

    const adder = groups.length
      ? h('div', { class: 'extra-add' }, dropdown(
        () => '',
        (value) => { if (value) c.extras.push({ type: value, on: '', fields: {} }); },
        [['', '+ 추가 조건 넣기']].concat(groups), { rerender: true }))
      : null;

    return h('div', { class: 'extras' },
      h('div', { class: 'extras-title' }, '추가 조건 (선택)'),
      boxes, adder);
  }

  /** tagRegistry: 이 칸이 #태그를 받으면 그 종류. 생략하면 기본 조건의 칸으로 보고 알아낸다. */
  function presetField(c, f, tagRegistry) {
    if (tagRegistry === undefined) tagRegistry = AM.fieldTags(c.preset, f);
    const label = f.label + (f.required ? ' *' : '');
    if (f.type === 'select') {
      if (c.fields[f.key] === undefined) c.fields[f.key] = f.options[0][0];
      return field(label, select(c.fields, f.key, f.options));
    }
    if (f.type === 'box') {
      if (!c.fields[f.key]) c.fields[f.key] = {};
      const b = c.fields[f.key];
      return field(label + ' (비우면 어디든)', h('div', { class: 'box' },
        ['x1', 'y1', 'z1', 'x2', 'y2', 'z2'].map((k) => text(b, k, { placeholder: k, number: true }))), { wide: true });
    }
    const idField = f.type === 'ids' || f.type === 'id';
    const hint = [
      f.type === 'ids' ? '목록에서 여러 개를 체크할 수 있습니다. 직접 적을 땐 쉼표로 구분.' : '',
      !idField ? '' : tagRegistry ? '#태그 가능 — # 을 치면 태그만 보입니다.' : '#태그는 쓸 수 없는 칸입니다.',
      f.hint || '',
    ].filter(Boolean).join(' ') || undefined;
    // 통계의 대상은 통계 종류에 따라 추천 목록이 달라진다.
    const list = f.list === 'stat' ? () => statList(c.fields.statType) : f.list;
    return field(label, text(c.fields, f.key, {
      placeholder: f.placeholder, number: f.type === 'number', list: list, multi: f.type === 'ids', tags: tagRegistry,
    }), { hint: hint, wide: !!f.wide });
  }

  function statList(statType) {
    if (statType === 'killed' || statType === 'killed_by') return 'entities';
    if (statType === 'mined') return 'blocks';
    return statType === 'custom' ? '' : 'items';
  }

  // ── 전체 항목 편집 ───────────────────────────────────────
  // 게임의 json 규격(schema.js)을 읽어, 그 자리에 넣을 수 있는 항목을 전부 버튼으로 내놓는다.

  const T = AM.tools;
  /** 규격의 id 종류 → ids.js 의 목록 이름 */
  const REG_LISTS = {
    item: 'items', block: 'blocks', entity_type: 'entities', 'worldgen/biome': 'biomes',
    'worldgen/structure': 'structures', mob_effect: 'effects', enchantment: 'enchantments', potion: 'potions',
  };
  /** 항목 이름의 우리말 풀이. 없는 것은 영어 이름 그대로 보인다. */
  const KO = {
    trigger: '무엇을 하면', conditions: '세부 조건', player: '플레이어', entity: '대상 생명체', item: '아이템', items: '아이템',
    type: '종류', count: '개수', min: '최소', max: '최대', flags: '상태', equipment: '장비', location: '있는 곳',
    distance: '거리', effects: '걸린 효과', vehicle: '타고 있는 것', passenger: '태우고 있는 것', stepping_on: '밟고 있는 곳',
    targeted_entity: '노리는 대상', team: '팀', nbt: 'nbt', slots: '보관함 칸', movement: '움직임',
    periodic_tick: '주기 (틱)', movement_affected_by: '움직임에 영향 주는 곳', components: '구성 요소 (정확히 일치)',
    predicates: '구성 요소 조건', type_specific: '종류별 조건', killing_blow: '마지막 일격', damage: '피해',
    dealt: '준 피해', taken: '받은 피해', blocked: '막아냄', source_entity: '피해를 준 생명체', direct_entity: '직접 닿은 것',
    tags: '태그', id: 'id', expected: '해당해야 함', is_direct: '직접 공격', block: '블록', blocks: '블록', fluid: '액체',
    fluids: '액체', state: '블록 상태', light: '밝기', position: '좌표', dimension: '차원', biomes: '생물 군계',
    structures: '구조물', smokey: '모닥불 연기 속', can_see_sky: '하늘이 보임', x: 'x', y: 'y', z: 'z',
    absolute: '직선 거리', horizontal: '수평 거리', is_on_fire: '불붙음', is_sneaking: '웅크림', is_sprinting: '달림',
    is_swimming: '헤엄침', is_baby: '새끼', is_on_ground: '땅에 있음', is_flying: '날고 있음', is_in_water: '물속',
    is_fall_flying: '겉날개 활공', mainhand: '주로 쓰는 손', offhand: '반대 손', head: '머리', chest: '가슴',
    legs: '다리', feet: '발', body: '몸통', saddle: '안장', gamemode: '게임 모드', level: '레벨', stats: '통계',
    recipes: '제작법', advancements: '도전과제', looking_at: '바라보는 대상', input: '누르고 있는 키', food: '허기',
    stat: '대상', value: '값', amplifier: '효과 세기', duration: '지속 시간 (틱)', ambient: '주변 효과', visible: '입자 보임',
    enchantments: '마법 부여', levels: '레벨', condition: '조건 종류', predicate: '조건 내용', terms: '하위 조건들',
    term: '뒤집을 조건', raining: '비', thundering: '천둥', period: '주기 (틱)', clock: '시계', chance: '확률',
    scores: '점수', name: '이름', inverse: '반대로', offsetX: 'x 옮김', offsetY: 'y 옮김', offsetZ: 'z 옮김',
    properties: '속성', source: '원인', from: '떠난 곳', to: '도착한 곳', child: '새끼', parent: '부모', partner: '짝',
    villager: '주민', zombie: '좀비 주민', projectile: '발사체', signal_strength: '신호 세기', victims: '당한 대상들',
    unique_entity_types: '서로 다른 종류 수', fired_from_weapon: '쏜 무기', bystander: '근처에 있던 것', lightning: '번개',
    rod: '낚싯대', delta: '변화량', durability: '내구도', num_bees_inside: '벌의 수', recipe_id: '제작법 id',
    recipe: '제작법', ingredients: '재료', loot_table: '전리품 표', potion: '물약', start_position: '출발 좌표',
    cause: '원인', forward: '앞', backward: '뒤', left: '왼쪽', right: '오른쪽', jump: '점프', sneak: '웅크리기',
    sprint: '달리기', speed: '속력', horizontal_speed: '수평 속력', vertical_speed: '수직 속력', fall_distance: '낙하 거리',
    size: '크기', blocks_set_on_fire: '불붙인 블록 수', entity_struck: '맞은 대상', in_open_water: '트인 물', variant: '변종',
    has_raid: '습격 중', is_captain: '대장', sheared: '털 깎임', color: '색', range: '범위', saturation: '포화도',
    entity_type: '생명체 종류', entity_tags: '생명체 태그', any: '아무거나', all: '모두', none: '없음',
  };
  const koKey = (key) => {
    const bare = String(key).replace(/^minecraft:/, '').replace(/^type_specific\//, '종류별: ');
    const word = KO[bare.replace(/^종류별: /, '')];
    return word ? word + ' (' + bare + ')' : bare;
  };

  function fullBody(c) {
    if (!c.full || typeof c.full !== 'object') c.full = { trigger: 'minecraft:impossible' };
    const want = AM.targets(state.project)[0];
    // 26.2 만 만드는 팩에서는 그 버전 모양으로 바꿔서 편집한다.
    if (want === '26.2' && (c.fullFormat || '1.21.11') === '1.21.11') {
      c.full = T.toNewer(T.of('1.21.11'), AM.rootOf('1.21.11', 'criterion'), c.full);
      c.fullFormat = '26.2';
    }
    const format = c.fullFormat || '1.21.11';
    const S = T.of(format);
    // 편집 칸을 먼저 만든다. (만드는 동안 꼭 있어야 하는 항목이 채워진다)
    const before = JSON.stringify(c.full);
    const tree = editNode(S, AM.rootOf(format, 'criterion'), c.full, (v) => { c.full = v; }, null, 0);
    // 채워진 것이 있으면 저장하고 목록·미리보기도 맞춘다.
    if (JSON.stringify(c.full) !== before) setTimeout(touch, 0);
    const errs = T.validate(S, AM.rootOf(format, 'criterion'), c.full);
    return [
      h('p', { class: 'hint' }, format + ' 규격 기준입니다. "+ 항목 넣기"에서 그 자리에 넣을 수 있는 것을 모두 고를 수 있습니다.'
        + (format !== want ? ' (지금 팩의 기본 버전과 다른 모양으로 저장된 조건입니다)' : '')
        + (AM.targets(state.project).length > 1 ? ' 26.2 용 파일은 자동으로 바꿔서 함께 만듭니다.' : '')),
      h('div', { class: 'tree' }, tree),
      errs.length
        ? h('div', { class: 'tree-errors' }, errs.slice(0, 5).map((e) => h('p', null, '확인 필요 — ' + e)))
        : null,
    ];
  }

  /** 자료형의 짧은 이름. 여러 모양 중 고르는 상자에 쓴다. */
  function shapeName(S, node, ctx) {
    const n = T.resolve(S, node, ctx);
    if (n.k === 'struct') return '세부 항목 { }';
    if (n.k === 'list') return '여러 개 [ ]';
    if (n.k === 'str') return n.id ? '이름 하나 (id)' : '글';
    if (n.k === 'num') return '숫자';
    if (n.k === 'bool') return '예 / 아니오';
    if (n.k === 'enum') return '정해진 값 중 하나';
    if (n.k === 'lit') return String(n.v);
    return 'json 직접 입력';
  }

  // ── 정해진 칸이 없는 자리 ──
  const FREE_KINDS = [['obj', '세부 항목 { }'], ['list', '여러 개 [ ]'], ['str', '글'], ['num', '숫자'], ['bool', '예 / 아니오']];
  const freeKind = (v) => (Array.isArray(v) ? 'list' : v === null || v === undefined ? 'obj' : typeof v === 'object' ? 'obj'
    : typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : 'str');
  const freeDefault = (kind) => (kind === 'obj' ? {} : kind === 'list' ? [] : kind === 'num' ? 0 : kind === 'bool' ? true : '');

  /** 규격에 칸이 정해지지 않은 값을 버튼으로 짠다: 모양을 고르고, 항목을 넣고, 값을 적는다. */
  function editFree(value, set, depth) {
    if (depth > 40) return h('span', { class: 'hint' }, '(너무 깊습니다)');
    if (value === undefined || value === null) { value = {}; set(value); }
    const kind = freeKind(value);
    const picker = h('div', { class: 'tree-shape' },
      dropdown(() => kind, (v) => { if (v !== kind) set(freeDefault(v)); }, FREE_KINDS, { rerender: true }));
    let body;
    if (kind === 'obj') {
      const name = h('input', {
        type: 'text', placeholder: '넣을 항목의 이름', spellcheck: 'false', autocomplete: 'off',
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } },
      });
      const add = () => {
        const key = name.value.trim();
        if (!key || key in value) return;
        value[key] = '';
        rerender();
      };
      body = h('div', { class: 'tree-struct' },
        Object.keys(value).map((key) => h('div', { class: 'tree-row' },
          h('div', { class: 'tree-key' }, koKey(key),
            h('button', { type: 'button', class: 'small danger', onclick: () => { delete value[key]; rerender(); } }, '빼기')),
          h('div', { class: 'tree-val' }, editFree(value[key], (v) => { value[key] = v; }, depth + 1)))),
        h('div', { class: 'tree-add' }, h('div', { class: 'tree-mapadd' }, name,
          h('button', { type: 'button', class: 'small', onclick: add }, '+ 넣기'))));
    } else if (kind === 'list') {
      body = h('div', { class: 'tree-list' },
        value.map((item, i) => h('div', { class: 'tree-row' },
          h('div', { class: 'tree-key' }, (i + 1) + '번째',
            h('button', { type: 'button', class: 'small danger', onclick: () => { value.splice(i, 1); rerender(); } }, '빼기')),
          h('div', { class: 'tree-val' }, editFree(item, (v) => { value[i] = v; }, depth + 1)))),
        h('button', { type: 'button', class: 'small', onclick: () => { value.push(''); rerender(); } }, '+ 하나 추가'));
    } else if (kind === 'bool') {
      body = dropdown(() => String(value === true), (v) => { set(v === 'true'); }, [['true', '예'], ['false', '아니오']], {});
    } else if (kind === 'num') {
      body = h('input', {
        type: 'text', inputmode: 'decimal', value: String(value), placeholder: '숫자',
        oninput: (e) => { const v = Number(e.target.value); if (e.target.value.trim() !== '' && Number.isFinite(v)) { set(v); touch(); } },
      });
    } else {
      body = h('input', {
        type: 'text', value: value, spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off',
        oninput: (e) => { set(e.target.value); touch(); },
      });
    }
    return h('div', { class: 'tree-union' }, picker, body);
  }

  /** 블록 상태 조건: 그 블록이 가질 수 있는 상태를 고르고, 정확한 값이나 범위를 정한다. */
  function blockStateBox(value, owner) {
    const blocks = owner && (owner.blocks || owner.block || owner.fluids) || '';
    const known = AM.blockStates(state.project, Array.isArray(blocks) ? blocks.join(',') : String(blocks || ''));
    const names = Object.keys(known).sort();
    const left = names.filter((n) => !(n in value));
    const rows = Object.keys(value).map((name) => {
      const values = known[name] || [];
      const ranged = value[name] && typeof value[name] === 'object';
      const one = (get, put) => (values.length
        ? dropdown(get, put, [['', '(정하지 않음)']].concat(values.map((v) => [v, v])), {})
        : h('input', { type: 'text', value: get(), oninput: (e) => { put(e.target.value); touch(); } }));
      return h('div', { class: 'tree-row' },
        h('div', { class: 'tree-key' }, name,
          h('button', { type: 'button', class: 'small danger', onclick: () => { delete value[name]; rerender(); } }, '빼기')),
        h('div', { class: 'state-row' },
          dropdown(() => (ranged ? 'range' : 'exact'), (v) => { value[name] = v === 'range' ? {} : (values[0] || ''); },
            [['exact', '정확히 이 값'], ['range', '범위 (최소~최대)']], { rerender: true }),
          ranged
            ? [one(() => String(value[name].min === undefined ? '' : value[name].min), (v) => { if (v === '') delete value[name].min; else value[name].min = v; }),
              one(() => String(value[name].max === undefined ? '' : value[name].max), (v) => { if (v === '') delete value[name].max; else value[name].max = v; })]
            : one(() => String(value[name]), (v) => { value[name] = v; })));
    });
    const typed = h('input', { type: 'text', placeholder: '상태 이름 직접 적기', spellcheck: 'false', autocomplete: 'off' });
    const add = (name) => {
      name = String(name || '').trim();
      if (!name || name in value) return;
      value[name] = (known[name] || [''])[0];
    };
    return h('div', { class: 'tree-struct' },
      h('p', { class: 'hint' }, (blocks && String(blocks).length ? '위에 적은 블록이 가질 수 있는 상태입니다.' : '블록을 정하지 않아 모든 블록의 상태가 보입니다.')
        + ' 예: 다 자란 밀은 age 가 7 입니다.'),
      rows,
      h('div', { class: 'tree-add' },
        left.length
          ? dropdown(() => '', add, [['', '+ 상태 넣기 (' + left.length + '가지)']].concat(left.map((n) => [n, n])), { rerender: true })
          : null,
        h('div', { class: 'tree-mapadd' }, typed,
          h('button', { type: 'button', class: 'small', onclick: () => { add(typed.value); rerender(); } }, '+ 넣기'))));
  }

  /** 값 하나의 편집 칸. set 으로 바뀐 값을 돌려준다. */
  function editNode(S, node, value, set, ctx, depth) {
    const n = T.resolve(S, node, ctx);
    if (depth > 40) return h('span', { class: 'hint' }, '(너무 깊습니다)');
    switch (n.k) {
      case 'union': {
        const index = T.memberIndex(S, n, value, ctx);
        const seen = {};
        const options = n.m.map((m, i) => {
          let label = shapeName(S, m, ctx);
          seen[label] = (seen[label] || 0) + 1;
          if (seen[label] > 1) label += ' ' + seen[label];
          return [String(i), label];
        });
        const picker = dropdown(() => String(index), (v) => { set(T.defaultValue(S, n.m[Number(v)], ctx)); }, options, { rerender: true });
        return h('div', { class: 'tree-union' }, h('div', { class: 'tree-shape' }, picker),
          editNode(S, n.m[index], value, set, ctx, depth + 1));
      }
      case 'struct':
        return editStruct(S, n, value, set, ctx, depth);
      case 'list': {
        const list = Array.isArray(value) ? value : [];
        if (list !== value) set(list);
        return h('div', { class: 'tree-list' },
          list.map((item, i) => h('div', { class: 'tree-row' },
            h('div', { class: 'tree-key' }, (i + 1) + '번째',
              h('button', { type: 'button', class: 'small danger', onclick: () => { list.splice(i, 1); rerender(); } }, '빼기')),
            h('div', { class: 'tree-val' }, editNode(S, n.t, item, (v) => { list[i] = v; }, ctx, depth + 1)))),
          h('button', {
            type: 'button', class: 'small',
            onclick: () => { list.push(T.defaultValue(S, n.t, ctx)); rerender(); },
          }, '+ 하나 추가'));
      }
      case 'str': {
        // 다른 항목의 모양을 정하는 값일 수 있어, 다 고치고 나면 화면을 다시 그린다.
        const input = h('input', {
          type: 'text', value: typeof value === 'string' ? value : '', spellcheck: 'false', autocomplete: 'off', autocapitalize: 'off',
          placeholder: n.id ? n.id : '',
          oninput: (e) => { set(e.target.value); touch(); },
          onchange: () => rerender(),
        });
        if (n.id === 'trigger_type') {
          // 무엇을 하면: 우리말 이름으로 고른다.
          const seen = new Set();
          const options = [];
          for (const p of Object.values(AM.PRESETS)) {
            if (seen.has(p.trigger)) continue;
            seen.add(p.trigger);
            options.push(['minecraft:' + p.trigger, (p.trigger === 'tick' ? '매 틱 (조건을 채우면 달성)' : p.label) + ' — ' + p.trigger]);
          }
          const current = String(value || '').includes(':') ? value : 'minecraft:' + value;
          return dropdown(() => current, (v) => { set(v); }, byName(options), { rerender: true });
        }
        if (!n.id) return input;
        const list = REG_LISTS[n.id] || S.reg[n.id];
        return list ? withSuggestions(input, list, false) : input;
      }
      case 'enum':
        return dropdown(() => String(value), (v) => { set(n.v.find((x) => String(x) === v)); },
          n.v.map((x) => [String(x), String(x)]), { rerender: true });
      case 'lit':
        if (value !== n.v) set(n.v);
        return h('span', { class: 'tree-fixed' }, String(n.v));
      case 'bool':
        return dropdown(() => String(value === true), (v) => { set(v === 'true'); }, [['true', '예'], ['false', '아니오']], {});
      case 'num':
        return h('input', {
          type: 'text', inputmode: 'decimal', value: typeof value === 'number' ? String(value) : '',
          placeholder: (n.min !== undefined ? n.min + ' 이상' : '숫자') + (n.max !== undefined ? ', ' + n.max + ' 이하' : ''),
          oninput: (e) => {
            const v = Number(e.target.value);
            if (e.target.value.trim() !== '' && Number.isFinite(v)) { set(v); touch(); }
          },
        });
      default:
        return editFree(value, set, depth);
    }
  }

  function editStruct(S, n, value, set, ctx, depth) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      value = T.defaultValue(S, n, ctx);
      set(value);
    }
    const fields = T.fieldsOf(S, n, value, ctx);
    // 블록 상태(state)는 블록에 맞는 상태 이름과 값을 내놓는다.
    if (ctx && ctx.key === 'state' && fields.fixed.length === 0 && fields.maps.length > 0) return blockStateBox(value, ctx.obj);
    // 꼭 있어야 하는 항목은 비어 있으면 채워 둔다.
    for (const f of fields.fixed) {
      if (!f.o && !(f.key in value)) value[f.key] = T.defaultValue(S, f.t, { obj: value, key: f.key, parent: ctx });
    }
    const row = (key, type, removable) => h('div', { class: 'tree-row' },
      h('div', { class: 'tree-key' }, koKey(key),
        removable
          ? h('button', { type: 'button', class: 'small danger', onclick: () => { delete value[key]; rerender(); } }, '빼기')
          : null),
      h('div', { class: 'tree-val' },
        editNode(S, type, value[key], (v) => { value[key] = v; }, { obj: value, key: key, parent: ctx }, depth + 1)));

    const rows = [];
    const known = new Set(fields.fixed.map((f) => f.key));
    for (const f of fields.fixed) if (f.key in value) rows.push(row(f.key, f.t, !!f.o));
    for (const key of Object.keys(value)) {
      if (known.has(key)) continue;
      const map = fields.maps.find((m) => T.keyFits(S, m.mk, key));
      rows.push(row(key, map ? map.t : { k: 'any' }, true));
    }

    const absent = fields.fixed.filter((f) => f.o && !(f.key in value));
    const adders = [];
    if (absent.length) {
      adders.push(dropdown(() => '', (key) => {
        if (!key) return;
        const f = absent.find((x) => x.key === key);
        value[key] = T.defaultValue(S, f.t, { obj: value, key: key, parent: ctx });
      }, [['', '+ 항목 넣기 (' + absent.length + '가지)']].concat(absent.map((f) => [f.key, koKey(f.key)])), { rerender: true }));
    }
    // 이름을 직접 정하는 항목 (예: 효과별 조건, 26.2 의 생명체 조건)
    for (const map of fields.maps) {
      const keyNode = T.resolve(S, map.mk, ctx);
      const names = keyNode.k === 'str' && keyNode.id ? (REG_LISTS[keyNode.id] || S.reg[keyNode.id]) : null;
      const add = (raw) => {
        let key = String(raw || '').trim();
        if (!key) return;
        if (keyNode.k === 'str' && keyNode.id && !key.includes(':') && !key.startsWith('#')) key = 'minecraft:' + key;
        if (key in value) return;
        value[key] = T.defaultValue(S, map.t, { obj: value, key: key, parent: ctx });
        rerender();
      };
      if (Array.isArray(names) && names.length <= 40) {
        const left = names.filter((x) => !('minecraft:' + x in value) && !(x in value));
        if (left.length) {
          adders.push(dropdown(() => '', (key) => { if (key) add(key); },
            [['', '+ 항목 넣기 (' + left.length + '가지)']].concat(left.map((x) => [x, koKey(x)])), { rerender: true }));
        }
      } else {
        const input = h('input', {
          type: 'text', placeholder: '넣을 이름' + (keyNode.id ? ' (' + keyNode.id + ')' : ''), spellcheck: 'false', autocomplete: 'off',
          onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); add(input.value); } },
        });
        adders.push(h('div', { class: 'tree-mapadd' },
          names ? withSuggestions(input, names, false) : input,
          h('button', { type: 'button', class: 'small', onclick: () => add(input.value) }, '+ 넣기')));
      }
    }
    return h('div', { class: 'tree-struct' }, rows, adders.length ? h('div', { class: 'tree-add' }, adders) : null);
  }

  function rawBody(c) {
    return [
      field('조건 json', h('textarea', {
        spellcheck: 'false',
        value: c.raw,
        oninput: (e) => { c.raw = e.target.value; touch(); },
      }), { hint: '"trigger" 와 "conditions" 를 직접 적습니다. 여기 없는 바닐라 조건을 쓸 때 사용하세요.' }),
    ];
  }

  function pluginBody(c) {
    const meta = AM.EVENTS[c.event] || {};
    const f = c.filters;
    const n = c.counting;
    const events = Object.entries(AM.EVENTS).map(([key, e]) => [key, e.label]);

    const filterMain = h('div', { class: 'grid' },
      meta.target
        ? field(meta.target + (meta.targetRequired ? ' *' : ''), text(f, 'target', {
          placeholder: c.event === 'signal' ? 'ability:skill_used' : '비우면 아무거나',
          list: meta.list,
          multi: true,
        }), { hint: '여러 개는 쉼표로 구분' })
        : null,
      meta.text ? field(meta.text, text(f, 'text', { placeholder: '비우면 아무 글이나' })) : null,
      meta.cause ? field('피해 원인', text(f, 'cause', { placeholder: 'fall, lava, fire …', list: 'causes', multi: true }), { hint: '비우면 아무 원인이나' }) : null,
      meta.value ? field('한 번의 최소 ' + meta.value, text(f, 'minValue', { placeholder: '비우면 제한 없음', number: true })) : null);

    const filterMore = h('details', { open: hasExtraFilters(f) },
      h('summary', null, '장소·시간·도구로 더 걸러내기'),
      h('div', { class: 'grid' },
        field('손에 든 아이템', text(f, 'tool', { placeholder: 'diamond_sword', list: 'items', multi: true })),
        field('월드', text(f, 'world', { placeholder: 'world, world_nether' }), { hint: '서버의 월드 폴더 이름' }),
        field('시간', select(f, 'time', [['', '상관없음'], ['day', '낮에만'], ['night', '밤에만']])),
        field('날씨', select(f, 'weather', [['', '상관없음'], ['clear', '맑을 때'], ['rain', '비 올 때'], ['thunder', '천둥 칠 때']])),
        field('게임 모드', text(f, 'gamemode', { placeholder: 'survival, adventure', list: 'gamemodes', multi: true })),
        field('최소 동시 접속자', text(f, 'onlineMin', { placeholder: '비우면 제한 없음', number: true }))),
      h('div', { style: 'margin-top:12px' }, check(f, 'useRegion', '정해진 구역 안에서만', { rerender: true })),
      f.useRegion
        ? h('div', { style: 'margin-top:8px' },
          field('구역의 두 꼭짓점 좌표', h('div', { class: 'box' },
            ['x1', 'y1', 'z1', 'x2', 'y2', 'z2'].map((k) => text(f.region, k, { placeholder: k, number: true })))))
        : null);

    const counting = h('div', { class: 'group' },
      h('h3', null, '얼마나'),
      h('div', { class: 'grid' },
        field('목표 수치 *', text(n, 'target', { number: true })),
        field('제한 시간 (초)', text(n, 'within', { placeholder: '비우면 제한 없음', number: true }),
          { hint: '이 시간 안에 쌓인 것만 셉니다.' }),
        field('날짜 단위', select(n, 'perDay', [
          ['none', '쓰지 않음'],
          ['distinct', '하루에 한 번만 셈 (누적 일수)'],
          ['consecutive', '하루에 한 번만 셈 + 하루라도 빠지면 처음부터 (연속 일수)'],
        ])),
        field('누구 기준', select(n, 'scope', [
          ['player', '각자 따로'],
          ['server_first', '서버에서 가장 먼저 채운 한 명만'],
          ['server_total', '모두의 합으로 세고 전원 달성'],
        ]))),
      h('div', { class: 'checks', style: 'margin-top:12px' },
        meta.value ? check(n, 'useValue', '횟수 대신 ' + meta.value + '을(를) 더함') : null,
        check(n, 'resetDeath', '죽으면 처음부터'),
        check(n, 'resetDamage', '피해를 받으면 처음부터'),
        check(n, 'resetQuit', '나가면 처음부터'),
        meta.sameTarget ? check(n, 'sameTarget', '같은 대상을 연속으로 (대상이 바뀌면 처음부터)') : null,
        check(c, 'showProgress', '진행 상황을 화면 아래에 표시')));

    return [
      field('무슨 일이 생기면', select(c, 'event', events, { rerender: true })),
      c.event === 'signal'
        ? h('p', { class: 'hint', style: 'margin-top:6px' },
          '다른 플러그인은 AdvancementMaker.signal(플레이어, "신호이름") 으로, 데이터팩 함수는 tag @s add advmaker.signal.신호이름 으로 보냅니다.')
        : null,
      h('div', { class: 'group' }, h('h3', null, '어떤 경우에'), filterMain, filterMore),
      counting,
      h('div', { class: 'summary', 'data-summary': c.name }),
    ];
  }

  function hasExtraFilters(f) {
    return !!(f.tool || f.world || f.time || f.weather || f.gamemode || f.onlineMin || f.useRegion);
  }

  /** 플러그인 조건을 사람 말 한 줄로. */
  function summarize(c) {
    const meta = AM.EVENTS[c.event] || {};
    const f = c.filters;
    const n = c.counting;
    const parts = [];
    if (f.time === 'day') parts.push('낮에');
    if (f.time === 'night') parts.push('밤에');
    if (f.weather) parts.push({ clear: '맑을 때', rain: '비 올 때', thunder: '천둥 칠 때' }[f.weather]);
    if (f.world) parts.push(f.world + ' 에서');
    if (f.useRegion) parts.push('정해진 구역 안에서');
    if (f.tool) parts.push(f.tool + ' 을(를) 들고');
    if (meta.target && f.target) parts.push('[' + AM.list(f.target).join(', ') + ']');
    parts.push(meta.label || c.event);

    const amount = (n.target || '1') + (meta.value && n.useValue ? ' (' + meta.value + ' 합계)' : n.perDay !== 'none' ? '일' : '회');
    let how = n.within ? n.within + '초 안에 ' + amount : amount;
    if (n.perDay === 'consecutive') how = '연속 ' + how;
    if (n.sameTarget && meta.sameTarget) how += ', 같은 대상 연속';

    const resets = [];
    if (n.resetDeath) resets.push('죽으면');
    if (n.resetDamage) resets.push('피해를 받으면');
    if (n.resetQuit) resets.push('나가면');
    const who = { server_first: ' · 서버 최초 한 명만', server_total: ' · 모두의 합' }[n.scope] || '';
    return parts.join(' ') + ' → ' + how + (resets.length ? ' (' + resets.join('·') + ' 처음부터)' : '') + who;
  }

  function renderSummaries() {
    const adv = current();
    if (!adv) return;
    document.querySelectorAll('[data-summary]').forEach((el) => {
      const c = adv.criteria.find((x) => x.name === el.getAttribute('data-summary') && x.kind === 'plugin');
      if (c) el.textContent = summarize(c);
    });
  }

  function rewardCard(adv) {
    return h('section', { class: 'card' },
      h('h2', null, '보상 (선택)'),
      h('div', { class: 'grid' },
        field('경험치', text(adv, 'rewardXp', { placeholder: '0', number: true })),
        field('실행할 함수', text(adv, 'rewardFunction', { placeholder: 'mypack:reward/first' }), { hint: '데이터팩 함수 id' }),
        field('전리품 표', text(adv, 'rewardLoot', { placeholder: 'mypack:reward/first' }), { hint: '여러 개는 쉼표로 구분' }),
        field('해금할 제작법', text(adv, 'rewardRecipes', { placeholder: 'diamond_pickaxe', list: 'items', multi: true }),
          { hint: '제작법 id. 여러 개는 쉼표로 구분' })));
  }

  function previewCard() {
    return h('section', { class: 'card' },
      h('h2', null, '만들어지는 파일'),
      h('div', { id: 'preview' }));
  }

  /** 파일 이름, 복사 버튼, 내용. */
  function codeBlock(name, code) {
    const button = h('button', {
      type: 'button', class: 'small copy',
      onclick: () => copyText(code).then(
        () => { button.textContent = '복사됨'; setTimeout(() => { button.textContent = '복사'; }, 1500); },
        () => { button.textContent = '복사 실패'; }),
    }, '복사');
    return h('div', { class: 'code-block' },
      h('div', { class: 'code-head' }, h('div', { class: 'file-name' }, name), button),
      h('pre', null, code));
  }

  function copyText(value) {
    if (navigator.clipboard && window.isSecureContext) {
      // 브라우저가 거부하면 옛 방식으로 한 번 더 해 본다.
      return navigator.clipboard.writeText(value).catch(() => legacyCopy(value));
    }
    return legacyCopy(value);
  }

  /** 파일을 직접 열었을 때(file://) 등 새 방식이 안 되는 곳을 위한 옛 방식. */
  function legacyCopy(value) {
    return new Promise((resolve, reject) => {
      const area = h('textarea', { value: value, style: 'position:fixed; top:0; left:0; opacity:0' });
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      if (ok) resolve();
      else reject(new Error('복사할 수 없습니다.'));
    });
  }

  function renderPreview() {
    const box = $('preview');
    const adv = current();
    if (!box || !adv) return;
    const project = state.project;
    const blocks = [];
    try {
      const path = 'data/' + project.namespace + '/advancement/' + adv.path + '.json';
      const versions = AM.targets(project);
      const main = JSON.stringify(AM.advancementJson(project, adv, versions[0]), null, 2);
      blocks.push(codeBlock(path, main));
      if (versions.length > 1) {
        const other = JSON.stringify(AM.advancementJson(project, adv, versions[1]), null, 2);
        if (other !== main) blocks.push(codeBlock(AM.OVERLAY_DIR + '/' + path + ' (26.2 에서는 이 파일이 대신 쓰임)', other));
      }
      const rules = adv.criteria.filter((c) => c.kind === 'plugin').map((c) => AM.ruleJson(project, adv, c));
      if (rules.length) {
        blocks.push(codeBlock(AM.LINK_FILE + ' 중 이 도전과제의 규칙 (플러그인이 읽음)', JSON.stringify(rules, null, 2)));
      }
    } catch (e) {
      blocks.length = 0;
      blocks.push(h('p', { class: 'hint' }, '아직 만들 수 없습니다: ' + e.message));
    }
    box.replaceChildren(...blocks);
  }

  // ── 동작 ─────────────────────────────────────────────────

  function addAdvancement() {
    const adv = AM.newAdvancement(state.project);
    // 고른 도전과제가 있으면 그 아래에 단다.
    if (current()) adv.parent = current().uid;
    const paths = new Set(state.project.advancements.map((a) => a.path));
    let n = state.project.advancements.length + 1;
    while (paths.has('adv_' + n)) n += 1;
    adv.path = 'adv_' + n;
    state.project.advancements.push(adv);
    state.selected = adv.uid;
    rerender();
    scrollToEditor();
  }

  function removeAdvancement(adv) {
    if (!confirm('"' + (adv.title || adv.path) + '" 도전과제를 삭제할까요?')) return;
    const all = state.project.advancements;
    // 자식들은 삭제되는 것의 부모로 옮겨 단다.
    all.forEach((a) => { if (a.parent === adv.uid) a.parent = adv.parent === '@custom' ? '' : adv.parent; });
    state.project.advancements = all.filter((a) => a !== adv);
    state.selected = state.project.advancements[0] ? state.project.advancements[0].uid : '';
    rerender();
  }

  function addCriterion(adv, kind) {
    adv.criteria.push(AM.newCriterion(kind, adv.criteria));
    rerender();
  }

  function notice(title, lines, ok) {
    const box = $('notice');
    box.hidden = false;
    box.className = 'notice' + (ok ? ' ok' : '');
    box.replaceChildren(h('strong', null, title));
    if (lines.length) box.append(h('ul', null, lines.map((line) => h('li', null, line))));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function saveFile(name, bytes, type) {
    const url = URL.createObjectURL(new Blob([bytes], { type: type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function download() {
    const found = AM.validate(state.project);
    const warnings = found.filter((p) => p.warn);
    const problems = found.filter((p) => !p.warn);
    if (problems.length) {
      notice('아래 ' + problems.length + '가지를 고친 뒤 다시 눌러 주세요.', problems.map((p) =>
        p.uid
          ? h('button', { type: 'button', onclick: () => { state.selected = p.uid; rerender(); scrollToEditor(); } }, p.text)
          : p.text));
      return;
    }
    const files = AM.buildFiles(state.project);
    const name = state.project.namespace + '.zip';
    saveFile(name, AMZip.makeZip(files), 'application/zip');
    const lines = ['월드 폴더의 datapacks 안에 ' + name + ' 을 그대로 넣고 /reload 하면 됩니다.'];
    if (AM.needsPlugin(state.project)) {
      lines.push('플러그인 조건이 들어 있습니다. 서버에 AdvancementMaker 플러그인이 있어야 그 조건이 달성됩니다.');
      lines.push('데이터팩을 바꾼 뒤에는 /advmaker reload 로 연결 규칙도 다시 불러오세요.');
    }
    if (files.some((f) => f.path.startsWith(AM.OVERLAY_DIR + '/'))) {
      lines.push('26.2 에서 모양이 달라지는 도전과제는 ' + AM.OVERLAY_DIR + ' 폴더에 그 버전용 파일을 함께 넣었습니다. 게임이 버전에 맞는 쪽을 알아서 씁니다.');
    }
    warnings.forEach((w) => lines.push('참고: ' + w.text));
    notice(name + ' 을 내려받았습니다. (파일 ' + files.length + '개)', lines, true);
  }

  function saveProject() {
    const bytes = new TextEncoder().encode(JSON.stringify(state.project, null, 2));
    saveFile(state.project.namespace + '.advmaker.json', bytes, 'application/json');
  }

  function openProject(file) {
    file.text().then((raw) => {
      state.project = normalize(JSON.parse(raw));
      state.selected = state.project.advancements[0] ? state.project.advancements[0].uid : '';
      $('notice').hidden = true;
      renderPack();
      rerender();
    }).catch((e) => notice('작업 파일을 불러오지 못했습니다.', [e.message]));
  }

  // ── 도전과제 가져오기 ──
  const TAB_KO = { story: '마인크래프트', adventure: '모험', husbandry: '농사', nether: '네더', end: '엔드' };

  function addImported(json, path, format) {
    const result = AM.importAdvancement(state.project, json, path, format);
    state.project.advancements.push(result.adv);
    state.selected = result.adv.uid;
    return result;
  }

  function importDialog() {
    const dialog = h('dialog', { class: 'dialog' });
    const status = h('p', { class: 'hint' }, '');
    const done = (count, notes) => {
      dialog.close();
      dialog.remove();
      renderPack();
      rerender();
      notice('도전과제 ' + count + '개를 가져왔습니다.', ['조건은 "전체 항목" 편집으로 들어옵니다. 원래 내용이 그대로 남아 있습니다.'].concat(notes), true);
      scrollToEditor();
    };
    const fail = (e) => { status.textContent = '가져오지 못했습니다: ' + e.message; status.className = 'hint bad-text'; };

    // 1) 바닐라 도전과제
    const version = AM.targets(state.project)[0];
    const picked = { id: '' };
    const groups = {};
    for (const [id, name] of AM.vanillaList(version)) {
      const tab = id.split('/')[0];
      (groups[tab] = groups[tab] || []).push([id, (name ? name + ' — ' : '') + id]);
    }
    const options = [['', '(고르세요)']].concat(Object.keys(groups).map((tab) => ({ group: TAB_KO[tab] || tab, options: byName(groups[tab]) })));
    const loadVanilla = () => {
      if (!picked.id) return;
      status.className = 'hint';
      status.textContent = '받는 중…';
      fetch(AM.VANILLA_SOURCE(version, picked.id))
        .then((res) => { if (!res.ok) throw new Error('받지 못했습니다 (' + res.status + '). 인터넷 연결을 확인해 주세요.'); return res.json(); })
        .then((json) => {
          const r = addImported(json, picked.id, version);
          done(1, r.notes.concat(['제목과 설명은 번역 키라서 게임 언어에 맞춰 보입니다. 바꾸려면 "표시 세부 설정"에서 글의 종류를 고치세요.']));
        })
        .catch(fail);
    };

    // 2) 붙여 넣기
    const pathInput = h('input', { type: 'text', placeholder: 'my_advancement', spellcheck: 'false', autocomplete: 'off' });
    const area = h('textarea', { spellcheck: 'false', placeholder: '{ "display": { … }, "criteria": { … } }', style: 'min-height:140px' });
    const loadPasted = () => {
      try {
        const r = addImported(JSON.parse(area.value), pathInput.value || 'imported');
        done(1, r.notes);
      } catch (e) { fail(e); }
    };

    // 3) 파일 여러 개
    const files = h('input', {
      type: 'file', accept: '.json,application/json', multiple: true, hidden: true,
      onchange: (e) => {
        const list = Array.from(e.target.files);
        Promise.all(list.map((f) => f.text().then((raw) => [f.name, JSON.parse(raw)])))
          .then((all) => {
            const notes = [];
            // 부모가 먼저 들어오도록 두 번 훑는다: 한 번 넣고, 부모 id 를 다시 잇는다.
            const added = all.map(([name, json]) => { const r = addImported(json, name); notes.push(...r.notes); return [r.adv, json]; });
            for (const [adv, json] of added) {
              const parent = state.project.advancements.find((x) => AM.advancementId(state.project, x) === json.parent);
              if (parent && parent !== adv) { adv.parent = parent.uid; adv.parentCustom = ''; }
            }
            done(added.length, notes);
          })
          .catch(fail);
      },
    });

    dialog.append(
      h('div', { class: 'row' }, h('h2', null, '도전과제 가져오기'),
        h('button', { type: 'button', class: 'small', onclick: () => { dialog.close(); dialog.remove(); } }, '닫기')),
      h('p', { class: 'hint' }, '이미 있는 도전과제를 지금 작업에 더합니다. 가져온 것은 그대로 이어서 고칠 수 있습니다.'),
      h('h3', null, '바닐라 도전과제에서 (' + version + ')'),
      h('div', { class: 'dialog-row' },
        dropdown(() => picked.id, (v) => { picked.id = v; }, options, {}),
        h('button', { type: 'button', class: 'primary', onclick: loadVanilla }, '가져오기')),
      h('p', { class: 'hint' }, '고르면 인터넷에서 그 파일을 받아 옵니다.'),
      h('h3', null, 'json 붙여 넣기'),
      field('id (영어 소문자, / 로 폴더 구분)', pathInput),
      area,
      h('div', { class: 'dialog-row' }, h('button', { type: 'button', class: 'primary', onclick: loadPasted }, '가져오기')),
      h('h3', null, '파일에서'),
      h('div', { class: 'dialog-row' },
        h('button', { type: 'button', onclick: () => files.click() }, 'json 파일 고르기 (여러 개 가능)'), files),
      status);
    document.body.append(dialog);
    dialog.showModal();
  }

  // ── 공유 링크 ──
  // 작업 전체를 주소의 # 뒤에 담는다. (# 뒤는 서버로 보내지지 않는다)
  const toBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromBase64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const pipe = (bytes, stream) => new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer().then((b) => new Uint8Array(b));

  function shareLink() {
    commitHistory();
    const raw = new TextEncoder().encode(JSON.stringify(state.project));
    const packed = typeof CompressionStream === 'function'
      ? pipe(raw, new CompressionStream('deflate-raw')).then((b) => 'z' + toBase64(b))
      : Promise.resolve('j' + toBase64(raw));
    packed.then((code) => {
      const link = location.origin + location.pathname + '#share=' + code;
      const lines = [
        '이 주소를 열면 지금 작업이 그대로 열립니다. (길이 ' + link.length + '자)',
        link.length > 6000 ? '주소가 길어서 일부 메신저에서는 잘릴 수 있습니다. 그럴 땐 "작업 저장" 파일을 보내세요.' : '주소 안에 작업이 통째로 들어 있어, 나중에 고친 내용은 반영되지 않습니다.',
      ];
      // 복사가 막힌 환경에서는 주소를 보여 주어 직접 복사하게 한다.
      const show = (title) => {
        notice(title, lines, true);
        const box = h('input', { type: 'text', readonly: true, value: link, onfocus: (e) => e.target.select() });
        $('notice').append(box);
      };
      return copyText(link).then(() => show('공유 링크를 복사했습니다.'), () => show('공유 링크를 만들었습니다. 아래 주소를 복사하세요.'));
    }).catch((e) => notice('공유 링크를 만들지 못했습니다.', [e.message]));
  }

  function openShared() {
    const match = /^#share=([zj])([A-Za-z0-9_-]+)$/.exec(location.hash);
    if (!match) return;
    const bytes = fromBase64(match[2]);
    const text0 = match[1] === 'z' ? pipe(bytes, new DecompressionStream('deflate-raw')) : Promise.resolve(bytes);
    text0.then((b) => {
      const project = normalize(JSON.parse(new TextDecoder().decode(b)));
      window.history.replaceState(null, '', location.pathname + location.search);
      const mine = state.project.advancements.length > 0 && JSON.stringify(state.project) !== JSON.stringify(AM.newProject());
      if (mine && JSON.stringify(project) !== JSON.stringify(state.project)
        && !confirm('공유받은 작업을 열까요? 지금 작업은 "되돌리기"로 다시 불러올 수 있습니다.')) return;
      state.project = project;
      state.selected = project.advancements[0] ? project.advancements[0].uid : '';
      renderPack();
      rerender();
      notice('공유받은 작업을 열었습니다.', [], true);
    }).catch(() => notice('공유 링크를 읽지 못했습니다.', ['주소가 잘렸을 수 있습니다.']));
  }

  // ── 시작 ─────────────────────────────────────────────────

  $('btn-add').addEventListener('click', addAdvancement);
  $('btn-download').addEventListener('click', download);
  $('btn-save').addEventListener('click', saveProject);
  $('btn-import').addEventListener('click', importDialog);
  $('btn-share').addEventListener('click', shareLink);
  $('btn-undo').addEventListener('click', () => stepHistory(true));
  $('btn-redo').addEventListener('click', () => stepHistory(false));
  // 글을 적는 칸 안에서는 브라우저의 되돌리기가 먼저다.
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    const el = document.activeElement;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
    e.preventDefault();
    stepHistory(key === 'z' && !e.shiftKey);
  });
  $('btn-open').addEventListener('click', () => $('file-open').click());
  $('file-open').addEventListener('change', (e) => {
    if (e.target.files[0]) openProject(e.target.files[0]);
    e.target.value = '';
  });
  $('btn-new').addEventListener('click', () => {
    if (state.project.advancements.length && !confirm('지금 작업을 지우고 새로 시작할까요? (필요하면 먼저 "작업 저장"을 누르세요)')) return;
    state.project = AM.newProject();
    state.selected = '';
    $('notice').hidden = true;
    renderPack();
    rerender();
  });

  // 웹 주소로 열었을 때만: 인터넷 없이도 열리도록 파일을 보관해 둔다. (파일을 직접 연 경우에는 쓸 수 없다)
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => { /* 못 써도 생성기는 그대로 동작한다 */ });
  }

  history.last = JSON.stringify(state.project);
  renderPack();
  renderList();
  renderEditor();
  showHistoryButtons();
  openShared();
})();
