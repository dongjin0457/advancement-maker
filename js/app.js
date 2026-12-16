// 도전과제 생성기의 화면부. 계산은 model.js(AM), 압축은 zip.js(AMZip)가 맡는다.
(function () {
  'use strict';

  const STORE_KEY = 'advmaker.project';
  const state = { project: load(), selected: '' };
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
    return opts.list ? withSuggestions(input, opts.list, !!opts.multi) : input;
  }

  // ── 추천 목록 ────────────────────────────────────────────

  /** ids.js 에 없는 짧은 목록들. */
  const SMALL_LISTS = {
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
    if (name !== 'items' && name !== 'blocks' && name !== 'entities') return '';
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
  function withSuggestions(input, list, multi) {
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
      box.append(...next.map((v) => h('li', { role: 'option', onclick: () => choose(v) }, iconImg(list, v), v)));
    }

    const lastPart = () => (multi ? input.value.split(',').pop() : input.value);
    const query = () => lastPart().trim().toLowerCase().replace(/^#/, '').replace(/^minecraft:/, '');

    function close() {
      box.hidden = true;
      active = -1;
    }

    function choose(value) {
      if (multi) {
        const parts = input.value.split(',');
        parts[parts.length - 1] = (parts.length > 1 ? ' ' : '') + value;
        input.value = parts.join(',');
      } else {
        input.value = value;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      close();
    }

    function open(showAll) {
      const all = suggestionList(list);
      const q = showAll ? '' : query();
      const starts = all.filter((v) => v.startsWith(q));
      const contains = q ? all.filter((v) => !v.startsWith(q) && v.includes(q)) : [];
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
    input.addEventListener('input', () => open(false));
    input.addEventListener('blur', close);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return close();
      if (e.key === 'Tab' && !e.shiftKey && !box.hidden) {
        // 아무것도 치지 않았거나 이미 완성된 글이면 평소처럼 다음 칸으로 넘어간다.
        const typed = query();
        const pick = active >= 0 ? box.querySelectorAll('li[role="option"]')[active].textContent : found[0];
        if (typed && pick && pick !== typed) {
          e.preventDefault();
          choose(pick);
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
        choose(box.querySelectorAll('li[role="option"]')[active].textContent);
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

  function save() {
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
          h('span', { class: 'name' }, adv.title || adv.path),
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
        check(adv, 'hidden', '달성 전까지 숨기기')));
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
            () => (adv.requireAll ? 'all' : 'any'),
            (value) => { adv.requireAll = value === 'all'; },
            [['all', '모두 채워야 달성'], ['any', '하나만 채워도 달성']], {})))
        : null,
      adv.criteria.map((c) => criterionBox(adv, c)));
  }

  function criterionBox(adv, c) {
    const kinds = [
      ['vanilla', '기본 조건 (플러그인 없이 동작)'],
      ['plugin', '플러그인 조건'],
      ['raw', '직접 입력 (json)'],
    ];
    let body;
    if (c.kind === 'plugin') body = pluginBody(c);
    else if (c.kind === 'raw') body = rawBody(c);
    else body = vanillaBody(c);

    return h('div', { class: 'criterion ' + c.kind },
      h('div', { class: 'criterion-head' },
        field('조건 이름', text(c, 'name')),
        field('종류', select(c, 'kind', kinds, { rerender: true })),
        h('button', {
          type: 'button', class: 'small danger',
          onclick: () => { adv.criteria = adv.criteria.filter((x) => x !== c); rerender(); },
        }, '삭제')),
      body);
  }

  function vanillaBody(c) {
    const preset = AM.PRESETS[c.preset] || AM.PRESETS.have_item;
    return [
      field('무엇을 하면', select(c, 'preset', AM.presetGroups(), { rerender: true }),
        { hint: '바닐라 트리거: minecraft:' + preset.trigger }),
      preset.fields.length
        ? h('div', { class: 'grid', style: 'margin-top:12px' }, preset.fields.map((f) => presetField(c, f)))
        : null,
      extrasBlock(c),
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
        h('div', { class: 'grid' },
          targets.length > 1 ? field('어느 것에', select(ex, 'on', targets)) : null,
          x.fields.map((f) => presetField(ex, f))));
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

  function presetField(c, f) {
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
    const hint = f.type === 'ids' ? '여러 개는 쉼표로 구분. 태그는 # 을 붙입니다.' : undefined;
    // 통계의 대상은 통계 종류에 따라 추천 목록이 달라진다.
    const list = f.list === 'stat' ? () => statList(c.fields.statType) : f.list;
    return field(label, text(c.fields, f.key, {
      placeholder: f.placeholder, number: f.type === 'number', list: list, multi: f.type === 'ids',
    }), { hint: hint });
  }

  function statList(statType) {
    if (statType === 'killed' || statType === 'killed_by') return 'entities';
    if (statType === 'mined') return 'blocks';
    return statType === 'custom' ? '' : 'items';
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
        field('전리품 표', text(adv, 'rewardLoot', { placeholder: 'mypack:reward/first' }), { hint: '여러 개는 쉼표로 구분' })));
  }

  function previewCard() {
    return h('section', { class: 'card' },
      h('h2', null, '만들어지는 파일'),
      h('div', { id: 'preview' }));
  }

  function renderPreview() {
    const box = $('preview');
    const adv = current();
    if (!box || !adv) return;
    const project = state.project;
    const blocks = [];
    try {
      blocks.push(h('div', { class: 'file-name' }, 'data/' + project.namespace + '/advancement/' + adv.path + '.json'));
      blocks.push(h('pre', null, JSON.stringify(AM.advancementJson(project, adv), null, 2)));
      const rules = adv.criteria.filter((c) => c.kind === 'plugin').map((c) => AM.ruleJson(project, adv, c));
      if (rules.length) {
        blocks.push(h('div', { class: 'file-name' }, AM.LINK_FILE + ' 중 이 도전과제의 규칙 (플러그인이 읽음)'));
        blocks.push(h('pre', null, JSON.stringify(rules, null, 2)));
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
    box.replaceChildren(
      h('strong', null, title),
      lines.length ? h('ul', null, lines.map((line) => h('li', null, line))) : null);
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
    const problems = AM.validate(state.project);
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

  // ── 시작 ─────────────────────────────────────────────────

  $('btn-add').addEventListener('click', addAdvancement);
  $('btn-download').addEventListener('click', download);
  $('btn-save').addEventListener('click', saveProject);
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

  renderPack();
  renderList();
  renderEditor();
})();
