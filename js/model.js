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

  /** 바닐라만으로 판정되는 조건들. fields 는 화면 입력칸, build 는 조건 json 을 만든다. */
  const PRESETS = {
    have_item: {
      label: '아이템을 가짐',
      fields: [
        { key: 'item', label: '아이템', type: 'ids', required: true, placeholder: 'diamond', list: 'items' },
        { key: 'count', label: '최소 개수', type: 'number', placeholder: '1' },
      ],
      build: (f) => trigger('inventory_changed', {
        items: [clean({ items: ids(f.item), count: min(f.count) })],
      }),
    },
    kill_entity: {
      label: '생명체를 처치함',
      fields: [{ key: 'entity', label: '종류 (비우면 아무거나)', type: 'ids', placeholder: 'zombie', list: 'entities' }],
      build: (f) => trigger('player_killed_entity', { entity: entity(f.entity) }),
    },
    killed_by: {
      label: '생명체에게 죽음',
      fields: [{ key: 'entity', label: '종류 (비우면 아무거나)', type: 'ids', placeholder: 'creeper', list: 'entities' }],
      build: (f) => trigger('entity_killed_player', { entity: entity(f.entity) }),
    },
    hurt_entity: {
      label: '한 번에 큰 피해를 줌',
      fields: [
        { key: 'damage', label: '최소 피해량 (체력 반 칸 = 1)', type: 'number', required: true, placeholder: '18' },
        { key: 'entity', label: '종류 (비우면 아무거나)', type: 'ids', placeholder: 'zombie', list: 'entities' },
      ],
      build: (f) => trigger('player_hurt_entity', {
        damage: { dealt: min(f.damage) },
        entity: entity(f.entity),
      }),
    },
    reach_location: {
      label: '어떤 곳에 도착함',
      fields: [
        { key: 'dimension', label: '차원', type: 'id', placeholder: 'the_nether', list: 'dimensions' },
        { key: 'biome', label: '생물 군계', type: 'ids', placeholder: 'cherry_grove', list: 'biomes' },
        { key: 'structure', label: '구조물', type: 'ids', placeholder: 'village_plains', list: 'structures' },
        { key: 'box', label: '좌표 상자', type: 'box' },
      ],
      build: (f) => trigger('location', {
        player: nonEmpty({
          location: nonEmpty({
            position: box(f.box),
            dimension: f.dimension ? id(f.dimension) : undefined,
            biomes: ids(f.biome),
            structures: ids(f.structure),
          }),
        }),
      }),
    },
    change_dimension: {
      label: '다른 차원으로 넘어감',
      fields: [{ key: 'to', label: '도착한 차원', type: 'id', required: true, placeholder: 'the_end', list: 'dimensions' }],
      build: (f) => trigger('changed_dimension', { to: id(f.to) }),
    },
    consume: {
      label: '아이템을 먹거나 마심',
      fields: [{ key: 'item', label: '아이템 (비우면 아무거나)', type: 'ids', placeholder: 'golden_apple', list: 'items' }],
      build: (f) => trigger('consume_item', { item: item(f.item) }),
    },
    place_block: {
      label: '블록을 설치함',
      fields: [{ key: 'block', label: '블록', type: 'id', required: true, placeholder: 'beacon', list: 'blocks' }],
      build: (f) => trigger('placed_block', {
        location: [{ condition: 'minecraft:block_state_property', block: id(f.block) }],
      }),
    },
    craft: {
      label: '제작법으로 만듦',
      fields: [{ key: 'recipe', label: '제작법 id', type: 'id', required: true, placeholder: 'diamond_pickaxe' }],
      build: (f) => trigger('recipe_crafted', { recipe_id: id(f.recipe) }),
    },
    breed: {
      label: '동물을 교배함',
      fields: [{ key: 'entity', label: '새끼 종류 (비우면 아무거나)', type: 'ids', placeholder: 'cow', list: 'entities' }],
      build: (f) => trigger('bred_animals', { child: entity(f.entity) }),
    },
    tame: {
      label: '동물을 길들임',
      fields: [{ key: 'entity', label: '종류 (비우면 아무거나)', type: 'ids', placeholder: 'wolf', list: 'entities' }],
      build: (f) => trigger('tame_animal', { entity: entity(f.entity) }),
    },
    fish: {
      label: '낚시로 낚음',
      fields: [{ key: 'item', label: '낚은 아이템 (비우면 아무거나)', type: 'ids', placeholder: 'pufferfish', list: 'items' }],
      build: (f) => trigger('fishing_rod_hooked', { item: item(f.item) }),
    },
    trade: {
      label: '주민과 거래함',
      fields: [{ key: 'item', label: '산 아이템 (비우면 아무거나)', type: 'ids', placeholder: 'emerald', list: 'items' }],
      build: (f) => trigger('villager_trade', { item: item(f.item) }),
    },
    enchant: {
      label: '마법을 부여함',
      fields: [
        { key: 'item', label: '아이템 (비우면 아무거나)', type: 'ids', placeholder: 'diamond_sword', list: 'items' },
        { key: 'levels', label: '최소 소모 레벨', type: 'number', placeholder: '30' },
      ],
      build: (f) => trigger('enchanted_item', { item: item(f.item), levels: min(f.levels) }),
    },
    sleep: {
      label: '침대에서 잠',
      fields: [],
      build: () => trigger('slept_in_bed', {}),
    },
    stat: {
      label: '통계가 일정 수치에 도달함 (단순 누적)',
      fields: [
        {
          key: 'statType', label: '통계 종류', type: 'select', required: true,
          options: [
            ['killed', '처치한 수 (생명체)'],
            ['killed_by', '죽은 수 (생명체에게)'],
            ['mined', '캔 수 (블록)'],
            ['crafted', '만든 수 (아이템)'],
            ['used', '쓴 수 (아이템)'],
            ['broken', '망가뜨린 수 (아이템)'],
            ['picked_up', '주운 수 (아이템)'],
            ['dropped', '버린 수 (아이템)'],
            ['custom', '기타 (play_time, jump, deaths 등)'],
          ],
        },
        { key: 'stat', label: '대상 id', type: 'id', required: true, placeholder: 'zombie', list: 'stat' },
        { key: 'value', label: '목표 수치', type: 'number', required: true, placeholder: '100' },
      ],
      build: (f) => trigger('tick', {
        player: {
          type_specific: {
            type: 'minecraft:player',
            stats: [{ type: id(f.statType || 'killed'), stat: id(f.stat), value: min(f.value) }],
          },
        },
      }),
    },
  };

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
      raw: '{\n  "trigger": "minecraft:impossible"\n}',
    };
  }

  // ── 값 다듬기 ────────────────────────────────────────────

  /** 소문자로 바꾸고 이름공간이 없으면 minecraft: 를 붙인다. 태그(#)도 받는다. */
  function id(raw) {
    let s = String(raw || '').trim().toLowerCase();
    if (!s) return '';
    const tag = s.startsWith('#');
    if (tag) s = s.slice(1);
    if (!s.includes(':')) s = 'minecraft:' + s;
    return (tag ? '#' : '') + s;
  }

  /** 쉼표로 나눈 글을 목록으로. */
  function list(raw) {
    return String(raw || '').split(',').map((s) => s.trim()).filter(Boolean);
  }

  /** id 여러 개: 하나면 문자열, 여럿이면 목록, 없으면 undefined. */
  function ids(raw) {
    const a = list(raw).map(id);
    if (a.length === 0) return undefined;
    return a.length === 1 ? a[0] : a;
  }

  function num(raw) {
    if (raw === '' || raw === null || raw === undefined) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  }

  function min(raw) {
    const n = num(raw);
    return n === undefined ? undefined : { min: n };
  }

  function entity(raw) {
    const t = ids(raw);
    return t === undefined ? undefined : { type: t };
  }

  function item(raw) {
    const t = ids(raw);
    return t === undefined ? undefined : { items: t };
  }

  /** 좌표 상자 입력 → 위치 조건. 채운 축만 넣는다. */
  function box(b) {
    if (!b) return undefined;
    const out = {};
    for (const axis of ['x', 'y', 'z']) {
      const a = num(b[axis + '1']);
      const c = num(b[axis + '2']);
      if (a === undefined && c === undefined) continue;
      const lo = a === undefined ? c : c === undefined ? a : Math.min(a, c);
      const hi = a === undefined ? c : c === undefined ? a : Math.max(a, c);
      out[axis] = { min: lo, max: hi };
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** 값이 없는 항목을 뺀다. */
  function clean(o) {
    const out = {};
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') out[k] = v;
    return out;
  }

  /** 값이 없는 항목을 빼고, 남는 게 없으면 undefined. */
  function nonEmpty(o) {
    const c = clean(o);
    return Object.keys(c).length ? c : undefined;
  }

  function trigger(name, conditions) {
    const c = nonEmpty(conditions);
    return c ? { trigger: 'minecraft:' + name, conditions: c } : { trigger: 'minecraft:' + name };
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
  function criterionJson(c) {
    if (c.kind === 'plugin') return { trigger: 'minecraft:impossible' };
    if (c.kind === 'raw') return JSON.parse(c.raw);
    const preset = PRESETS[c.preset];
    return preset.build(c.fields || {});
  }

  function advancementJson(project, adv) {
    const parent = parentId(project, adv);
    const out = {};
    if (parent) out.parent = parent;
    out.display = clean({
      icon: { id: id(adv.icon) || 'minecraft:stone' },
      title: adv.title,
      description: adv.description || '',
      frame: adv.frame,
      background: parent ? undefined : adv.background,
      show_toast: adv.showToast,
      announce_to_chat: adv.announce,
      hidden: adv.hidden,
    });
    // 설명은 비어 있어도 항목 자체는 있어야 한다.
    if (out.display.description === undefined) out.display.description = '';

    out.criteria = {};
    for (const c of adv.criteria) out.criteria[c.name] = criterionJson(c);
    if (!adv.requireAll && adv.criteria.length > 1) {
      out.requirements = [adv.criteria.map((c) => c.name)];
    }

    const rewards = clean({
      experience: num(adv.rewardXp) || undefined,
      function: adv.rewardFunction ? adv.rewardFunction.trim() : undefined,
      loot: list(adv.rewardLoot).length ? list(adv.rewardLoot) : undefined,
    });
    if (Object.keys(rewards).length) out.rewards = rewards;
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

  function packMeta(project) {
    const range = formatRange(project);
    return {
      pack: {
        description: project.description || '',
        min_format: range.min,
        max_format: range.max,
      },
    };
  }

  /** 데이터팩에 들어갈 파일 전부. [{ path, text }] */
  function buildFiles(project) {
    const pretty = (o) => JSON.stringify(o, null, 2) + '\n';
    const files = [{ path: 'pack.mcmeta', text: pretty(packMeta(project)) }];
    for (const adv of project.advancements) {
      files.push({
        path: 'data/' + project.namespace + '/advancement/' + adv.path + '.json',
        text: pretty(advancementJson(project, adv)),
      });
    }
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
      if (hasCycle(project, adv)) add(adv, '부모를 따라가면 자기 자신으로 돌아옵니다.');

      if (adv.criteria.length === 0) add(adv, '조건이 하나 이상 있어야 합니다.');
      const names = new Set();
      for (const c of adv.criteria) {
        if (!/^[A-Za-z0-9_.-]+$/.test(c.name || '')) add(adv, '조건 이름은 영어, 숫자, _ . - 만 쓸 수 있습니다: "' + c.name + '"');
        else if (names.has(c.name)) add(adv, '조건 이름이 겹칩니다: "' + c.name + '"');
        names.add(c.name);
        validateCriterion(c, (text) => add(adv, '조건 ' + c.name + ': ' + text));
      }
    }
    return problems;
  }

  function validateCriterion(c, add) {
    if (c.kind === 'raw') {
      try {
        const o = JSON.parse(c.raw);
        if (!o || typeof o.trigger !== 'string') add('"trigger" 항목이 있어야 합니다.');
      } catch (e) {
        add('json 을 읽을 수 없습니다. (' + e.message + ')');
      }
      return;
    }
    if (c.kind === 'vanilla') {
      const preset = PRESETS[c.preset];
      if (!preset) return add('모르는 조건 종류입니다.');
      for (const field of preset.fields) {
        const v = (c.fields || {})[field.key];
        if (field.required && (v === undefined || String(v).trim() === '')) add('"' + field.label + '" 을(를) 채워 주세요.');
        if (field.type === 'number' && v !== undefined && v !== '' && num(v) === undefined) add('"' + field.label + '" 은(는) 숫자여야 합니다.');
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

  const api = {
    VERSIONS, VERSION_OPTIONS, LINK_FORMAT, LINK_FILE, PRESETS, EVENTS, BACKGROUNDS,
    newProject, newAdvancement, newCriterion,
    id, list, advancementId, parentId,
    advancementJson, criterionJson, ruleJson, linksJson, packMeta, buildFiles,
    validate, needsPlugin,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AM = api;
})(typeof window !== 'undefined' ? window : globalThis);
