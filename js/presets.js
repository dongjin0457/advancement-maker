// 바닐라만으로 판정되는 조건(트리거) 전체. 마인크래프트 1.21.11 과 26.2 의 트리거 58개를 모두 담는다.
// 화면에 보이는 입력칸(fields)과, 그 값으로 조건 json 을 만드는 방법(build)을 함께 적는다.
(function (root) {
  'use strict';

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

  /** 'damage.dealt' 같은 경로에 값을 넣는다. */
  function setPath(target, path, value) {
    const keys = path.split('.');
    let cur = target;
    for (let i = 0; i < keys.length - 1; i++) {
      if (typeof cur[keys[i]] !== 'object' || cur[keys[i]] === null) cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    cur[keys[keys.length - 1]] = value;
  }

  // ── 입력칸 종류 ──────────────────────────────────────────

  /** 종류마다: 화면 입력 방식(type), 기본 추천 목록(list), 값 → json 변환(to). */
  const KINDS = {
    entity: { type: 'ids', list: 'entities', to: entity },
    entities: { type: 'ids', list: 'entities', to: (v) => { const e = entity(v); return e ? [e] : undefined; } },
    item: { type: 'ids', list: 'items', to: item },
    items: { type: 'ids', list: 'items', to: (v) => { const i = item(v); return i ? [i] : undefined; } },
    id: { type: 'id', to: (v) => id(v) || undefined },
    nbt: { type: 'nbt', to: (v) => (nbtInner(v) ? String(v).trim() : undefined) },
    min: { type: 'number', to: min },
    dist: { type: 'number', to: (v) => { const m = min(v); return m ? { absolute: m } : undefined; } },
    int: { type: 'number', to: num },
    effects: {
      type: 'ids', list: 'effects',
      to: (v) => {
        const a = list(v).map(id);
        if (a.length === 0) return undefined;
        const out = {};
        a.forEach((e) => { out[e] = {}; });
        return out;
      },
    },
    // 아래 둘은 "location" 목록에 하나씩 보태진다.
    locBlock: {
      type: 'ids', list: 'blocks', loc: true,
      to: (v) => { const b = ids(v); return b ? { condition: 'minecraft:location_check', predicate: { block: { blocks: b } } } : undefined; },
    },
    locItem: {
      type: 'ids', list: 'items', loc: true,
      to: (v) => { const i = item(v); return i ? { condition: 'minecraft:match_tool', predicate: i } : undefined; },
    },
    text: { type: 'text', to: (v) => String(v || '').trim() || undefined },
    // 블록 상태: "age=7, lit=true" 또는 범위 "age=3..7"
    states: {
      type: 'text',
      to: (v) => {
        const out = {};
        for (const part of String(v || '').split(',')) {
          const at = part.indexOf('=');
          if (at < 1) continue;
          const name = part.slice(0, at).trim();
          const value = part.slice(at + 1).trim();
          if (!name || !value) continue;
          const span = value.split('..');
          out[name] = span.length === 2 ? nonEmpty({ min: span[0].trim() || undefined, max: span[1].trim() || undefined }) : value;
        }
        return Object.keys(out).length ? out : undefined;
      },
    },
    yesno: { type: 'select', to: (v) => (v === 'true' ? true : v === 'false' ? false : undefined) },
    // 직접 build 를 쓰는 조건 전용
    select: { type: 'select' },
    box: { type: 'box' },
  };

  /** 입력칸 하나. at 을 생략하면 key 가 곧 조건 json 의 항목 이름이다. */
  // ── NBT ──
  // 생명체가 저장하는 세부 값으로 가려낸다 (예: 충전된 크리퍼). "{이름:값}" 꼴의 글이다.

  /** 중괄호 안쪽만. 꼴이 아니면 null */
  function nbtInner(s) {
    const t = String(s || '').trim();
    return t.startsWith('{') && t.endsWith('}') ? t.slice(1, -1).trim() : null;
  }

  /** NBT 두 개를 하나로 잇는다. */
  function joinNbt(a, b) {
    const parts = [a, b].map(nbtInner).filter((x) => x);
    return parts.length ? '{' + parts.join(',') + '}' : undefined;
  }

  /** NBT 글이 잘못됐으면 그 이유, 괜찮으면 빈 글. (괄호·따옴표 짝만 본다) */
  function nbtProblem(s) {
    const t = String(s || '').trim();
    if (!t) return '';
    if (nbtInner(t) === null) return '{ 로 시작해 } 로 끝나야 합니다. 예: {powered:1b}';
    const stack = [];
    let quote = '';
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = '';
      } else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{' || ch === '[') stack.push(ch);
      else if (ch === '}' || ch === ']') {
        if (stack.pop() !== (ch === '}' ? '{' : '[')) return '괄호의 짝이 맞지 않습니다.';
      }
    }
    if (quote) return '따옴표가 닫히지 않았습니다.';
    return stack.length ? '괄호의 짝이 맞지 않습니다.' : '';
  }

  function F(key, label, kind, more) {
    const k = KINDS[kind];
    return Object.assign({ key: key, label: label, kind: kind, type: k.type, list: k.list }, more);
  }

  const ANY = ' (비우면 아무거나)';
  const PRESETS = {};

  /** 조건 하나를 등록한다. build 를 주지 않으면 입력칸 정의대로 만든다. */
  function P(key, group, name, label, fields, build) {
    const preset = { group: group, trigger: name, label: label, fields: fields || [] };
    preset.build = build || ((f) => {
      const cond = {};
      for (const field of preset.fields) {
        const kind = KINDS[field.kind];
        const value = kind.to((f || {})[field.key]);
        if (value === undefined) continue;
        if (kind.loc) (cond.location = cond.location || []).push(value);
        else setPath(cond, field.at || field.key, value);
      }
      return trigger(name, cond);
    });
    PRESETS[key] = preset;
  }

  // ── 아이템 ───────────────────────────────────────────────
  const G_ITEM = '아이템';
  P('have_item', G_ITEM, 'inventory_changed', '아이템을 가짐', [
    F('item', '아이템', 'item', { required: true, placeholder: 'diamond' }),
    F('count', '최소 개수', 'min', { placeholder: '1' }),
  ], (f) => trigger('inventory_changed', { items: [clean({ items: ids(f.item), count: min(f.count) })] }));
  P('consume', G_ITEM, 'consume_item', '아이템을 먹거나 마심', [F('item', '아이템' + ANY, 'item', { placeholder: 'golden_apple' })]);
  P('using_item', G_ITEM, 'using_item', '아이템을 사용하는 중 (망원경·활 당기기 등)', [F('item', '아이템' + ANY, 'item', { placeholder: 'spyglass' })]);
  P('item_durability_changed', G_ITEM, 'item_durability_changed', '아이템의 내구도가 바뀜', [F('item', '아이템' + ANY, 'item', { placeholder: 'elytra' })]);
  P('filled_bucket', G_ITEM, 'filled_bucket', '양동이를 채움', [F('item', '채워진 양동이' + ANY, 'item', { placeholder: 'axolotl_bucket' })]);
  P('enchant', G_ITEM, 'enchanted_item', '마법을 부여함', [
    F('item', '아이템' + ANY, 'item', { placeholder: 'diamond_sword' }),
    F('levels', '최소 소모 레벨', 'min', { placeholder: '30' }),
  ]);
  P('brewed_potion', G_ITEM, 'brewed_potion', '물약을 양조함', [F('potion', '물약' + ANY, 'id', { placeholder: 'strong_healing', list: 'potions' })]);
  P('craft', G_ITEM, 'recipe_crafted', '제작법으로 만듦', [
    F('recipe', '제작법 id', 'id', { at: 'recipe_id', required: true, placeholder: 'diamond_pickaxe', list: 'items' }),
    F('ingredients', '들어간 재료' + ANY, 'items', { placeholder: 'diamond' }),
  ]);
  P('crafter_recipe_crafted', G_ITEM, 'crafter_recipe_crafted', '제작기가 제작법으로 만듦', [
    F('recipe_id', '제작법 id', 'id', { required: true, placeholder: 'diamond_pickaxe', list: 'items' }),
    F('ingredients', '들어간 재료' + ANY, 'items', { placeholder: 'diamond' }),
  ]);
  P('recipe_unlocked', G_ITEM, 'recipe_unlocked', '제작법을 해금함', [
    F('recipe', '제작법 id', 'id', { required: true, placeholder: 'diamond_pickaxe', list: 'items' }),
  ]);
  P('player_generates_container_loot', G_ITEM, 'player_generates_container_loot', '상자의 전리품을 처음 엶', [
    F('loot_table', '전리품 표 id', 'id', { required: true, placeholder: 'chests/end_city_treasure' }),
  ]);
  P('thrown_item_picked_up_by_entity', G_ITEM, 'thrown_item_picked_up_by_entity', '내가 던진 아이템을 생명체가 주움', [
    F('item', '아이템' + ANY, 'item', { placeholder: 'cookie' }),
    F('entity', '주운 종류' + ANY, 'entity', { placeholder: 'allay' }),
  ]);
  P('thrown_item_picked_up_by_player', G_ITEM, 'thrown_item_picked_up_by_player', '생명체가 던진 아이템을 내가 주움', [
    F('item', '아이템' + ANY, 'item', { placeholder: 'cookie' }),
    F('entity', '던진 종류' + ANY, 'entity', { placeholder: 'allay' }),
  ]);
  P('trade', G_ITEM, 'villager_trade', '주민과 거래함', [
    F('item', '산 아이템' + ANY, 'item', { placeholder: 'emerald' }),
    F('villager', '거래 상대' + ANY, 'entity', { placeholder: 'wandering_trader' }),
  ]);
  P('fish', G_ITEM, 'fishing_rod_hooked', '낚시로 낚음', [
    F('item', '낚은 아이템' + ANY, 'item', { placeholder: 'pufferfish' }),
    F('rod', '낚싯대' + ANY, 'item', { placeholder: 'fishing_rod' }),
    F('entity', '낚싯바늘에 걸린 종류' + ANY, 'entity', { placeholder: 'pig' }),
  ]);
  P('shot_crossbow', G_ITEM, 'shot_crossbow', '쇠뇌를 쏨', [F('item', '쇠뇌' + ANY, 'item', { placeholder: 'crossbow' })]);
  P('used_totem', G_ITEM, 'used_totem', '불사의 토템이 발동함', [F('item', '토템' + ANY, 'item', { placeholder: 'totem_of_undying' })]);

  // ── 전투 ─────────────────────────────────────────────────
  const G_FIGHT = '전투';
  P('kill_entity', G_FIGHT, 'player_killed_entity', '생명체를 처치함', [F('entity', '종류' + ANY, 'entity', { placeholder: 'zombie' })]);
  P('killed_by', G_FIGHT, 'entity_killed_player', '생명체에게 죽음', [F('entity', '종류' + ANY, 'entity', { placeholder: 'creeper' })]);
  P('hurt_entity', G_FIGHT, 'player_hurt_entity', '생명체에게 피해를 줌', [
    F('damage', '한 번의 최소 피해량 (체력 반 칸 = 1)', 'min', { at: 'damage.dealt', placeholder: '18' }),
    F('entity', '종류' + ANY, 'entity', { placeholder: 'zombie' }),
  ]);
  P('entity_hurt_player', G_FIGHT, 'entity_hurt_player', '피해를 받음', [
    F('taken', '한 번에 받은 최소 피해량', 'min', { at: 'damage.taken', placeholder: '10' }),
    F('source', '때린 종류' + ANY, 'entity', { at: 'damage.source_entity', placeholder: 'skeleton' }),
  ]);
  P('killed_by_arrow', G_FIGHT, 'killed_by_arrow', '화살로 처치함', [
    F('unique_entity_types', '한 발로 처치한 서로 다른 종류의 최소 수', 'min', { placeholder: '2' }),
    F('fired_from_weapon', '쏜 무기' + ANY, 'item', { placeholder: 'crossbow' }),
    F('victims', '처치당한 종류' + ANY, 'entities', { placeholder: 'phantom' }),
  ]);
  P('spear_mobs', G_FIGHT, 'spear_mobs', '창으로 여러 생명체를 한 번에 찌름', [F('count', '생명체 수', 'int', { placeholder: '5' })]);
  P('kill_mob_near_sculk_catalyst', G_FIGHT, 'kill_mob_near_sculk_catalyst', '스컬크 촉매 근처에서 처치함', [
    F('entity', '종류' + ANY, 'entity', { placeholder: 'zombie' }),
  ]);
  P('channeled_lightning', G_FIGHT, 'channeled_lightning', '집전 삼지창으로 번개를 맞힘', [
    F('victims', '맞은 종류' + ANY, 'entities', { placeholder: 'villager' }),
  ]);
  P('lightning_strike', G_FIGHT, 'lightning_strike', '근처에 번개가 침', [
    F('bystander', '근처에 있던 종류' + ANY, 'entity', { placeholder: 'villager' }),
  ]);
  P('target_hit', G_FIGHT, 'target_hit', '과녁 블록을 맞힘', [
    F('signal_strength', '최소 신호 세기 (15 = 정중앙)', 'min', { placeholder: '15' }),
    F('projectile', '발사체 종류' + ANY, 'entity', { placeholder: 'arrow' }),
  ]);
  P('summoned_entity', G_FIGHT, 'summoned_entity', '생명체를 소환함 (골렘·위더 등)', [
    F('entity', '종류' + ANY, 'entity', { placeholder: 'iron_golem' }),
  ]);

  // ── 블록 ─────────────────────────────────────────────────
  const G_BLOCK = '블록';
  P('place_block', G_BLOCK, 'placed_block', '블록을 설치함', [
    F('block', '블록', 'id', { required: true, placeholder: 'beacon', list: 'blocks' }),
  ], (f) => trigger('placed_block', { location: [{ condition: 'minecraft:block_state_property', block: id(f.block) }] }));
  P('item_used_on_block', G_BLOCK, 'item_used_on_block', '블록에 아이템을 사용함', [
    F('block', '블록' + ANY, 'locBlock', { placeholder: 'respawn_anchor' }),
    F('item', '쓴 아이템' + ANY, 'locItem', { placeholder: 'glowstone' }),
  ]);
  P('any_block_use', G_BLOCK, 'any_block_use', '블록을 우클릭함 (모든 경우)', [F('block', '블록' + ANY, 'locBlock', { placeholder: 'lever' })]);
  P('default_block_use', G_BLOCK, 'default_block_use', '블록을 우클릭함 (블록의 기본 동작)', [F('block', '블록' + ANY, 'locBlock', { placeholder: 'chest' })]);
  P('allay_drop_item_on_block', G_BLOCK, 'allay_drop_item_on_block', '알레이가 블록에 아이템을 떨어뜨림', [
    F('block', '블록' + ANY, 'locBlock', { placeholder: 'note_block' }),
    F('item', '떨어뜨린 아이템' + ANY, 'locItem', { placeholder: 'cake' }),
  ]);
  P('enter_block', G_BLOCK, 'enter_block', '블록 안에 들어감', [F('block', '블록' + ANY, 'id', { placeholder: 'sweet_berry_bush', list: 'blocks' })]);
  P('slide_down_block', G_BLOCK, 'slide_down_block', '블록을 타고 미끄러져 내려옴', [F('block', '블록' + ANY, 'id', { placeholder: 'honey_block', list: 'blocks' })]);
  P('bee_nest_destroyed', G_BLOCK, 'bee_nest_destroyed', '벌집을 부숨', [
    F('block', '블록' + ANY, 'id', { placeholder: 'bee_nest', list: 'blocks' }),
    F('item', '쓴 도구' + ANY, 'item', { placeholder: 'diamond_axe' }),
    F('num_bees_inside', '안에 있던 벌의 수 (정확히)', 'int', { placeholder: '3' }),
  ]);
  P('construct_beacon', G_BLOCK, 'construct_beacon', '신호기를 완성함', [F('level', '최소 단계 (1~4)', 'min', { placeholder: '4' })]);

  // ── 이동·장소 ────────────────────────────────────────────
  const G_MOVE = '이동·장소';
  P('reach_location', G_MOVE, 'location', '어떤 곳에 있음', [
    F('dimension', '차원', 'id', { placeholder: 'the_nether', list: 'dimensions' }),
    F('biome', '생물 군계', 'item', { placeholder: 'cherry_grove', list: 'biomes' }),
    F('structure', '구조물', 'item', { placeholder: 'village_plains', list: 'structures' }),
    F('box', '좌표 상자', 'box'),
  ], (f) => trigger('location', {
    player: nonEmpty({
      location: nonEmpty({
        position: box(f.box),
        dimension: f.dimension ? id(f.dimension) : undefined,
        biomes: ids(f.biome),
        structures: ids(f.structure),
      }),
    }),
  }));
  P('change_dimension', G_MOVE, 'changed_dimension', '다른 차원으로 넘어감', [
    F('from', '떠난 차원' + ANY, 'id', { placeholder: 'overworld', list: 'dimensions' }),
    F('to', '도착한 차원' + ANY, 'id', { placeholder: 'the_end', list: 'dimensions' }),
  ]);
  P('nether_travel', G_MOVE, 'nether_travel', '네더를 거쳐 오버월드에서 멀리 이동함', [F('distance', '최소 거리 (블록)', 'dist', { placeholder: '7000' })]);
  P('fall_from_height', G_MOVE, 'fall_from_height', '높은 곳에서 떨어지고도 살아남음', [F('distance', '최소 거리 (블록)', 'dist', { placeholder: '50' })]);
  P('fall_after_explosion', G_MOVE, 'fall_after_explosion', '폭발·돌풍에 날려 간 뒤 착지함', [
    F('distance', '최소 거리 (블록)', 'dist', { placeholder: '8' }),
    F('cause', '날려 보낸 종류' + ANY, 'entity', { placeholder: 'wind_charge' }),
  ]);
  P('ride_entity_in_lava', G_MOVE, 'ride_entity_in_lava', '탈것을 타고 용암 위를 이동함', [F('distance', '최소 거리 (블록)', 'dist', { placeholder: '50' })]);
  P('levitation', G_MOVE, 'levitation', '공중 부양 상태로 떠오름', [
    F('distance', '최소 거리 (블록)', 'dist', { placeholder: '50' }),
    F('duration', '최소 지속 시간 (틱, 20 = 1초)', 'min', { placeholder: '100' }),
  ]);
  P('used_ender_eye', G_MOVE, 'used_ender_eye', '엔더의 눈을 던짐', [F('distance', '요새까지의 최소 거리 (블록)', 'min', { placeholder: '100' })]);
  P('started_riding', G_MOVE, 'started_riding', '탈것에 올라탐', []);
  P('sleep', G_MOVE, 'slept_in_bed', '침대에서 잠', []);
  P('avoid_vibration', G_MOVE, 'avoid_vibration', '웅크려서 스컬크 감지체에 들키지 않음', []);

  // ── 생물 ─────────────────────────────────────────────────
  const G_MOB = '생물';
  P('breed', G_MOB, 'bred_animals', '동물을 교배함', [
    F('entity', '새끼 종류' + ANY, 'entity', { at: 'child', placeholder: 'cow' }),
    F('parent', '부모 종류' + ANY, 'entity', { placeholder: 'cow' }),
    F('partner', '짝 종류' + ANY, 'entity', { placeholder: 'cow' }),
  ]);
  P('tame', G_MOB, 'tame_animal', '동물을 길들임', [F('entity', '종류' + ANY, 'entity', { placeholder: 'wolf' })]);
  P('cured_zombie_villager', G_MOB, 'cured_zombie_villager', '좀비 주민을 치료함', [
    F('zombie', '치료 전 종류' + ANY, 'entity', { placeholder: 'zombie_villager' }),
    F('villager', '치료 후 종류' + ANY, 'entity', { placeholder: 'villager' }),
  ]);
  P('player_interacted_with_entity', G_MOB, 'player_interacted_with_entity', '생명체에게 아이템을 사용함 (우클릭)', [
    F('item', '쓴 아이템' + ANY, 'item', { placeholder: 'shears' }),
    F('entity', '종류' + ANY, 'entity', { placeholder: 'sheep' }),
  ]);
  P('player_sheared_equipment', G_MOB, 'player_sheared_equipment', '가위로 생명체의 장비를 벗김', [
    F('item', '벗긴 장비' + ANY, 'item', { placeholder: 'wolf_armor' }),
    F('entity', '종류' + ANY, 'entity', { placeholder: 'wolf' }),
  ]);

  // ── 기타 ─────────────────────────────────────────────────
  const G_ETC = '상태·기타';
  P('stat', G_ETC, 'tick', '통계가 일정 수치에 도달함 (단순 누적)', [
    F('statType', '통계 종류', 'select', {
      required: true,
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
    }),
    F('stat', '대상 id', 'id', { required: true, placeholder: 'zombie', list: 'stat' }),
    F('value', '목표 수치', 'min', { required: true, placeholder: '100' }),
  ], (f) => trigger('tick', {
    player: {
      type_specific: {
        type: 'minecraft:player',
        stats: [{ type: id(f.statType || 'killed'), stat: id(f.stat), value: min(f.value) }],
      },
    },
  }));
  P('effects_changed', G_ETC, 'effects_changed', '상태 효과가 생기거나 사라짐', [
    F('effects', '가지고 있어야 할 효과' + ANY, 'effects', { placeholder: 'speed, strength' }),
    F('source', '효과를 준 종류' + ANY, 'entity', { placeholder: 'elder_guardian' }),
  ]);
  P('hero_of_the_village', G_ETC, 'hero_of_the_village', '습격을 막아 마을의 영웅이 됨', []);
  P('voluntary_exile', G_ETC, 'voluntary_exile', '습격대 대장을 처치해 흉조를 받음', []);
  P('tick', G_ETC, 'tick', '매 틱마다 확인 (조건이 없으면 곧바로 달성)', []);
  // 접속했을 때가 아니라, 접속해 있는 동안 1초에 20번씩 계속 확인하는 조건이다.
  PRESETS.tick.note = '접속 시점이 아니라 매 틱(1초에 20번) 확인합니다. 추가 조건을 넣지 않으면 누구든 곧바로 달성하고, '
    + '추가 조건(있는 곳, 들고 있는 것 등)을 넣으면 그 조건이 맞는 순간 달성합니다. '
    + '"접속했을 때"를 조건으로 삼으려면 종류를 플러그인 조건으로 바꿔 "접속" 사건을 쓰세요.';
  P('impossible', G_ETC, 'impossible', '스스로는 달성되지 않음 (명령어·함수로만 부여)', []);

  // ── 추가 조건 ────────────────────────────────────────────
  // 조건에 덧붙이는 세부 조건. 화면에서 골라 칸을 채우면 조건 json 의 알맞은 자리에 들어간다.
  // slot: 어디에 붙는지 — player(플레이어), world(날씨 등), entity(대상 생명체), item(아이템), damage(피해 종류)

  // 피해 종류를 붙일 수 있는 조건과 그 자리
  PRESETS.kill_entity.damage = 'killing_blow';
  PRESETS.killed_by.damage = 'killing_blow';
  PRESETS.hurt_entity.damage = 'damage.type';
  PRESETS.entity_hurt_player.damage = 'damage.type';

  const YES_NO = [['', '상관없음'], ['true', '예'], ['false', '아니오']];
  const yesNo = (v) => (v === 'true' ? true : v === 'false' ? false : undefined);
  const SLOTS = [
    ['mainhand', '주로 쓰는 손'], ['offhand', '반대 손'],
    ['head', '머리'], ['chest', '가슴'], ['legs', '다리'], ['feet', '발'],
  ];

  function range(lo, hi) {
    return nonEmpty({ min: num(lo), max: num(hi) });
  }

  /** 아이템 조건: 아이템 종류와 마법 부여. */
  function itemWith(itemRaw, enchantRaw, levelRaw) {
    const enchant = id(enchantRaw);
    return nonEmpty({
      items: ids(itemRaw),
      predicates: enchant
        ? { 'minecraft:enchantments': [clean({ enchantments: enchant, levels: min(levelRaw) })] }
        : undefined,
    });
  }

  function locationOf(f) {
    return nonEmpty({
      position: box(f.box),
      dimension: f.dimension ? id(f.dimension) : undefined,
      biomes: ids(f.biome),
      structures: ids(f.structure),
    });
  }

  function flagsOf(f, names) {
    const out = {};
    for (const n of names) out['is_' + n] = yesNo(f[n]);
    return nonEmpty(out);
  }

  function equipmentOf(f) {
    const it = itemWith(f.item, f.enchant, f.level);
    if (!it) return undefined;
    const out = {};
    out[f.slot || 'mainhand'] = it;
    return { equipment: out };
  }

  const EQUIP_FIELDS = [
    F('slot', '어디에', 'select', { options: SLOTS }),
    F('item', '아이템' + ANY, 'item', { placeholder: 'diamond_sword' }),
    F('enchant', '마법 부여' + ANY, 'id', { placeholder: 'sharpness', list: 'enchantments' }),
    F('level', '마법 부여 최소 레벨', 'min', { placeholder: '1' }),
  ];

  const EXTRAS = {};
  function X(key, group, slot, label, fields, build) {
    EXTRAS[key] = { group: group, slot: slot, label: label, fields: fields, build: build };
  }

  const X_PLAYER = '플레이어';
  X('p_location', X_PLAYER, 'player', '플레이어가 있는 곳', [
    F('dimension', '차원', 'id', { placeholder: 'the_nether', list: 'dimensions' }),
    F('biome', '생물 군계', 'item', { placeholder: 'cherry_grove', list: 'biomes' }),
    F('structure', '구조물', 'item', { placeholder: 'village_plains', list: 'structures' }),
    F('box', '좌표 상자', 'box'),
  ], (f) => nonEmpty({ location: locationOf(f) }));
  X('p_state', X_PLAYER, 'player', '플레이어의 상태', [
    F('sneaking', '웅크리는 중', 'select', { options: YES_NO }),
    F('sprinting', '달리는 중', 'select', { options: YES_NO }),
    F('swimming', '헤엄치는 중', 'select', { options: YES_NO }),
    F('flying', '나는 중 (겉날개·크리에이티브)', 'select', { options: YES_NO }),
    F('on_ground', '땅에 서 있음', 'select', { options: YES_NO }),
    F('on_fire', '몸에 불이 붙음', 'select', { options: YES_NO }),
    F('in_water', '물속에 있음', 'select', { options: YES_NO }),
    F('fall_flying', '겉날개로 활공 중', 'select', { options: YES_NO }),
  ], (f) => nonEmpty({ flags: flagsOf(f, ['sneaking', 'sprinting', 'swimming', 'flying', 'on_ground', 'on_fire', 'in_water', 'fall_flying']) }));
  X('p_equipment', X_PLAYER, 'player', '플레이어가 들거나 입은 것', EQUIP_FIELDS, equipmentOf);
  X('p_effects', X_PLAYER, 'player', '플레이어에게 걸린 효과', [
    F('effects', '효과', 'effects', { placeholder: 'invisibility' }),
  ], (f) => nonEmpty({ effects: KINDS.effects.to(f.effects) }));
  X('p_mode', X_PLAYER, 'player', '게임 모드·레벨', [
    F('gamemode', '게임 모드', 'select', {
      options: [['', '상관없음'], ['survival', '서바이벌'], ['adventure', '모험'], ['creative', '크리에이티브'], ['spectator', '관전']],
    }),
    F('level', '최소 경험 레벨', 'min', { placeholder: '30' }),
  ], (f) => {
    const inner = nonEmpty({ gamemode: f.gamemode ? [f.gamemode] : undefined, level: min(f.level) });
    return inner ? { type_specific: Object.assign({ type: 'minecraft:player' }, inner) } : undefined;
  });
  X('p_vehicle', X_PLAYER, 'player', '플레이어가 타고 있는 것', [
    F('entity', '탈것 종류', 'entity', { placeholder: 'pig' }),
  ], (f) => nonEmpty({ vehicle: entity(f.entity) }));
  X('p_stepping', X_PLAYER, 'player', '플레이어가 밟고 있는 블록', [
    F('block', '블록', 'item', { placeholder: 'magma_block', list: 'blocks' }),
  ], (f) => { const b = ids(f.block); return b ? { stepping_on: { block: { blocks: b } } } : undefined; });
  X('w_weather', X_PLAYER, 'world', '날씨', [
    F('weather', '날씨', 'select', { options: [['clear', '맑음'], ['rain', '비 (천둥 포함)'], ['thunder', '천둥']] }),
  ], (f) => {
    const w = f.weather || 'clear';
    if (w === 'thunder') return { condition: 'minecraft:weather_check', thundering: true };
    return { condition: 'minecraft:weather_check', raining: w === 'rain' };
  });

  // 시간 조건은 26.2 에서 "어느 시계인지"가 더 필요한데, 그 버전용 파일을 만들 때 자동으로 붙는다.
  X('w_time', X_PLAYER, 'world', '시간 (낮·밤)', [
    F('time', '시간', 'select', { options: [['day', '낮'], ['night', '밤']] }),
  ], (f) => ({
    condition: 'minecraft:time_check',
    value: f.time === 'night' ? { min: 13000, max: 23000 } : { min: 0, max: 12000 },
    period: 24000,
  }));

  const X_TARGET = '대상 생명체';
  X('e_state', X_TARGET, 'entity', '대상의 상태', [
    F('baby', '새끼임', 'select', { options: YES_NO }),
    F('on_fire', '몸에 불이 붙음', 'select', { options: YES_NO }),
    F('on_ground', '땅에 서 있음', 'select', { options: YES_NO }),
    F('in_water', '물속에 있음', 'select', { options: YES_NO }),
    F('sneaking', '웅크리는 중', 'select', { options: YES_NO }),
    F('sprinting', '달리는 중', 'select', { options: YES_NO }),
    F('swimming', '헤엄치는 중', 'select', { options: YES_NO }),
    F('flying', '나는 중', 'select', { options: YES_NO }),
    F('fall_flying', '겉날개로 활공 중', 'select', { options: YES_NO }),
  ], (f) => nonEmpty({ flags: flagsOf(f, ['baby', 'on_fire', 'on_ground', 'in_water', 'sneaking', 'sprinting', 'swimming', 'flying', 'fall_flying']) }));
  X('e_equipment', X_TARGET, 'entity', '대상이 들거나 입은 것', EQUIP_FIELDS, equipmentOf);
  X('e_effects', X_TARGET, 'entity', '대상에게 걸린 효과', [
    F('effects', '효과', 'effects', { placeholder: 'weakness' }),
  ], (f) => nonEmpty({ effects: KINDS.effects.to(f.effects) }));
  X('e_distance', X_TARGET, 'entity', '대상까지의 거리', [
    F('min', '최소 거리 (블록)', 'int', { placeholder: '50' }),
    F('max', '최대 거리 (블록)', 'int', { placeholder: '' }),
    F('axis', '재는 방법', 'select', {
      options: [['absolute', '직선 거리'], ['horizontal', '수평 거리 (높이 차이는 무시)'], ['x', 'x축 차이 (동서)'], ['y', 'y축 차이 (높이)'], ['z', 'z축 차이 (남북)']],
    }),
  ], (f) => { const r = range(f.min, f.max); return r ? { distance: { [f.axis || 'absolute']: r } } : undefined; });
  X('e_location', X_TARGET, 'entity', '대상이 있는 곳', [
    F('dimension', '차원', 'id', { placeholder: 'the_nether', list: 'dimensions' }),
    F('biome', '생물 군계', 'item', { placeholder: 'desert', list: 'biomes' }),
    F('structure', '구조물', 'item', { placeholder: 'fortress', list: 'structures' }),
    F('box', '좌표 상자', 'box'),
  ], (f) => nonEmpty({ location: locationOf(f) }));

  // 세부 상태(NBT). 상태 목록은 화면이 고른 생명체에 맞춰 내놓고, 여기서는 고른 것을 글로 만든다.
  const NBT_SUFFIX = { B: 'b', s: 's', i: '', l: 'L', f: 'f', d: 'd' };

  /** 고른 상태 하나({ name, kind, value })를 "이름:값" 으로. 값이 비었거나 맞지 않으면 빈 글. */
  function stateNbt(state) {
    const kind = Array.isArray(state.kind) ? state.kind[0] : state.kind;
    const raw = String(state.value === undefined ? '' : state.value).trim();
    const name = /^[A-Za-z0-9_.+-]+$/.test(state.name) ? state.name : JSON.stringify(state.name);
    if (kind === 'b') return name + ':' + (raw === 'false' ? '0b' : '1b');
    if (raw === '') return '';
    if (kind === 'S' || kind === 'e') return name + ':' + JSON.stringify(raw);
    if (kind === 'E') return isNaN(Number(raw)) ? '' : name + ':' + Number(raw) + NBT_SUFFIX[state.kind[1]];
    if (kind in NBT_SUFFIX) return isNaN(Number(raw)) ? '' : name + ':' + Number(raw) + NBT_SUFFIX[kind];
    return name + ':' + raw; // 그 밖의 것은 적은 그대로
  }

  const NBT_HINT = '"{이름:값}" 꼴로 적습니다. 여러 개는 쉼표로: {powered:1b,Silent:1b}. 위에서 고른 상태와 함께 걸립니다.';
  const nbtOf = (f) => {
    const picked = (Array.isArray(f.states) ? f.states : []).map(stateNbt).filter(Boolean);
    const v = joinNbt(picked.length ? '{' + picked.join(',') + '}' : '', KINDS.nbt.to(f.nbt));
    return v ? { nbt: v } : undefined;
  };
  X('e_nbt', X_TARGET, 'entity', '대상의 세부 상태 (NBT)', [
    F('nbt', 'NBT 직접 적기 (선택)', 'nbt', { placeholder: '{VillagerData:{profession:"minecraft:farmer"}}', hint: NBT_HINT, wide: true }),
  ], nbtOf);
  X('p_nbt', X_PLAYER, 'player', '플레이어의 세부 상태 (NBT)', [
    F('nbt', 'NBT 직접 적기 (선택)', 'nbt', { placeholder: '{abilities:{flying:1b}}', hint: NBT_HINT, wide: true }),
  ], nbtOf);
  EXTRAS.e_nbt.states = true; // 화면에서 상태 고르기를 함께 보여 준다
  EXTRAS.p_nbt.states = true;

  const X_ITEM = '아이템';
  X('i_enchant', X_ITEM, 'item', '아이템의 마법 부여', [
    F('enchant', '마법 부여', 'id', { placeholder: 'silk_touch', list: 'enchantments' }),
    F('level', '최소 레벨', 'min', { placeholder: '1' }),
  ], (f) => itemWith('', f.enchant, f.level));
  X('i_count', X_ITEM, 'item', '아이템의 개수', [
    F('min', '최소 개수', 'int', { placeholder: '16' }),
    F('max', '최대 개수', 'int', { placeholder: '' }),
  ], (f) => nonEmpty({ count: range(f.min, f.max) }));

  X('d_type', '피해', 'damage', '피해 종류', [
    F('type', '종류', 'select', {
      options: [
        ['is_projectile', '발사체 (화살·삼지창 등)'], ['is_explosion', '폭발'], ['is_fire', '불·용암'],
        ['is_fall', '낙하'], ['is_lightning', '번개'], ['is_drowning', '익사'], ['is_freezing', '동결'],
        ['is_player_attack', '플레이어의 직접 공격'], ['mace_smash', '철퇴 내려찍기'],
        ['bypasses_armor', '방어구를 무시하는 피해'], ['bypasses_shield', '방패로 못 막는 피해'],
        ['bypasses_invulnerability', '무적도 뚫는 피해 (공허·/kill)'], ['no_knockback', '밀쳐내지 않는 피해'],
      ],
    }),
    F('expected', '맞아야 하나', 'select', { options: [['true', '이 종류여야 함'], ['false', '이 종류가 아니어야 함']] }),
  ], (f) => ({ tags: [{ id: 'minecraft:' + (f.type || 'is_projectile'), expected: f.expected !== 'false' }] }));

  // 근접 공격은 두 칸이 같은 생명체이고, 발사체일 때만 갈린다 (닿은 것 = 화살, 일으킨 쪽 = 쏜 생명체).
  X('d_direct', '피해', 'damage', '직접 닿은 것 (화살·삼지창·화염구 등)', [
    F('entity', '종류', 'entity', { placeholder: 'arrow' }),
  ], (f) => nonEmpty({ direct_entity: entity(f.entity) }));
  X('d_source', '피해', 'damage', '피해를 일으킨 쪽 (때리거나 쏜 생명체)', [
    F('entity', '종류', 'entity', { placeholder: 'skeleton' }),
  ], (f) => nonEmpty({ source_entity: entity(f.entity) }));

  X('d_is_direct', '피해', 'damage', '직접 때린 피해인지 (발사체·폭발이 아님)', [
    F('direct', '직접 때린 피해', 'yesno', { options: YES_NO.slice(1) }),
  ], (f) => nonEmpty({ is_direct: KINDS.yesno.to(f.direct) }));
  // 방패로 막았는지는 피해 조건의 바깥쪽에 있어, 기본 입력칸으로 둔다.
  for (const key of ['hurt_entity', 'entity_hurt_player']) {
    PRESETS[key].fields.push(F('blocked', '방패로 막았는지', 'yesno', { options: YES_NO, at: 'damage.blocked' }));
  }

  // ── 플레이어와 대상 모두에 쓰는 조건 ──
  const STATE_HINT = '"이름=값" 꼴. 여러 개는 쉼표로, 범위는 .. 으로: age=7, lit=true, level=3..8';
  const span = (f, a, b) => range(f[a], f[b]);

  /** 같은 조건을 플레이어용(p_)과 대상용(e_)으로 함께 등록한다. */
  function both(key, playerLabel, targetLabel, fields, build) {
    X('p_' + key, X_PLAYER, 'player', playerLabel, fields, build);
    X('e_' + key, X_TARGET, 'entity', targetLabel, fields, build);
  }

  both('env', '플레이어 주변 (밝기·하늘·블록·유체)', '대상 주변 (밝기·하늘·블록·유체)', [
    F('lightMin', '최소 밝기 (0~15)', 'int', { placeholder: '0' }),
    F('lightMax', '최대 밝기 (0~15)', 'int', { placeholder: '7' }),
    F('sky', '하늘이 보임', 'yesno', { options: YES_NO }),
    F('smokey', '모닥불 연기 속', 'yesno', { options: YES_NO }),
    F('block', '서 있는 자리의 블록' + ANY, 'item', { placeholder: 'water_cauldron', list: 'blocks' }),
    F('state', '그 블록의 상태 (선택)', 'states', { placeholder: 'level=3', hint: STATE_HINT }),
    F('fluid', '잠겨 있는 유체' + ANY, 'item', { placeholder: 'water', list: 'fluids' }),
  ], (f) => nonEmpty({
    location: nonEmpty({
      light: nonEmpty({ light: span(f, 'lightMin', 'lightMax') }),
      can_see_sky: KINDS.yesno.to(f.sky),
      smokey: KINDS.yesno.to(f.smokey),
      block: nonEmpty({ blocks: ids(f.block), state: KINDS.states.to(f.state) }),
      fluid: nonEmpty({ fluids: ids(f.fluid) }),
    }),
  }));
  both('movement', '플레이어의 움직임 (속도·낙하 거리)', '대상의 움직임 (속도·낙하 거리)', [
    F('speedMin', '최소 속도 (블록/초)', 'int', { placeholder: '10' }),
    F('speedMax', '최대 속도', 'int', { placeholder: '' }),
    F('hMin', '최소 수평 속도', 'int', { placeholder: '' }),
    F('hMax', '최대 수평 속도', 'int', { placeholder: '' }),
    F('vMin', '최소 수직 속도 (위가 +)', 'int', { placeholder: '' }),
    F('vMax', '최대 수직 속도', 'int', { placeholder: '' }),
    F('fallMin', '최소 낙하 거리 (블록)', 'int', { placeholder: '20' }),
    F('fallMax', '최대 낙하 거리', 'int', { placeholder: '' }),
  ], (f) => nonEmpty({
    movement: nonEmpty({
      speed: span(f, 'speedMin', 'speedMax'),
      horizontal_speed: span(f, 'hMin', 'hMax'),
      vertical_speed: span(f, 'vMin', 'vMax'),
      fall_distance: span(f, 'fallMin', 'fallMax'),
    }),
  }));
  both('passenger', '플레이어가 태우고 있는 것', '대상이 태우고 있는 것', [
    F('entity', '탄 것의 종류', 'entity', { placeholder: 'parrot' }),
  ], (f) => nonEmpty({ passenger: entity(f.entity) }));
  both('team', '플레이어의 팀', '대상의 팀', [
    F('team', '팀 이름', 'text', { placeholder: 'red', sample: 'red' }),
  ], (f) => nonEmpty({ team: KINDS.text.to(f.team) }));

  // ── 대상 전용 ──
  X('e_vehicle', X_TARGET, 'entity', '대상이 타고 있는 것', [
    F('entity', '탈것 종류', 'entity', { placeholder: 'horse' }),
  ], (f) => nonEmpty({ vehicle: entity(f.entity) }));
  X('e_stepping', X_TARGET, 'entity', '대상이 밟고 있는 블록', [
    F('block', '블록', 'item', { placeholder: 'magma_block', list: 'blocks' }),
    F('state', '그 블록의 상태 (선택)', 'states', { placeholder: 'lit=true', hint: STATE_HINT }),
  ], (f) => { const b = nonEmpty({ blocks: ids(f.block), state: KINDS.states.to(f.state) }); return b ? { stepping_on: { block: b } } : undefined; });
  X('e_target', X_TARGET, 'entity', '대상이 노리고 있는 것 (몬스터의 공격 목표)', [
    F('entity', '노리는 종류', 'entity', { placeholder: 'villager' }),
  ], (f) => nonEmpty({ targeted_entity: entity(f.entity) }));
  X('e_slime', X_TARGET, 'entity', '슬라임·마그마 큐브의 크기', [
    F('min', '최소 크기 (1 이 가장 작음)', 'int', { placeholder: '1' }),
    F('max', '최대 크기', 'int', { placeholder: '4' }),
  ], (f) => { const r = range(f.min, f.max); return r ? { type_specific: { type: 'minecraft:slime', size: r } } : undefined; });
  X('e_sheep', X_TARGET, 'entity', '양의 털이 깎였는지', [
    F('sheared', '털이 깎임', 'yesno', { options: YES_NO.slice(1) }),
  ], (f) => { const v = KINDS.yesno.to(f.sheared); return v === undefined ? undefined : { type_specific: { type: 'minecraft:sheep', sheared: v } }; });
  X('e_raider', X_TARGET, 'entity', '습격자 (대장·습격 중)', [
    F('captain', '대장 (현수막을 든 것)', 'yesno', { options: YES_NO }),
    F('raid', '습격에 참여 중', 'yesno', { options: YES_NO }),
  ], (f) => { const v = nonEmpty({ is_captain: KINDS.yesno.to(f.captain), has_raid: KINDS.yesno.to(f.raid) }); return v ? { type_specific: Object.assign({ type: 'minecraft:raider' }, v) } : undefined; });

  // ── 플레이어 전용 ──
  const playerOnly = (inner) => (inner ? { type_specific: Object.assign({ type: 'minecraft:player' }, inner) } : undefined);
  X('p_slots', X_PLAYER, 'player', '인벤토리에 든 것', [
    F('slot', '어느 칸', 'select', {
      options: [['hotbar.*', '핫바 아무 칸'], ['inventory.*', '가방 아무 칸 (핫바 제외)'], ['armor.*', '방어구 아무 칸'], ['enderchest.*', '엔더 상자 아무 칸'],
        ['weapon.mainhand', '주로 쓰는 손'], ['weapon.offhand', '반대 손'], ['player.cursor', '마우스로 집고 있는 것']],
    }),
    F('item', '아이템', 'item', { placeholder: 'totem_of_undying' }),
    F('min', '최소 개수', 'int', { placeholder: '1' }),
  ], (f) => { const it = item(f.item); return it ? { slots: { [f.slot || 'hotbar.*']: Object.assign(it, nonEmpty({ count: range(f.min) }) || {}) } } : undefined; });
  X('p_advancement', X_PLAYER, 'player', '다른 도전과제를 달성했는지', [
    F('id', '도전과제 id', 'id', { placeholder: 'minecraft:story/mine_diamond', hint: '이 팩의 도전과제는 "이름공간:id" 로 적습니다.' }),
    F('done', '달성 여부', 'yesno', { options: [['true', '달성했어야 함'], ['false', '달성하지 않았어야 함']] }),
  ], (f) => playerOnly(id(f.id) ? { advancements: { [id(f.id)]: f.done !== 'false' } } : undefined));
  X('p_recipe', X_PLAYER, 'player', '제작법을 해금했는지', [
    F('id', '제작법 id', 'id', { placeholder: 'diamond_pickaxe' }),
    F('done', '해금 여부', 'yesno', { options: [['true', '해금했어야 함'], ['false', '해금하지 않았어야 함']] }),
  ], (f) => playerOnly(id(f.id) ? { recipes: { [id(f.id)]: f.done !== 'false' } } : undefined));
  X('p_stat', X_PLAYER, 'player', '통계 수치', [
    F('type', '통계 종류', 'select', {
      options: [['custom', '일반 (점프·이동 거리 등)'], ['mined', '캔 블록'], ['crafted', '만든 아이템'], ['used', '쓴 아이템'], ['broken', '부순 도구'],
        ['picked_up', '주운 아이템'], ['dropped', '버린 아이템'], ['killed', '처치한 생명체'], ['killed_by', '나를 죽인 생명체']],
    }),
    F('stat', '대상 id', 'id', { placeholder: 'jump', sample: 'jump' }),
    F('min', '최소', 'int', { placeholder: '100' }),
    F('max', '최대', 'int', { placeholder: '' }),
  ], (f) => { const r = range(f.min, f.max); return playerOnly(id(f.stat) && r ? { stats: [{ type: 'minecraft:' + (f.type || 'custom'), stat: id(f.stat), value: r }] } : undefined); });
  X('p_looking', X_PLAYER, 'player', '플레이어가 바라보는 것', [
    F('entity', '바라보는 종류', 'entity', { placeholder: 'enderman' }),
  ], (f) => playerOnly(nonEmpty({ looking_at: entity(f.entity) })));
  const INPUTS = [['forward', '앞으로'], ['backward', '뒤로'], ['left', '왼쪽'], ['right', '오른쪽'], ['jump', '점프'], ['sneak', '웅크리기'], ['sprint', '달리기']];
  X('p_input', X_PLAYER, 'player', '누르고 있는 키', INPUTS.map(([key, label]) => F(key, label + ' 키', 'yesno', { options: YES_NO })),
    (f) => { const out = {}; for (const [key] of INPUTS) out[key] = KINDS.yesno.to(f[key]); return playerOnly(nonEmpty({ input: nonEmpty(out) })); });

  // ── 아이템 ──
  const pred = (key, value) => (value === undefined ? undefined : { predicates: { ['minecraft:' + key]: value } });
  X('i_durability', X_ITEM, 'item', '아이템의 내구도', [
    F('min', '남은 내구도 최소', 'int', { placeholder: '' }),
    F('max', '남은 내구도 최대', 'int', { placeholder: '10' }),
    F('dmin', '닳은 정도 최소', 'int', { placeholder: '' }),
    F('dmax', '닳은 정도 최대', 'int', { placeholder: '' }),
  ], (f) => pred('damage', nonEmpty({ durability: range(f.min, f.max), damage: range(f.dmin, f.dmax) })));
  X('i_potion', X_ITEM, 'item', '물약의 종류', [
    F('potion', '물약', 'item', { placeholder: 'strong_healing', list: 'potions', sample: 'healing' }),
  ], (f) => pred('potion_contents', ids(f.potion)));
  X('i_stored', X_ITEM, 'item', '마법이 부여된 책에 담긴 마법', [
    F('enchant', '마법 부여', 'id', { placeholder: 'mending', list: 'enchantments', sample: 'mending' }),
    F('level', '최소 레벨', 'min', { placeholder: '1' }),
  ], (f) => pred('stored_enchantments', id(f.enchant) ? [nonEmpty({ enchantments: id(f.enchant), levels: min(f.level) })] : undefined));
  X('i_custom', X_ITEM, 'item', '아이템의 사용자 지정 자료 (custom_data)', [
    F('nbt', 'NBT', 'nbt', { placeholder: '{my_item:1b}', wide: true, sample: '{my_item:1b}', hint: '명령어나 플러그인으로 만든 특수 아이템을 가려낼 때 씁니다. 적은 값이 들어 있기만 하면 통과합니다.' }),
  ], (f) => pred('custom_data', KINDS.nbt.to(f.nbt)));

  // ── 플레이어 기준의 상대 위치, 확률, 점수 ──
  const X_WORLD = '상대 위치·확률·점수';
  X('w_offset', X_WORLD, 'world', '플레이어 기준 몇 칸 떨어진 곳의 블록 (상대 위치)', [
    F('dx', 'x 로 몇 칸 (동 +, 서 −)', 'int', { placeholder: '0' }),
    F('dy', 'y 로 몇 칸 (위 +, 아래 −)', 'int', { placeholder: '-1' }),
    F('dz', 'z 로 몇 칸 (남 +, 북 −)', 'int', { placeholder: '0' }),
    F('block', '그 자리의 블록', 'item', { placeholder: 'magma_block', list: 'blocks' }),
    F('state', '그 블록의 상태 (선택)', 'states', { placeholder: 'lit=true', hint: STATE_HINT }),
    F('fluid', '그 자리의 유체 (선택)', 'item', { placeholder: 'lava', list: 'fluids' }),
  ], (f) => {
    const predicate = nonEmpty({ block: nonEmpty({ blocks: ids(f.block), state: KINDS.states.to(f.state) }), fluid: nonEmpty({ fluids: ids(f.fluid) }) });
    if (!predicate) return undefined;
    return clean({ condition: 'minecraft:location_check', offsetX: num(f.dx) || undefined, offsetY: num(f.dy) || undefined, offsetZ: num(f.dz) || undefined, predicate: predicate });
  });
  X('w_chance', X_WORLD, 'world', '확률 (일정 확률로만 통과)', [
    F('percent', '확률 (%)', 'int', { placeholder: '10' }),
  ], (f) => { const n = num(f.percent); return n > 0 && n <= 100 ? { condition: 'minecraft:random_chance', chance: n / 100 } : undefined; });
  X('w_score', X_WORLD, 'world', '스코어보드 점수', [
    F('objective', '목표 이름', 'text', { placeholder: 'kills', sample: 'kills' }),
    F('min', '최소 점수', 'int', { placeholder: '10' }),
    F('max', '최대 점수', 'int', { placeholder: '' }),
  ], (f) => { const o = KINDS.text.to(f.objective); const r = range(f.min, f.max); return o && r ? { condition: 'minecraft:entity_scores', entity: 'this', scores: { [o]: r } } : undefined; });
  X('w_reference', X_WORLD, 'world', '조건 파일 참조 (predicate)', [
    F('id', '조건 파일 id', 'id', { placeholder: 'mypack:is_raining', hint: '데이터팩의 predicate 폴더에 따로 만든 조건을 불러 씁니다.' }),
  ], (f) => (id(f.id) ? { condition: 'minecraft:reference', name: id(f.id) } : undefined));

  /** 이 조건에서 추가 조건을 붙일 수 있는 자리들. */
  function slotsOf(preset) {
    if (!preset || preset.trigger === 'impossible') return { player: false, entity: [], item: [] };
    const strip = (label) => label.replace(ANY, '');
    const of = (kind) => preset.fields.filter((f) => f.kind === kind).map((f) => [f.at || f.key, strip(f.label)]);
    const item = of('item').filter(([path]) => path !== 'biome' && path !== 'structure');
    // "아이템을 가짐"은 아이템 조건이 목록 안에 들어 있다.
    if (preset.trigger === 'inventory_changed') item.splice(0, item.length, ['items.0', '아이템']);
    return { player: true, entity: of('entity'), item: item, damage: preset.damage };
  }

  /** 이 조건에 넣을 수 있는 추가 조건. 화면의 선택 상자용: [{ group, options: [[key, label]] }] */
  function extraGroups(presetKey) {
    const slots = slotsOf(PRESETS[presetKey]);
    const groups = [];
    for (const [key, x] of Object.entries(EXTRAS)) {
      if (!extraPath(slots, x, null)) continue;
      let g = groups.find((y) => y.group === x.group);
      if (!g) groups.push(g = { group: x.group, options: [] });
      g.options.push([key, x.label]);
    }
    return groups;
  }

  /** 추가 조건이 붙을 자리. 붙일 수 없으면 빈 글. */
  function extraPath(slots, x, on) {
    if (x.slot === 'player' || x.slot === 'world') return slots.player ? 'player' : '';
    if (x.slot === 'damage') return slots.damage || '';
    const list = slots[x.slot] || [];
    if (list.length === 0) return '';
    return (list.find(([path]) => path === on) || list[0])[0];
  }

  /** b 의 내용을 a 에 겹쳐 넣는다. 양쪽 다 묶음(객체)이면 안쪽까지 합친다. */
  function merge(a, b) {
    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    const out = Object.assign({}, a);
    for (const [k, v] of Object.entries(b)) {
      if ((k === 'tags' || k === 'stats') && Array.isArray(out[k]) && Array.isArray(v)) out[k] = out[k].concat(v); // 피해 종류는 여러 개를 함께 건다
      else if (k === 'nbt' && typeof out[k] === 'string' && typeof v === 'string') out[k] = joinNbt(out[k], v); // NBT 도 이어 붙인다
      else out[k] = isObj(out[k]) && isObj(v) ? merge(out[k], v) : v;
    }
    return out;
  }

  /** 'items.0' 같은 경로의 자리에 값을 합쳐 넣는다. 숫자는 목록의 순서다. */
  function mergeAt(target, path, value) {
    const keys = path.split('.');
    let cur = target;
    for (let i = 0; i < keys.length - 1; i++) {
      if (typeof cur[keys[i]] !== 'object' || cur[keys[i]] === null) cur[keys[i]] = /^\d+$/.test(keys[i + 1]) ? [] : {};
      cur = cur[keys[i]];
    }
    const last = keys[keys.length - 1];
    const old = cur[last];
    cur[last] = old && typeof old === 'object' && !Array.isArray(old) ? merge(old, value) : value;
  }

  /** 조건 json(out)에 추가 조건들을 붙인다. extras: [{ type, on, fields }] */
  function applyExtras(presetKey, out, extras) {
    const slots = slotsOf(PRESETS[presetKey]);
    const cond = out.conditions || {};
    let player = {};
    const world = [];
    for (const ex of extras || []) {
      const x = EXTRAS[ex.type];
      if (!x) continue;
      const path = extraPath(slots, x, ex.on);
      if (!path) continue;
      const value = x.build(ex.fields || {});
      if (value === undefined) continue;
      if (x.slot === 'player') player = merge(player, value);
      else if (x.slot === 'world') world.push(value);
      else mergeAt(cond, path, value);
    }
    const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    if (Object.keys(player).length || world.length) {
      const whole = merge(isObj(cond.player) ? cond.player : {}, player);
      // 날씨는 생명체 조건 안에 못 넣어서, 조건 목록 형태로 바꿔 함께 적는다.
      if (world.length === 0) cond.player = whole;
      else {
        cond.player = Object.keys(whole).length
          ? [{ condition: 'minecraft:entity_properties', entity: 'this', predicate: whole }].concat(world)
          : world;
      }
    }
    if (Object.keys(cond).length) out.conditions = cond;
    return out;
  }

  /** 이 파일이 담고 있는 바닐라 트리거 이름들. */
  function coveredTriggers() {
    return Array.from(new Set(Object.values(PRESETS).map((p) => p.trigger))).sort();
  }

  /** 화면의 선택 상자용: [{ group, options: [[key, label]] }] */
  function presetGroups() {
    const groups = [];
    for (const [key, p] of Object.entries(PRESETS)) {
      let g = groups.find((x) => x.group === p.group);
      if (!g) groups.push(g = { group: p.group, options: [] });
      g.options.push([key, p.label]);
    }
    return groups;
  }

  const api = { PRESETS, EXTRAS, coveredTriggers, presetGroups, extraGroups, slotsOf, extraPath, applyExtras, merge, nbtProblem, stateNbt, id, list, ids, num, min, clean, nonEmpty, trigger };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AMPresets = api;
})(typeof window !== 'undefined' ? window : globalThis);
