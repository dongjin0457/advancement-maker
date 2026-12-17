// 도전과제 생성기의 계산부: 화면과 상관없이 "입력한 내용 → 데이터팩 파일"을 만든다.
// 브라우저에서는 전역 AM 으로, 테스트(node)에서는 require 로 쓴다.
(function (root) {
  'use strict';

  /** 지원하는 마인크래프트 버전과 그 데이터팩 형식 번호. 오래된 것부터 적는다. */
  const VERSIONS = {
    '1.21.11': { label: '1.21.11', format: [94, 1] },
    '26.2': { label: '26.2', format: [107, 1] },
  };
  /** 버전 선택지. both 는 두 버전에서 모두 쓸 수 있는 팩을 만든다. */
  const VERSION_OPTIONS = [
    ['both', '1.21.11 과 26.2 둘 다'],
    ['1.21.11', '1.21.11 만'],
    ['26.2', '26.2 만'],
  ];
  /** 연결 파일 형식 번호. docs/FORMAT.md 참고. */
  const LINK_FORMAT = 1;
  const LINK_FILE = 'advancement_maker.json';

  // ── 선택지 정의 ──────────────────────────────────────────

  // 바닐라 조건 정의와 값 다듬기 도구는 presets.js 에 있다.
  const presets = typeof module !== 'undefined' && module.exports ? require('./presets.js') : root.AMPresets;
  const { PRESETS, id, list, num, clean } = presets;
  // 게임의 json 규격으로 검사하고, 버전에 맞는 모양으로 바꾸는 도구.
  const tools = typeof module !== 'undefined' && module.exports ? require('./schema-tools.js') : root.AMSchemaTools;
  /** 글 색으로 쓸 수 있는 이름들. */
  const COLORS = [
    ['', '기본'], ['white', '흰색'], ['yellow', '노랑'], ['gold', '금색'], ['green', '연두'], ['dark_green', '초록'],
    ['aqua', '하늘'], ['dark_aqua', '청록'], ['blue', '파랑'], ['dark_blue', '남색'], ['light_purple', '분홍'],
    ['dark_purple', '보라'], ['red', '빨강'], ['dark_red', '진빨강'], ['gray', '회색'], ['dark_gray', '진회색'], ['black', '검정'],
  ];
  const OLD = '1.21.11';
  const NEW = '26.2';
  /** 두 버전을 함께 지원할 때 26.2 전용 파일을 두는 폴더. */
  const OVERLAY_DIR = 'v26_2';

  /** 이 팩이 만들어야 하는 버전들. 첫 번째가 기본이다. */
  function targets(project) {
    if (project.version === NEW) return [NEW];
    if (project.version === OLD) return [OLD];
    return [OLD, NEW];
  }

  const rootOf = (version, name) => ({ k: 'ref', n: tools.of(version).roots[name] });

  /** 플러그인이 지켜보는 사건들. target 은 "대상" 입력칸의 이름, value 는 값의 뜻. */
  const EVENTS = {
    kill: { label: '생명체를 처치함', target: '처치할 종류', list: 'entities', sameTarget: true },
    assist: { label: '처치를 도움 (10초 안에 피해를 줌)', target: '처치당한 종류', list: 'entities', sameTarget: true },
    damage_dealt: { label: '피해를 줌', target: '맞는 종류', list: 'entities', value: '피해량', sameTarget: true },
    damage_taken: { label: '피해를 받음', target: '때린 종류', list: 'entities', value: '피해량', cause: true },
    death: { label: '사망함', target: '죽인 종류', list: 'entities', cause: true },
    heal: { label: '체력을 회복함', value: '회복량' },
    block_break: { label: '블록을 캠', target: '블록', list: 'blocks' },
    block_place: { label: '블록을 설치함', target: '블록', list: 'blocks' },
    item_pickup: { label: '아이템을 주움', target: '아이템', list: 'items', value: '개수' },
    item_craft: { label: '아이템을 만듦', target: '아이템', list: 'items', value: '개수' },
    item_consume: { label: '아이템을 먹거나 마심', target: '아이템', list: 'items' },
    item_give: { label: '다른 플레이어에게 아이템을 건넴', target: '아이템', list: 'items', value: '개수', sameTarget: true },
    move: { label: '이동함', target: '이동 방식', list: 'moves', value: '거리(블록)' },
    join: { label: '접속함 (출석)', perDay: true },
    playtime: { label: '접속해 있음 (1분마다)' },
    chat: { label: '채팅을 입력함', text: '들어 있어야 할 글자' },
    command: { label: '명령어를 입력함', target: '명령어 이름 (슬래시 제외)', text: '들어 있어야 할 글자' },
    signal: { label: '외부 신호 (다른 플러그인·데이터팩 함수)', target: '신호 이름', value: '보낸 값', targetRequired: true, sameTarget: false },
  };

  const BACKGROUNDS = [
    ['minecraft:gui/advancements/backgrounds/stone', '돌'],
    ['minecraft:gui/advancements/backgrounds/adventure', '모험'],
    ['minecraft:gui/advancements/backgrounds/husbandry', '농사'],
    ['minecraft:gui/advancements/backgrounds/nether', '네더'],
    ['minecraft:gui/advancements/backgrounds/end', '엔드'],
  ];

  // ── 새 항목 만들기 ───────────────────────────────────────

  let counter = 0;
  function uid() {
    counter += 1;
    return 'a' + Date.now().toString(36) + counter.toString(36);
  }

  function newProject() {
    return { format: 1, version: 'both', namespace: 'mypack', description: '내 도전과제 팩', advancements: [] };
  }

  function newAdvancement(project) {
    const n = project.advancements.length + 1;
    const first = project.advancements[0];
    return {
      uid: uid(),
      path: 'adv_' + n,
      title: '새 도전과제',
      description: '',
      icon: 'minecraft:diamond',
      frame: 'task',
      parent: first ? first.uid : '',
      parentCustom: '',
      background: BACKGROUNDS[0][0],
      showToast: true,
      announce: true,
      hidden: false,
      requireAll: true,
      rewardXp: '',
      rewardFunction: '',
      rewardLoot: '',
      rewardRecipes: '',
      // 아이콘 세부: 개수, 구성 요소(마법 부여 광택 등)
      iconCount: '',
      iconComponents: {},
      // 글 꾸밈: 색(이름 또는 #rrggbb), 굵게·기울임·밑줄
      titleStyle: blankStyle(),
      descStyle: blankStyle(),
      // 글의 종류: text(적은 글 그대로) / translate(번역 키). 뒤에 이어 붙이는 조각들: [{ kind, text, style }]
      titleKind: 'text',
      descKind: 'text',
      titleExtra: [],
      descExtra: [],
      // 화면에 보이지 않는 도전과제 (표시 항목 없이 만든다)
      noDisplay: false,
      // 조건 묶기: all(모두) / any(하나만) / custom(직접 묶기). 비어 있으면 requireAll 을 따른다.
      requireMode: '',
      requireGroups: [],
      telemetry: false,
      criteria: [newCriterion('vanilla', [])],
    };
  }

  function newCriterion(kind, existing) {
    let n = existing.length + 1;
    const names = new Set(existing.map((c) => c.name));
    while (names.has('c' + n)) n += 1;
    return {
      name: 'c' + n,
      kind: kind,
      preset: 'have_item',
      fields: {},
      event: 'kill',
      filters: {
        target: '', tool: '', world: '', useRegion: false,
        region: { x1: '', y1: '', z1: '', x2: '', y2: '', z2: '' },
        time: '', weather: '', gamemode: '', cause: '', text: '', minValue: '', onlineMin: '',
      },
      counting: {
        target: '1', useValue: false, within: '',
        resetDeath: false, resetDamage: false, resetQuit: false,
        sameTarget: false, perDay: 'none', scope: 'player',
      },
      showProgress: true,
      extras: [],
      // 전체 항목 편집: 조건 json 그대로. fullFormat 은 그 json 이 어느 버전 모양인지.
      full: { trigger: 'minecraft:impossible' },
      fullFormat: OLD,
      extra: '',
      raw: '{\n  "trigger": "minecraft:impossible"\n}',
    };
  }

  // ── 만들기 ───────────────────────────────────────────────

  function advancementId(project, adv) {
    return project.namespace + ':' + adv.path;
  }

  function parentId(project, adv) {
    if (adv.parent === '@custom') {
      const s = String(adv.parentCustom || '').trim().toLowerCase();
      return s ? (s.includes(':') ? s : 'minecraft:' + s) : '';
    }
    const p = project.advancements.find((a) => a.uid === adv.parent);
    return p ? advancementId(project, p) : '';
  }

  /** 조건 하나의 json. 플러그인 조건은 "스스로는 달성 안 됨"으로 둔다. */
  function criterionJson(c, version) {
    if (c.kind === 'plugin') return { trigger: 'minecraft:impossible' };
    if (c.kind === 'raw') return JSON.parse(c.raw);
    let json;
    let format = OLD;
    if (c.kind === 'full') {
      json = JSON.parse(JSON.stringify(c.full || { trigger: 'minecraft:impossible' }));
      format = c.fullFormat || OLD;
    } else json = vanillaJson(c);
    // 26.2 는 생명체 조건 등의 모양이 달라서 바꿔 준다.
    if (version === NEW && format === OLD) json = tools.toNewer(tools.of(OLD), rootOf(OLD, 'criterion'), json);
    return json;
  }

  /** 기본 조건의 json (1.21.11 모양). */
  function vanillaJson(c) {
    const preset = PRESETS[c.preset];
    const out = preset.build(c.fields || {});
    // 화면에서 고른 추가 조건을 알맞은 자리에 붙인다.
    presets.applyExtras(c.preset, out, c.extras);
    // 입력칸으로 못 적는 세부 조건은 json 으로 받아 덧붙인다.
    const extra = String(c.extra || '').trim();
    if (extra) out.conditions = merge(out.conditions || {}, JSON.parse(extra));
    return out;
  }

  /** b 의 내용을 a 에 겹쳐 넣는다. 양쪽 다 묶음(객체)이면 안쪽까지 합친다. */
  function merge(a, b) {
    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    const out = Object.assign({}, a);
    for (const [k, v] of Object.entries(b)) out[k] = isObj(out[k]) && isObj(v) ? merge(out[k], v) : v;
    return out;
  }

  // ── #태그 ───────────────────────────────────────────────
  // "#이름" 은 여러 종류를 한꺼번에 가리키는 태그다. 받는 칸과 못 받는 칸이 있어 규격에서 확인한다.

  const tagCache = {};

  /** 값이 처음 나오는 자리를 찾는다. */
  function findPath(value, wanted, path) {
    path = path || [];
    if (value === wanted) return path;
    if (value === null || typeof value !== 'object') return null;
    for (const [k, v] of Array.isArray(value) ? value.entries() : Object.entries(value)) {
      const found = findPath(v, wanted, path.concat([k]));
      if (found) return found;
    }
    return null;
  }

  /** 표시용 값을 넣어 조건을 만들어 보고, 그 값이 들어간 자리가 태그를 받는지 규격에서 본다. */
  function probeTags(cacheKey, build) {
    if (cacheKey in tagCache) return tagCache[cacheKey];
    let registry = '';
    try {
      const mark = 'zz_tag_probe';
      const json = build(mark);
      const path = findPath(json, 'minecraft:' + mark);
      const node = path ? tools.typeAt(tools.of(OLD), rootOf(OLD, 'criterion'), json, path) : null;
      if (node && node.k === 'str' && node.tags && node.id) registry = node.id;
    } catch (e) {
      registry = '';
    }
    tagCache[cacheKey] = registry;
    return registry;
  }

  const takesIds = (f) => f.type === 'ids' || f.type === 'id';

  /** 기본 조건의 입력칸이 #태그를 받으면 그 종류(예: 'entity_type'), 아니면 빈 글. */
  function fieldTags(presetKey, f) {
    if (!takesIds(f) || !PRESETS[presetKey]) return '';
    return probeTags('p|' + presetKey + '|' + f.key, (mark) => PRESETS[presetKey].build({ [f.key]: mark }));
  }

  /** 추가 조건의 입력칸이 #태그를 받는지. */
  function extraFieldTags(presetKey, ex, f) {
    if (!takesIds(f) || !PRESETS[presetKey]) return '';
    return probeTags('x|' + presetKey + '|' + ex.type + '|' + (ex.on || '') + '|' + f.key, (mark) => {
      const out = PRESETS[presetKey].build({});
      presets.applyExtras(presetKey, out, [{ type: ex.type, on: ex.on, fields: { [f.key]: mark } }]);
      return out;
    });
  }

  /** 그 종류의 태그 이름들. 두 버전을 함께 지원하면 양쪽에 다 있는 것만. */
  function tagNames(project, registry) {
    const lists = targets(project).map((v) => (tools.of(v).tags || {})[registry] || []);
    return lists[0].filter((name) => lists.every((l) => l.includes(name)));
  }

  const hasTag = (v) => list(v).some((x) => x.startsWith('#'));

  // ── 없는 이름 찾기 ──
  // 게임에 없는 블록·아이템 이름이 하나라도 있으면 게임이 그 도전과제 파일을 통째로 읽지 못한다.
  const idData = typeof module !== 'undefined' && module.exports ? require('./ids.js') : root.AMIds;

  /** 입력칸에 적힌 이름 중 게임에 없는 것마다 알릴 말을 만든다. 다른 팩의 이름(minecraft: 가 아닌 것)은 보지 않는다. */
  function unknownNames(project, field, value, tagRegistry) {
    if (!takesIds(field) || typeof field.list !== 'string') return [];
    const versions = targets(project);
    const lists = versions.map((v) => ((idData || {})[v] || {})[field.list]);
    if (lists.some((l) => !Array.isArray(l))) return [];
    const tags = tagRegistry ? tagNames(project, tagRegistry) : [];
    const out = [];
    for (const raw of list(value)) {
      const isTag = raw.startsWith('#');
      const name = raw.replace(/^#/, '');
      if (name.includes(':') && !name.startsWith('minecraft:')) continue;
      const short = name.replace(/^minecraft:/, '');
      if (isTag) {
        if (!tagRegistry || tags.includes(short)) continue;
        const near = tags.filter((t) => t.includes(short)).slice(0, 5).map((t) => '#' + t);
        out.push('"#' + short + '" 이라는 태그는 없습니다.' + (near.length ? ' 비슷한 것: ' + near.join(', ') : ''));
        continue;
      }
      if (lists.every((l) => l.includes(short))) continue;
      // 여러 종류를 한꺼번에 가리키는 태그가 있으면 먼저 권한다. (예: bed → #beds)
      const near = tags.filter((t) => t.includes(short)).slice(0, 2).map((t) => '#' + t + ' (전부)')
        .concat(lists[0].filter((x) => lists.every((l) => l.includes(x)) && x.includes(short)).slice(0, 6));
      out.push('"' + short + '" 은(는) ' + (lists.some((l) => l.includes(short)) ? '고른 버전 모두에 있는 이름이 아닙니다.' : '게임에 없는 이름입니다.')
        + (near.length ? ' 비슷한 것: ' + near.join(', ') : ''));
    }
    return out;
  }

  // ── 세부 상태(NBT) ──
  const nbtData = typeof module !== 'undefined' && module.exports ? require('./nbt.js') : root.AMNbt;

  /** 추가 조건이 붙는 생명체의 종류들. 정하지 않았으면 빈 목록, 플레이어면 ['player']. */
  function extraEntityIds(c, ex) {
    const x = presets.EXTRAS[ex.type];
    const preset = PRESETS[c.preset];
    if (!x || !preset) return [];
    if (x.slot === 'player') return ['player'];
    const slots = presets.slotsOf(preset).entity || [];
    const on = slots.some(([path]) => path === ex.on) ? ex.on : (slots[0] || [])[0];
    const f = preset.fields.find((y) => (y.at || y.key) === on);
    return f ? list(c.fields[f.key]).filter((v) => !v.startsWith('#')).map((v) => v.replace(/^minecraft:/, '')) : [];
  }

  /**
   * 그 생명체들에 쓸 수 있는 상태 [{ name, kind }]. 종류가 여럿이면 어느 하나에라도 있는 것,
   * 종류를 정하지 않았으면 모든 생명체의 것을 전부. 두 버전을 함께 지원하면 양쪽에 다 있는 것만.
   */
  function nbtStates(project, ids) {
    const per = targets(project).map((v) => {
      const d = (nbtData || {})[v] || { fields: [], entity: {} };
      const known = ids.filter((id) => d.entity[id]);
      const sets = (known.length ? known : Object.keys(d.entity).filter((id) => id !== 'player')).map((id) => d.entity[id]);
      return Array.from(new Set(sets.flat())).map((i) => d.fields[i]);
    });
    const key = (f) => JSON.stringify(f);
    const seen = new Set(); // 같은 이름이 생명체마다 종류가 다르면 처음 것만
    return per[0].filter((f) => per.every((l) => l.some((g) => key(g) === key(f))))
      .filter((f) => !seen.has(f[0]) && seen.add(f[0]))
      .map(([name, kind]) => ({ name: name, kind: kind }))
      .sort((x, y) => x.name.localeCompare(y.name));
  }

  // ── 글 (제목·설명) ──
  const STYLE_FLAGS = ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'];
  const TEXT_KEYS = new Set(['text', 'translate', 'type', 'color', 'font', 'extra'].concat(STYLE_FLAGS));

  function blankStyle() {
    return { color: '', bold: false, italic: false, underlined: false, strikethrough: false, obfuscated: false, font: '' };
  }

  /** 조각 하나를 글 묶음으로. */
  function piece(kind, value, style) {
    const s = style || {};
    const out = kind === 'translate' ? { translate: value || '' } : { text: value || '' };
    const color = String(s.color || '').trim();
    if (color) out.color = color;
    for (const flag of STYLE_FLAGS) if (s[flag]) out[flag] = true;
    const font = String(s.font || '').trim();
    if (font) out.font = id(font);
    return out;
  }

  /** 꾸밈도 이어 붙인 조각도 없으면 글 그대로, 있으면 묶음으로. */
  function styled(textValue, style, kind, extra) {
    const out = piece(kind, textValue, style);
    const more = (extra || []).filter((p) => p && String(p.text || '') !== '').map((p) => piece(p.kind, p.text, p.style));
    if (more.length) out.extra = more;
    return Object.keys(out).length === 1 && 'text' in out ? out.text : out;
  }

  /** 글 묶음을 화면의 칸으로 되돌린다. 우리 칸으로 나타낼 수 없는 것이 섞여 있으면 null. */
  function readText(value) {
    const one = (v, top) => {
      if (typeof v === 'string') return { kind: 'text', text: v, style: blankStyle(), extra: [] };
      if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
      if (Object.keys(v).some((k) => !TEXT_KEYS.has(k))) return null;
      if ('text' in v === 'translate' in v) return null;
      if (v.type && v.type !== ('translate' in v ? 'translatable' : 'text')) return null;
      const style = blankStyle();
      if (typeof v.color === 'string') style.color = v.color;
      for (const flag of STYLE_FLAGS) style[flag] = v[flag] === true;
      if (typeof v.font === 'string') style.font = v.font;
      const extra = [];
      if ('extra' in v) {
        if (!top || !Array.isArray(v.extra)) return null;
        for (const e of v.extra) {
          const p = one(e, false);
          if (!p) return null;
          extra.push({ kind: p.kind, text: p.text, style: p.style });
        }
      }
      return { kind: 'translate' in v ? 'translate' : 'text', text: String('translate' in v ? v.translate : v.text), style: style, extra: extra };
    };
    // [첫 조각, 나머지…] 는 첫 조각에 나머지를 이어 붙인 것과 같다.
    if (Array.isArray(value)) {
      if (value.length === 0) return null;
      const first = one(value[0], true);
      if (!first) return null;
      for (const e of value.slice(1)) {
        const p = one(e, false);
        if (!p) return null;
        first.extra.push({ kind: p.kind, text: p.text, style: p.style });
      }
      return first;
    }
    return one(value, true);
  }

  /** 제목(which: 'title') 이나 설명('desc') 의 json. 가져온 글을 그대로 쓰는 중이면 그것을 돌려준다. */
  function textJson(adv, which) {
    const raw = adv[which + 'Raw'];
    if (raw !== undefined && raw !== null && raw !== '') return raw;
    return styled(adv[which === 'title' ? 'title' : 'description'], adv[which + 'Style'], adv[which + 'Kind'], adv[which + 'Extra']);
  }

  function requireMode(adv) {
    return adv.requireMode || (adv.requireAll === false ? 'any' : 'all');
  }

  /** 직접 묶은 조건들. 지워진 조건 이름과 빈 묶음은 뺀다. */
  function requireGroups(adv) {
    const names = new Set(adv.criteria.map((c) => c.name));
    return (adv.requireGroups || []).map((g) => g.filter((n) => names.has(n))).filter((g) => g.length);
  }

  function advancementJson(project, adv, version) {
    version = version || targets(project)[0];
    const parent = parentId(project, adv);
    const out = {};
    if (parent) out.parent = parent;
    if (!adv.noDisplay) out.display = clean({
      icon: clean({
        id: id(adv.icon) || 'minecraft:stone',
        count: num(adv.iconCount) > 1 ? num(adv.iconCount) : undefined,
        components: adv.iconComponents && Object.keys(adv.iconComponents).length ? adv.iconComponents : undefined,
      }),
      title: textJson(adv, 'title'),
      description: textJson(adv, 'desc'),
      frame: adv.frame,
      background: parent ? undefined : adv.background,
      show_toast: adv.showToast,
      announce_to_chat: adv.announce,
      hidden: adv.hidden,
    });
    // 설명은 비어 있어도 항목 자체는 있어야 한다.
    if (out.display && out.display.description === undefined) out.display.description = '';

    out.criteria = {};
    for (const c of adv.criteria) out.criteria[c.name] = criterionJson(c, version);
    const mode = requireMode(adv);
    if (mode === 'any' && adv.criteria.length > 1) out.requirements = [adv.criteria.map((c) => c.name)];
    if (mode === 'custom') out.requirements = requireGroups(adv);

    const rewards = clean({
      experience: num(adv.rewardXp) || undefined,
      function: adv.rewardFunction ? adv.rewardFunction.trim() : undefined,
      loot: list(adv.rewardLoot).length ? list(adv.rewardLoot) : undefined,
      recipes: list(adv.rewardRecipes).length ? list(adv.rewardRecipes).map(id) : undefined,
    });
    if (Object.keys(rewards).length) out.rewards = rewards;
    if (adv.telemetry) out.sends_telemetry_event = true;
    return out;
  }

  /** 플러그인 조건 하나 → 연결 규칙. */
  function ruleJson(project, adv, c) {
    const f = c.filters;
    const n = c.counting;
    const meta = EVENTS[c.event] || {};
    const r = f.region;
    const hasRegion = f.useRegion && ['x1', 'y1', 'z1', 'x2', 'y2', 'z2'].every((k) => num(r[k]) !== undefined);
    const filters = clean({
      target: meta.target && list(f.target).length ? list(f.target) : undefined,
      tool: list(f.tool).length ? list(f.tool) : undefined,
      world: list(f.world).length ? list(f.world) : undefined,
      region: hasRegion
        ? { min: [num(r.x1), num(r.y1), num(r.z1)], max: [num(r.x2), num(r.y2), num(r.z2)] }
        : undefined,
      time: f.time || undefined,
      weather: f.weather || undefined,
      gamemode: list(f.gamemode).length ? list(f.gamemode) : undefined,
      cause: meta.cause && list(f.cause).length ? list(f.cause) : undefined,
      text: meta.text && f.text ? f.text : undefined,
      min_value: meta.value ? num(f.minValue) : undefined,
      online_min: num(f.onlineMin),
    });
    const resetOn = [];
    if (n.resetDeath) resetOn.push('death');
    if (n.resetDamage) resetOn.push('damage_taken');
    if (n.resetQuit) resetOn.push('quit');
    const counting = clean({
      target: num(n.target) === undefined ? 1 : num(n.target),
      use_value: meta.value && n.useValue ? true : undefined,
      within_seconds: num(n.within),
      reset_on: resetOn.length ? resetOn : undefined,
      same_target: n.sameTarget ? true : undefined,
      per_day: n.perDay && n.perDay !== 'none' ? n.perDay : undefined,
      scope: n.scope && n.scope !== 'player' ? n.scope : undefined,
    });
    const rule = { advancement: advancementId(project, adv), criterion: c.name, event: c.event };
    if (Object.keys(filters).length) rule.filters = filters;
    rule.counting = counting;
    if (c.showProgress) rule.show_progress = true;
    return rule;
  }

  function linksJson(project) {
    const rules = [];
    for (const adv of project.advancements) {
      for (const c of adv.criteria) if (c.kind === 'plugin') rules.push(ruleJson(project, adv, c));
    }
    return { format: LINK_FORMAT, rules: rules };
  }

  /** 고른 버전에 맞는 형식 번호 범위. { min, max } */
  function formatRange(project) {
    const keys = Object.keys(VERSIONS);
    const one = VERSIONS[project.version];
    if (one) return { min: one.format, max: one.format };
    // 둘 다: 가장 오래된 버전부터 가장 새 버전까지
    return { min: VERSIONS[keys[0]].format, max: VERSIONS[keys[keys.length - 1]].format };
  }

  function packMeta(project, withOverlay) {
    const range = formatRange(project);
    const out = {
      pack: {
        description: project.description || '',
        min_format: range.min,
        max_format: range.max,
      },
    };
    // 26.2 에서만 읽히는 폴더. 같은 이름의 파일이 있으면 그 버전에서는 이쪽이 쓰인다.
    if (withOverlay) {
      out.overlays = { entries: [{ directory: OVERLAY_DIR, min_format: VERSIONS[NEW].format, max_format: VERSIONS[NEW].format }] };
    }
    return out;
  }

  /** 데이터팩에 들어갈 파일 전부. [{ path, text }] */
  function buildFiles(project) {
    const pretty = (o) => JSON.stringify(o, null, 2) + '\n';
    const versions = targets(project);
    const files = [];
    const overlay = [];
    for (const adv of project.advancements) {
      const path = 'data/' + project.namespace + '/advancement/' + adv.path + '.json';
      const text = pretty(advancementJson(project, adv, versions[0]));
      files.push({ path: path, text: text });
      // 두 버전을 함께 지원할 때, 26.2 에서 모양이 달라지는 파일만 따로 한 벌 더 넣는다.
      if (versions.length > 1) {
        const other = pretty(advancementJson(project, adv, versions[1]));
        if (other !== text) overlay.push({ path: OVERLAY_DIR + '/' + path, text: other });
      }
    }
    files.unshift({ path: 'pack.mcmeta', text: pretty(packMeta(project, overlay.length > 0)) });
    files.push(...overlay);
    const links = linksJson(project);
    if (links.rules.length) files.push({ path: LINK_FILE, text: pretty(links) });
    return files;
  }

  // ── 검사 ─────────────────────────────────────────────────

  /** 내려받기 전에 고쳐야 할 것들. [{ uid, text }] (uid 가 없으면 팩 전체 문제) */
  function validate(project) {
    const problems = [];
    const add = (adv, text) => problems.push({ uid: adv ? adv.uid : '', text: (adv ? '[' + (adv.title || adv.path) + '] ' : '') + text });

    if (!/^[a-z0-9_.-]+$/.test(project.namespace || '')) {
      add(null, '이름공간은 영어 소문자, 숫자, _ . - 만 쓸 수 있습니다.');
    }
    if (project.advancements.length === 0) add(null, '도전과제가 하나도 없습니다.');

    const paths = new Set();
    for (const adv of project.advancements) {
      if (!/^[a-z0-9_.\/-]+$/.test(adv.path || '') || /(^\/|\/$|\/\/)/.test(adv.path)) {
        add(adv, 'id 는 영어 소문자, 숫자, _ . - / 만 쓸 수 있습니다: "' + adv.path + '"');
      } else if (paths.has(adv.path)) {
        add(adv, '같은 id 가 이미 있습니다: "' + adv.path + '"');
      }
      paths.add(adv.path);
      if (!String(adv.title || '').trim()) add(adv, '제목이 비어 있습니다.');
      if (!id(adv.icon)) add(adv, '아이콘 아이템이 비어 있습니다.');
      if (adv.parent === '@custom' && !String(adv.parentCustom || '').trim()) add(adv, '부모 도전과제 id 가 비어 있습니다.');
      // 게임에 없는 바닐라 도전과제를 부모로 적으면 게임이 이 도전과제를 화면에 올리지 못한다.
      if (adv.parent === '@custom') {
        const s = String(adv.parentCustom || '').trim().toLowerCase();
        const path = s.startsWith('minecraft:') ? s.slice(10) : (s && !s.includes(':') ? s : '');
        if (path) {
          for (const v of targets(project)) {
            const names = vanillaList(v).map((e) => e[0]);
            if (!names.length || names.includes(path)) continue;
            const group = path.split('/')[0] + '/';
            const near = vanillaList(v).filter((e) => e[0].startsWith(group)).slice(0, 8).map((e) => e[0] + ' (' + e[1] + ')');
            add(adv, '부모 도전과제 "minecraft:' + path + '" 은(는) ' + v + ' 게임에 없습니다. 이대로면 게임이 이 도전과제를 읽지 못합니다.' + (near.length ? ' 있는 것: ' + near.join(', ') : ''));
            break;
          }
        }
      }
      if (hasCycle(project, adv)) add(adv, '부모를 따라가면 자기 자신으로 돌아옵니다.');

      if (adv.criteria.length === 0) add(adv, '조건이 하나 이상 있어야 합니다.');
      if (requireMode(adv) === 'custom') {
        const used = new Set(requireGroups(adv).flat());
        const left = adv.criteria.map((c) => c.name).filter((n) => !used.has(n));
        if (used.size === 0) add(adv, '조건 묶음이 비어 있습니다. 묶음에 조건을 하나 이상 넣어 주세요.');
        else if (left.length) add(adv, '어느 묶음에도 들어 있지 않은 조건이 있습니다: ' + left.join(', '));
      }
      const color = (s) => String((s || {}).color || '').trim();
      const styles = [adv.titleStyle, adv.descStyle].concat((adv.titleExtra || []).map((p) => p.style), (adv.descExtra || []).map((p) => p.style));
      for (const c of styles.map(color)) {
        if (c && !COLORS.some(([v]) => v === c) && !/^#[0-9a-fA-F]{6}$/.test(c)) add(adv, '글 색은 목록의 색이거나 #rrggbb 모양이어야 합니다: "' + c + '"');
      }
      if (String(adv.iconCount || '').trim() && !(num(adv.iconCount) >= 1 && num(adv.iconCount) <= 99 && Number.isInteger(num(adv.iconCount)))) {
        add(adv, '아이콘 개수는 1~99 의 정수여야 합니다.');
      }
      const names = new Set();
      for (const c of adv.criteria) {
        if (!/^[A-Za-z0-9_.-]+$/.test(c.name || '')) add(adv, '조건 이름은 영어, 숫자, _ . - 만 쓸 수 있습니다: "' + c.name + '"');
        else if (names.has(c.name)) add(adv, '조건 이름이 겹칩니다: "' + c.name + '"');
        names.add(c.name);
        validateCriterion(c, (text) => add(adv, '조건 ' + c.name + ': ' + text), project);
      }
      // 고칠 것이 없으면, 만들어질 json 을 게임 규격과 대조해 본다. (참고용 — 내려받기를 막지는 않는다)
      if (!problems.some((p) => p.uid === adv.uid)) {
        for (const version of targets(project)) {
          let errs = [];
          try {
            errs = tools.validate(tools.of(version), rootOf(version, 'advancement'), advancementJson(project, adv, version));
          } catch (e) {
            errs = [e.message];
          }
          errs.slice(0, 4).forEach((text) => problems.push({
            uid: adv.uid, warn: true,
            text: '[' + (adv.title || adv.path) + '] ' + version + ' 규격과 다릅니다 — ' + text,
          }));
        }
      }
    }
    return problems;
  }

  function validateCriterion(c, add, project) {
    if (c.kind === 'raw') {
      try {
        const o = JSON.parse(c.raw);
        if (!o || typeof o.trigger !== 'string') add('"trigger" 항목이 있어야 합니다.');
      } catch (e) {
        add('json 을 읽을 수 없습니다. (' + e.message + ')');
      }
      return;
    }
    if (c.kind === 'full') {
      if (!c.full || !String(c.full.trigger || '').trim()) add('"무엇을 하면(trigger)" 을 골라 주세요.');
      return;
    }
    if (c.kind === 'vanilla') {
      const preset = PRESETS[c.preset];
      if (!preset) return add('모르는 조건 종류입니다.');
      for (const field of preset.fields) {
        const v = (c.fields || {})[field.key];
        if (field.required && (v === undefined || String(v).trim() === '')) add('"' + field.label + '" 을(를) 채워 주세요.');
        if (field.type === 'number' && v !== undefined && v !== '' && num(v) === undefined) add('"' + field.label + '" 은(는) 숫자여야 합니다.');
        for (const text of unknownNames(project, field, v, fieldTags(c.preset, field))) add('"' + field.label.replace(' (비우면 아무거나)', '') + '" 칸: ' + text + ' (이대로면 게임이 이 도전과제를 읽지 못합니다)');
        if (takesIds(field) && hasTag(v) && !fieldTags(c.preset, field)) add('"' + field.label + '" 칸은 #태그를 쓸 수 없습니다. 이름을 하나씩 적어 주세요.');
      }
      for (const ex of c.extras || []) {
        const x = presets.EXTRAS[ex.type];
        if (!x) continue;
        for (const field of x.fields) {
          const v = (ex.fields || {})[field.key];
          for (const text of unknownNames(project, field, v, extraFieldTags(c.preset, ex, field))) add('추가 조건 "' + x.label + '" 의 "' + field.label.replace(' (비우면 아무거나)', '') + '" 칸: ' + text);
          if (takesIds(field) && hasTag(v) && !extraFieldTags(c.preset, ex, field)) add('추가 조건 "' + x.label + '" 의 "' + field.label + '" 칸은 #태그를 쓸 수 없습니다.');
          if (field.type === 'nbt' && presets.nbtProblem(v)) add('추가 조건 "' + x.label + '" 의 NBT: ' + presets.nbtProblem(v));
          if (field.type === 'number' && v !== undefined && v !== '' && num(v) === undefined) add('추가 조건 "' + x.label + '" 의 "' + field.label + '" 은(는) 숫자여야 합니다.');
        }
      }
      if (String(c.extra || '').trim()) {
        try {
          const o = JSON.parse(c.extra);
          if (!o || typeof o !== 'object' || Array.isArray(o)) add('추가 조건은 { } 로 감싼 json 이어야 합니다.');
        } catch (e) {
          add('추가 조건 json 을 읽을 수 없습니다. (' + e.message + ')');
        }
      }
      return;
    }
    // 플러그인 조건
    const meta = EVENTS[c.event];
    if (!meta) return add('모르는 사건입니다.');
    const target = num(c.counting.target);
    if (target === undefined || target <= 0) add('목표 수치는 0보다 큰 숫자여야 합니다.');
    if (c.counting.within !== '' && !(num(c.counting.within) > 0)) add('제한 시간은 0보다 큰 숫자여야 합니다.');
    if (meta.targetRequired && list(c.filters.target).length === 0) add('"' + meta.target + '" 을(를) 채워 주세요.');
    if (c.filters.useRegion) {
      const r = c.filters.region;
      if (!['x1', 'y1', 'z1', 'x2', 'y2', 'z2'].every((k) => num(r[k]) !== undefined)) add('구역의 좌표 여섯 칸을 모두 숫자로 채워 주세요.');
    }
  }

  function hasCycle(project, adv) {
    const seen = new Set([adv.uid]);
    let cur = adv;
    while (cur && cur.parent && cur.parent !== '@custom') {
      cur = project.advancements.find((a) => a.uid === cur.parent);
      if (!cur) return false;
      if (seen.has(cur.uid)) return true;
      seen.add(cur.uid);
    }
    return false;
  }

  /** 플러그인이 필요한 조건이 하나라도 있는지. */
  function needsPlugin(project) {
    return project.advancements.some((a) => a.criteria.some((c) => c.kind === 'plugin'));
  }

  // ── 가져오기 ──
  // 이미 있는 도전과제 json 을 작업으로 들여온다. 조건은 "전체 항목" 편집으로 들어와 하나도 잃지 않는다.

  /** 조건들이 어느 버전의 모양인지: 규격과 덜 어긋나는 쪽. */
  function guessFormat(criteria, preferred) {
    const score = (v) => Object.values(criteria).reduce((sum, c) => sum + tools.validate(tools.of(v), rootOf(v, 'criterion'), c).length, 0);
    const order = [preferred || OLD].concat([OLD, NEW].filter((v) => v !== (preferred || OLD)));
    return order.reduce((best, v) => (score(v) < score(best) ? v : best), order[0]);
  }

  /**
   * json 하나를 도전과제로. path: 'story/root' 같은 id 의 뒷부분. format: 그 json 의 버전(모르면 비워 둔다).
   * 돌려주는 것: { adv, notes: [알려 줄 말] }
   */
  function importAdvancement(project, json, path, format) {
    if (!json || typeof json !== 'object' || Array.isArray(json) || !json.criteria || typeof json.criteria !== 'object') {
      throw new Error('도전과제 json 이 아닙니다. ("criteria" 항목이 없습니다)');
    }
    const notes = [];
    const adv = newAdvancement(project);
    const taken = new Set(project.advancements.map((a) => a.path));
    let clean0 = String(path || '').trim().toLowerCase().replace(/^[a-z0-9_.-]+:/, '').replace(/\.json$/, '').replace(/[^a-z0-9_./-]/g, '_').replace(/^\/+|\/+$/g, '');
    if (!clean0) clean0 = 'imported';
    let name = clean0;
    for (let n = 2; taken.has(name); n++) name = clean0 + '_' + n;
    adv.path = name;

    // 부모: 작업 안에 있는 것이면 잇고, 아니면 id 그대로 둔다.
    adv.parent = '';
    if (typeof json.parent === 'string' && json.parent) {
      const found = project.advancements.find((a) => advancementId(project, a) === json.parent);
      if (found) adv.parent = found.uid;
      else { adv.parent = '@custom'; adv.parentCustom = json.parent; }
    }

    const d = json.display;
    if (!d || typeof d !== 'object') {
      adv.noDisplay = true;
      adv.title = name;
    } else {
      const icon = d.icon && typeof d.icon === 'object' ? d.icon : {};
      adv.icon = icon.id || icon.item || 'minecraft:stone';
      adv.iconCount = icon.count > 1 ? String(icon.count) : '';
      adv.iconComponents = icon.components && typeof icon.components === 'object' ? icon.components : {};
      for (const [which, key, value] of [['title', 'title', d.title], ['desc', 'description', d.description]]) {
        const read = readText(value === undefined ? '' : value);
        if (read) {
          adv[key] = read.text;
          adv[which + 'Kind'] = read.kind;
          adv[which + 'Style'] = read.style;
          adv[which + 'Extra'] = read.extra;
        } else {
          adv[key] = '';
          adv[which + 'Raw'] = value;
          notes.push((which === 'title' ? '제목' : '설명') + '의 글 구성이 복잡해 원래 json 그대로 씁니다. (화면에서 풀어 다시 적을 수 있습니다)');
        }
      }
      adv.frame = ['task', 'goal', 'challenge'].includes(d.frame) ? d.frame : 'task';
      if (typeof d.background === 'string') {
        if (!BACKGROUNDS.some(([v]) => v === d.background)) BACKGROUNDS.push([d.background, d.background]);
        adv.background = d.background;
      }
      adv.showToast = d.show_toast !== false;
      adv.announce = d.announce_to_chat !== false;
      adv.hidden = d.hidden === true;
    }

    const fullFormat = format || guessFormat(json.criteria, targets(project)[0]);
    adv.criteria = Object.entries(json.criteria).map(([key, value]) => {
      const c = newCriterion('full', []);
      c.name = key;
      c.full = JSON.parse(JSON.stringify(value));
      c.fullFormat = fullFormat;
      return c;
    });
    if (adv.criteria.length === 0) adv.criteria = [newCriterion('vanilla', [])];

    const names = adv.criteria.map((c) => c.name);
    const req = Array.isArray(json.requirements) ? json.requirements.filter(Array.isArray) : null;
    if (!req || (req.length === names.length && req.every((g) => g.length === 1) && names.every((n) => req.some((g) => g[0] === n)))) adv.requireMode = 'all';
    else if (req.length === 1 && names.every((n) => req[0].includes(n))) adv.requireMode = names.length > 1 ? 'any' : 'all';
    else { adv.requireMode = 'custom'; adv.requireGroups = req.map((g) => g.map(String)); }
    adv.requireAll = adv.requireMode !== 'any';

    const r = json.rewards && typeof json.rewards === 'object' ? json.rewards : {};
    adv.rewardXp = r.experience ? String(r.experience) : '';
    adv.rewardFunction = typeof r.function === 'string' ? r.function : '';
    adv.rewardLoot = Array.isArray(r.loot) ? r.loot.join(', ') : '';
    adv.rewardRecipes = Array.isArray(r.recipes) ? r.recipes.join(', ') : '';
    adv.telemetry = json.sends_telemetry_event === true;
    return { adv: adv, notes: notes };
  }

  // ── 블록 상태, 바닐라 도전과제 목록 ──
  const extraData = typeof module !== 'undefined' && module.exports ? require('./extra.js') : root.AMExtra;

  /**
   * 그 블록들이 가질 수 있는 상태 { 이름: [값들] }. 블록을 정하지 않았으면 모든 블록의 것.
   * 두 버전을 함께 지원하면 양쪽에 다 있는 것만.
   */
  function blockStates(project, blocks) {
    const per = targets(project).map((v) => {
      const d = ((extraData || {})[v] || {}).states || { props: [], block: {} };
      const ids = list(blocks).filter((b) => !b.startsWith('#')).map((b) => b.replace(/^minecraft:/, '')).filter((b) => d.block[b]);
      const out = {};
      for (const b of ids.length ? ids : Object.keys(d.block)) {
        for (const i of d.block[b]) {
          const [name, values] = d.props[i];
          out[name] = Array.from(new Set((out[name] || []).concat(values)));
        }
      }
      return out;
    });
    const out = {};
    for (const [name, values] of Object.entries(per[0])) {
      if (!per.every((p) => p[name])) continue;
      out[name] = values.filter((x) => per.every((p) => p[name].includes(x)));
    }
    return out;
  }

  /** 바닐라 도전과제 [[id, 한국어 제목]]. */
  function vanillaList(version) {
    return ((extraData || {})[version] || {}).vanilla || [];
  }

  const VANILLA_SOURCE = (version, path) => 'https://raw.githubusercontent.com/misode/mcmeta/' + version + '-data/data/minecraft/advancement/' + path + '.json';

  const api = {
    blankStyle, readText, textJson, importAdvancement, blockStates, vanillaList, VANILLA_SOURCE,
    VERSIONS, VERSION_OPTIONS, LINK_FORMAT, LINK_FILE, OVERLAY_DIR, targets, tools, rootOf, COLORS, requireMode, requireGroups, fieldTags, extraFieldTags, tagNames, extraEntityIds, nbtStates, PRESETS, EVENTS, BACKGROUNDS,
    newProject, newAdvancement, newCriterion,
    id, list, advancementId, parentId,
    advancementJson, criterionJson, ruleJson, linksJson, packMeta, buildFiles,
    validate, needsPlugin, presetGroups: presets.presetGroups, EXTRAS: presets.EXTRAS, extraGroups: presets.extraGroups, slotsOf: presets.slotsOf, extraPath: presets.extraPath, coveredTriggers: presets.coveredTriggers,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AM = api;
})(typeof window !== 'undefined' ? window : globalThis);
