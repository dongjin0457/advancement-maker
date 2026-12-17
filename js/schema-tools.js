// 마인크래프트 json 규격(schema.js)을 읽어 쓰는 도구.
// - 값이 규격에 맞는지 검사한다 (validate)
// - 1.21.11 모양의 값을 26.2 모양으로 바꾼다 (toNewer)
// - 편집 화면이 쓸 정보: 묶음의 항목들, 고를 수 있는 모양, 기본값
(function (root) {
  'use strict';

  const data = typeof module !== 'undefined' && module.exports ? require('./schema.js') : root.AMSchema;

  const strip = (s) => String(s).replace(/^minecraft:/, '');
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  function of(version) {
    return data[version];
  }

  /** 이름으로 가리키는 자료형을 실제 내용으로 바꾼다. */
  function deref(S, node) {
    let n = node;
    for (let i = 0; n && n.k === 'ref' && i < 50; i++) n = S.types[n.n];
    return n || { k: 'any' };
  }

  /** 가리키는 길 어딘가에 그 이름의 자료형이 있는지. */
  function passes(S, node, name) {
    let n = node;
    for (let i = 0; n && n.k === 'ref' && i < 50; i++) {
      if (n.n === name) return true;
      n = S.types[n.n];
    }
    return false;
  }

  /**
   * 다른 항목의 값에 따라 모양이 갈리는 자료형을 푼다.
   * ctx: { obj: 이 값이 들어 있는 묶음, key: 그 안에서의 이름, parent: 그 묶음의 ctx }
   */
  function resolveDisp(S, node, ctx) {
    let c = ctx;
    let target = c ? c.obj : undefined;
    for (const step of node.a) {
      if (step === '%parent') {
        c = c && c.parent;
        target = c ? c.obj : undefined;
      } else if (step === '%key') target = c ? c.key : undefined;
      else target = isObj(target) ? target[step] : undefined;
    }
    const table = S.disp[node.r] || {};
    let name;
    if (typeof target === 'string' && target !== '') name = table[strip(target)] || table['%unknown'] || table['%fallback'];
    else name = table['%none'] || table['%fallback'];
    return name ? { k: 'ref', n: name } : { k: 'any' };
  }

  /** 이름·갈림을 모두 풀어 실제 모양을 얻는다. */
  function resolve(S, node, ctx) {
    let n = deref(S, node);
    for (let i = 0; n.k === 'disp' && i < 10; i++) n = deref(S, resolveDisp(S, n, ctx));
    return n;
  }

  /** 묶음이 지금 가질 수 있는 항목들. fixed: 이름이 정해진 것, maps: 이름을 직접 정하는 것 */
  function fieldsOf(S, node, value, ctx) {
    const out = { fixed: [], maps: [] };
    collect(S, node, value, ctx, out, 0);
    return out;
  }

  function collect(S, node, value, ctx, out, depth) {
    if (depth > 12) return;
    const n = resolve(S, node, { obj: value, key: ctx ? ctx.key : undefined, parent: ctx });
    if (n.k === 'union') {
      // 펼쳐 넣는 자리의 여러 모양: 묶음인 것 중 지금 값과 가장 잘 맞는 것을 쓴다.
      const structs = n.m.filter((m) => resolve(S, m, { obj: value, parent: ctx }).k === 'struct');
      if (structs.length) collect(S, bestOf(S, structs, value, ctx), value, ctx, out, depth + 1);
      return;
    }
    if (n.k !== 'struct') return;
    for (const f of n.f) {
      if (f.sp) collect(S, f.sp, value, ctx, out, depth + 1);
      else if (f.mk) out.maps.push(f);
      else if (!out.fixed.some((x) => x.key === f.key)) out.fixed.push(f);
    }
  }

  /** 여러 모양 중 값과 가장 잘 맞는(문제가 가장 적은) 것. */
  function bestOf(S, members, value, ctx) {
    let best = members[0];
    let count = Infinity;
    for (const m of members) {
      const errs = [];
      check(S, m, value, ctx, '', errs, 0);
      // 겉모양(묶음·목록·글·숫자)부터 다른 것은 맨 뒤로 미룬다.
      const score = errs.length + (fitsKind(S, m, value, ctx, 0) ? 0 : 100000);
      if (score < count) {
        best = m;
        count = score;
        if (count === 0) break;
      }
    }
    return best;
  }

  /** 값의 겉모양이 이 자료형과 같은 종류인지. */
  function fitsKind(S, node, value, ctx, depth) {
    const n = resolve(S, node, ctx);
    switch (n.k) {
      case 'struct': return isObj(value);
      case 'list': return Array.isArray(value);
      case 'str': return typeof value === 'string';
      case 'num': return typeof value === 'number';
      case 'bool': return typeof value === 'boolean';
      case 'enum': return n.v.includes(value);
      case 'lit': return value === n.v;
      case 'union': return depth < 8 && n.m.some((m) => fitsKind(S, m, value, ctx, depth + 1));
      default: return true;
    }
  }

  function memberIndex(S, union, value, ctx) {
    return union.m.indexOf(bestOf(S, union.m, value, ctx));
  }

  // ── 검사 ─────────────────────────────────────────────────

  /** 규격에 맞지 않는 곳을 모은다. ['conditions.entity.type: …'] */
  function validate(S, node, value) {
    const errs = [];
    check(S, node, value, null, '', errs, 0);
    return errs;
  }

  function check(S, node, value, ctx, path, errs, depth) {
    if (depth > 60) return;
    const n = resolve(S, node, ctx);
    const here = path || '(맨 위)';
    switch (n.k) {
      case 'any':
        return;
      case 'union': {
        let best = null;
        let bestScore = Infinity;
        for (const m of n.m) {
          const e = [];
          check(S, m, value, ctx, path, e, depth + 1);
          if (e.length === 0) return;
          // 겉모양이 같은 쪽의 문제를 알려 준다.
          const score = e.length + (fitsKind(S, m, value, ctx, 0) ? 0 : 100000);
          if (score < bestScore) {
            best = e;
            bestScore = score;
          }
        }
        if (best) errs.push(...best);
        return;
      }
      case 'struct': {
        if (!isObj(value)) return void errs.push(here + ': 묶음 { } 이어야 합니다.');
        const fields = fieldsOf(S, n, value, ctx);
        const known = new Set();
        for (const f of fields.fixed) {
          known.add(f.key);
          const sub = path ? path + '.' + f.key : f.key;
          if (f.key in value) check(S, f.t, value[f.key], { obj: value, key: f.key, parent: ctx }, sub, errs, depth + 1);
          else if (!f.o) errs.push(sub + ': 꼭 있어야 하는 항목입니다.');
        }
        for (const key of Object.keys(value)) {
          if (known.has(key)) continue;
          const sub = path ? path + '.' + key : key;
          const map = fields.maps.find((m) => keyFits(S, m.mk, key));
          if (map) check(S, map.t, value[key], { obj: value, key: key, parent: ctx }, sub, errs, depth + 1);
          else errs.push(sub + ': 이 자리에 쓸 수 없는 항목입니다.');
        }
        return;
      }
      case 'list': {
        if (!Array.isArray(value)) return void errs.push(here + ': 목록 [ ] 이어야 합니다.');
        if (n.min !== undefined && value.length < n.min) errs.push(here + ': 적어도 ' + n.min + '개가 있어야 합니다.');
        if (n.max !== undefined && value.length > n.max) errs.push(here + ': 많아도 ' + n.max + '개까지입니다.');
        value.forEach((v, i) => check(S, n.t, v, ctx, path + '[' + i + ']', errs, depth + 1));
        return;
      }
      case 'str':
        if (typeof value !== 'string') errs.push(here + ': 글이어야 합니다.');
        return;
      case 'enum':
        if (!n.v.includes(value)) errs.push(here + ': ' + n.v.join(', ') + ' 중 하나여야 합니다.');
        return;
      case 'lit':
        if (value !== n.v) errs.push(here + ': ' + JSON.stringify(n.v) + ' 이어야 합니다.');
        return;
      case 'bool':
        if (typeof value !== 'boolean') errs.push(here + ': true 또는 false 여야 합니다.');
        return;
      case 'num':
        if (typeof value !== 'number' || !Number.isFinite(value)) return void errs.push(here + ': 숫자여야 합니다.');
        if (n.i && !Number.isInteger(value)) errs.push(here + ': 정수여야 합니다.');
        if (n.min !== undefined && value < n.min) errs.push(here + ': ' + n.min + ' 이상이어야 합니다.');
        if (n.max !== undefined && value > n.max) errs.push(here + ': ' + n.max + ' 이하여야 합니다.');
        return;
      default:
        return;
    }
  }

  function keyFits(S, keyNode, key) {
    const errs = [];
    check(S, keyNode, key, null, '', errs, 0);
    return errs.length === 0;
  }

  // ── 버전 변환 ────────────────────────────────────────────

  /**
   * 1.21.11 모양의 값을 26.2 모양으로 바꾼다. S 는 1.21.11 규격.
   * - 생명체 조건: { type, flags, … } → { "minecraft:entity_type", "minecraft:flags", … }
   * - 시간 조건: 어느 시계인지(clock)를 덧붙인다.
   */
  function toNewer(S, node, value) {
    return walk(S, node, value, null, 0);
  }

  function walk(S, node, value, ctx, depth) {
    if (depth > 60 || value === null || typeof value !== 'object') return value;
    const entity = S.roots.entity && passes(S, node, S.roots.entity);
    const n = resolve(S, node, ctx);
    if (n.k === 'union') return walk(S, bestOf(S, n.m, value, ctx), value, ctx, depth + 1);
    if (n.k === 'list' && Array.isArray(value)) return value.map((v) => walk(S, n.t, v, ctx, depth + 1));
    if (n.k !== 'struct' || !isObj(value)) return value;
    const fields = fieldsOf(S, n, value, ctx);
    let out = {};
    for (const [key, v] of Object.entries(value)) {
      const f = fields.fixed.find((x) => x.key === key) || fields.maps.find((m) => keyFits(S, m.mk, key));
      out[key] = f ? walk(S, f.t, v, { obj: value, key: key, parent: ctx }, depth + 1) : v;
    }
    if (entity) out = newEntity(out);
    if (out.condition === 'minecraft:time_check' && !out.clock) out = Object.assign({ clock: 'minecraft:overworld' }, out);
    return out;
  }

  function newEntity(old) {
    const out = {};
    for (const [key, v] of Object.entries(old)) {
      if (key === 'type') out['minecraft:entity_type'] = v;
      else if (key === 'type_specific' && isObj(v) && typeof v.type === 'string') {
        const rest = Object.assign({}, v);
        delete rest.type;
        // 26.2 에서 슬라임 조건의 이름이 바뀌었다.
        const kind = strip(v.type) === 'slime' ? 'cube_mob' : strip(v.type);
        out['minecraft:type_specific/' + kind] = rest;
      } else out[key.includes(':') ? key : 'minecraft:' + key] = v;
    }
    return out;
  }

  /** 값 안의 한 자리(path: 이름·순서의 목록)가 규격에서 어떤 자료형인지. 못 찾으면 null */
  function typeAt(S, node, value, path) {
    return at(S, node, value, path, null, 0);
  }

  function at(S, node, value, path, ctx, i) {
    const n = resolve(S, node, ctx);
    if (n.k === 'union') return at(S, bestOf(S, n.m, value, ctx), value, path, ctx, i);
    if (i === path.length) return n;
    const key = path[i];
    if (n.k === 'list' && Array.isArray(value)) return at(S, n.t, value[key], path, ctx, i + 1);
    if (n.k !== 'struct' || !isObj(value)) return null;
    const fields = fieldsOf(S, n, value, ctx);
    const f = fields.fixed.find((x) => x.key === key) || fields.maps.find((m) => keyFits(S, m.mk, key));
    return f ? at(S, f.t, value[key], path, { obj: value, key: key, parent: ctx }, i + 1) : null;
  }

  // ── 편집 화면용 ──────────────────────────────────────────

  /** 새로 넣을 때의 기본값. 꼭 있어야 하는 항목만 채운다. */
  function defaultValue(S, node, ctx, depth) {
    depth = depth || 0;
    const n = resolve(S, node, ctx);
    switch (n.k) {
      case 'struct': {
        const out = {};
        if (depth > 6) return out;
        // 갈림의 기준이 되는 항목이 먼저 채워지도록 두 번 훑는다.
        for (let pass = 0; pass < 2; pass++) {
          for (const f of fieldsOf(S, n, out, ctx).fixed) {
            if (f.o || f.key in out) continue;
            out[f.key] = defaultValue(S, f.t, { obj: out, key: f.key, parent: ctx }, depth + 1);
          }
        }
        return out;
      }
      case 'list': return [];
      case 'union': return defaultValue(S, n.m[0], ctx, depth + 1);
      case 'str': return '';
      case 'enum': return n.v[0];
      case 'lit': return n.v;
      case 'bool': return false;
      case 'num': return n.min !== undefined && n.min > 0 ? n.min : 0;
      default: return {};
    }
  }

  const api = { data, of, deref, resolve, fieldsOf, memberIndex, validate, toNewer, typeAt, defaultValue, keyFits, strip };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AMSchemaTools = api;
})(typeof window !== 'undefined' ? window : globalThis);
