'use strict';

let DATA = null;
let COLORS = {};
let TAGCOLOR = {};        // Tag name -> "rgb(...)"
let COMPONENT_TAGS = [];  // recipe-able tags excluding "Any"
let IV = '';              // (unused) icon URL suffix; kept empty — caching handled by the host

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const esc = s => (s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rgb = c => Array.isArray(c) ? `rgb(${c[0]},${c[1]},${c[2]})` : c;

// ---------------------------------------------------------------------------
// Markup rendering: [name:colorkey] and [name] -> colored span
// ---------------------------------------------------------------------------
const MARKUP_RE = /\[([^\]:]+)(?::([^\]]+))?\]/g;
function colorFor(key) {
  if (!key) return null;
  const k = String(key).toLowerCase();
  if (COLORS[k]) return rgb(COLORS[k]);
  return null;
}
function renderMarkup(str) {
  if (!str) return '';
  let out = '', last = 0, m;
  MARKUP_RE.lastIndex = 0;
  while ((m = MARKUP_RE.exec(str)) !== null) {
    out += esc(str.slice(last, m.index));
    last = m.index + m[0].length;
    const name = m[1];
    const key = m[2] != null ? m[2] : name;
    const col = colorFor(key);
    const text = name.replace(/_/g, ' ');
    // class="mk" marks text that came from a [markup] token (a damage type /
    // keyword), so linkify can tell it apart from bare prose (see linkify).
    if (col) out += `<span class="mk" style="color:${col};font-weight:600">${esc(text)}</span>`;
    else out += `<span class="mk" style="font-weight:600">${esc(text)}</span>`;
  }
  out += esc(str.slice(last));
  return out.replace(/\n/g, '<br>');
}

// Plain-text version of a markup string, for search haystacks: turns
// [Nature:nature] -> "Nature" and [some_name] -> "some name", mirroring
// renderMarkup's visible text. Without this, a token's ":colorkey]" sits
// between words, so a phrase query like "Nature spells" never matches.
function stripMarkup(str) {
  return (str || '').replace(MARKUP_RE, (_, name) => name.replace(/_/g, ' '));
}

// ---------------------------------------------------------------------------
// Small UI builders
// ---------------------------------------------------------------------------
function tagPill(name) {
  const col = TAGCOLOR[name] || 'var(--muted)';
  return `<span class="tag-pill" style="color:${col}">${esc(name)}</span>`;
}
function iconImg(cat, item) {
  if (item.has_icon === false) {
    return `<div class="icon placeholder">✦</div>`;
  }
  return `<img class="icon" loading="lazy" src="icons/${cat}/${esc(item.icon)}${IV}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'icon placeholder',textContent:'✦'}))">`;
}

function recipeChips(recipe) {
  return recipe.map(([tag, n]) => {
    if (tag === 'Any') return `<span class="req any"><span class="n">${n}×</span> Any</span>`;
    const col = TAGCOLOR[tag] || 'var(--muted)';
    return `<span class="req" style="color:${col}"><span class="n">${n}×</span> ${esc(tag)}</span>`;
  }).join('');
}

// --- Summoned-unit stat sheets ---------------------------------------------
let UNITS = {};
// A unit's icon is a spritesheet; show its looping idle animation (last row of
// frames) in pure CSS via background-position. ctxClass supplies the size (--d).
function unitSprite(u, ctxClass) {
  if (!u) return `<div class="sprite ${ctxClass}"></div>`;
  const cols = u.cols || 1, rows = u.rows || 1;
  const anim = cols > 1 ? ' c' + cols : '';
  return `<div class="sprite ${ctxClass}${anim}" style="--cols:${cols};--rows:${rows};background-image:url(icons/units/${esc(u.icon)})"></div>`;
}
function summonRow(summons, poolSummons) {
  const unitChips = (summons || []).map(n => `<span class="summon-chip" data-unit="${esc(n)}" tabindex="0">${unitSprite(UNITS[n], 'chip-sprite')}${esc(n)}</span>`);
  // A summon that draws a random member of a named roster (Summon Wizard) links
  // to the pool, which the Monsters tab can filter to. Labeled "Any Wizard".
  const poolChips = (poolSummons || []).map(p => `<span class="pool-chip" data-pool="${esc(p)}" tabindex="0" title="Show all ${esc(p)}s in the Monsters tab">Any ${esc(p)}</span>`);
  const chips = [...poolChips, ...unitChips];
  if (!chips.length) return '';
  return `<div class="summon-row"><span class="section-label">Summons</span><div class="summon-chips">${chips.join('')}</div></div>`;
}
// --- "Summons unit with tag" filter (Spells and Equipment tabs) ---
// The units a spell/item can put on the board: its summon chips (which already
// include upgrade-unlocked summons, §5) plus every member of a random pool it
// draws from — Summon Wizard can roll a Nature wizard, so it "can summon" one.
const SUMMON_UNITS = new Map();
function summonUnits(entry) {
  let units = SUMMON_UNITS.get(entry);
  if (!units) {
    const names = new Set(entry.summons || []);
    for (const p of entry.pool_summons || []) for (const n of DATA.pools[p] || []) names.add(n);
    units = [...names].map(n => UNITS[n]).filter(Boolean);
    SUMMON_UNITS.set(entry, units);
  }
  return units;
}
function unitHasTags(u, tags) {
  for (const t of tags) if (!u.tags.includes(t)) return false;
  return true;
}
// One unit the entry can summon carries every tag in `tags`.
const summonsTagged = (entry, tags) => summonUnits(entry).some(u => unitHasTags(u, tags));
// Outline the summon / pool chips that satisfy the active filter, so it's
// visible *why* a card matched (Darkness is in for Nature via Werewolf).
function markSummonMatches(card, tags) {
  const hit = n => UNITS[n] && unitHasTags(UNITS[n], tags);
  card.querySelectorAll('.summon-chip').forEach(c => c.classList.toggle('match', !!hit(c.dataset.unit)));
  card.querySelectorAll('.pool-chip').forEach(c => c.classList.toggle('match', (DATA.pools[c.dataset.pool] || []).some(hit)));
}
// The filter's chips: only tags some unit summonable from `entries` carries.
function buildSummonTagChips(container, entries, noun, onChange) {
  const tags = [...new Set(entries.flatMap(e => summonUnits(e).flatMap(u => u.tags)))].sort();
  return buildChips(container, tags, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    title: t => `${noun} that can summon a ${t} unit`,
    onChange
  });
}
// One steps() keyframe per distinct idle-frame count (idle loops at 5fps).
function injectSpriteKeyframes() {
  const sheets = [...Object.values(UNITS), ...((DATA && DATA.costumes) || [])];
  const counts = new Set(sheets.map(u => u.cols || 1).filter(c => c > 1));
  let css = '';
  for (const n of counts) {
    css += `@keyframes spr${n}{to{background-position-x:calc(${n} * var(--d) * -1)}}`;
    css += `.sprite.c${n}{animation:spr${n} ${(n * 0.2).toFixed(1)}s steps(${n}) infinite}`;
  }
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
}
// The game's anti-stunlock rule for units with gets_clarity (every multi-tile unit,
// the Mordred forms, the wizard): not a buff, so the game lists it nowhere. Worded
// from Level.py — apply_buff refuses a stun while stunned / a silence while
// silenced, and Stun/Silence.on_unapplied grant 1 turn of Clarity (StunImmune).
// Older datasets carry neither field, and then there's simply no line.
function clarityPassive(u, linked) {
  if (!u.clarity) return '';
  const t = DATA.clarity_buff;
  const word = linked && t
    ? `<span class="xref" data-k="buff" ${buffDataAttrs(t.name, t)} tabindex="0">${esc(t.name)}</span>`
    : `<span class="mk" style="font-weight:600">Clarity</span>`;
  return `<div class="upass">${renderMarkup("Can't be [stunned] while already stunned, or [silenced] while already silenced. When either ends, gains ")}${word} for 1 turn</div>`;
}

function renderUnitSheet(name) {
  const u = UNITS[name];
  if (!u) return `<div class="unit-sheet"><div class="uname">${esc(name)}</div><div class="udesc">No stat sheet available.</div></div>`;
  const hp = u.hp ? `${u.hp} HP` : 'HP varies';
  const flags = [u.flying && 'Flying', u.stationary && 'Immobile', u.burrowing && 'Burrowing'].filter(Boolean);
  const resists = Object.entries(u.resists).sort((a, b) => b[1] - a[1])
    .map(([t, v]) => `<span class="ures" style="color:${TAGCOLOR[t] || 'var(--muted)'}">${v > 0 ? '' : ''}${v}% ${esc(t)}</span>`).join('');
  const abilities = u.abilities.map(a => {
    const bits = [];
    if (a.damage) bits.push(`<span class="udmg">${a.damage}${a.damage_type ? ' ' + a.damage_type.join('/') : ''} dmg</span>`);
    if (a.range && a.range > 1.5) bits.push(`rng ${Math.round(a.range)}`);
    else if (a.melee) bits.push('melee');
    if (a.radius) bits.push(`rad ${a.radius}`);
    if (a.cool_down) bits.push(`cd ${a.cool_down}`);
    if (a.hp_cost) bits.push(`${a.hp_cost} hp`);
    if (a.quick_cast) bits.push('quick');
    return `<div class="uab"><span class="uabn">${esc(a.name)}</span>${bits.length ? ` <span class="ubits">${bits.join(' · ')}</span>` : ''}${a.desc ? `<div class="udesc">${renderMarkup(a.desc)}</div>` : ''}</div>`;
  }).join('');
  const passives = u.passives.map(p => `<div class="upass">${renderMarkup(p)}</div>`).join('')
    + clarityPassive(u, false);
  return `<div class="unit-sheet">
    <div class="uhead">
      ${unitSprite(u, 'uicon-sprite')}
      <div class="uhmeta">
        <div class="uname">${esc(u.name)}</div>
        <div class="card-meta">${u.tags.map(tagPill).join('')}</div>
      </div>
    </div>
    <div class="uline"><span class="uhp">❤ ${hp}</span>${u.shields ? `<span class="ush">◆ ${u.shields} SH</span>` : ''}${flags.length ? `<span class="uflags">${flags.join(' · ')}</span>` : ''}</div>
    ${resists ? `<div class="uresists">${resists}</div>` : ''}
    ${abilities ? `<div class="usec">Abilities</div>${abilities}` : ''}
    ${passives ? `<div class="usec">Passives</div>${passives}` : ''}
  </div>`;
}

// Shared floating tooltip
let unitTip = null;
let DRAGGING = false;   // suppress hover tooltips while a component is being dragged
function ensureTip() {
  if (!unitTip) { unitTip = el('div', 'unit-tip'); unitTip.style.display = 'none'; document.body.appendChild(unitTip); }
  return unitTip;
}
function positionTip(x, y) {
  const t = unitTip, pad = 8, gap = 14;
  const w = t.offsetWidth, h = t.offsetHeight;
  let nx = x + gap, ny = y + gap;
  if (nx + w > window.innerWidth - pad) nx = x - w - gap;
  if (nx < pad) nx = pad;
  if (ny + h > window.innerHeight - pad) ny = window.innerHeight - h - pad;
  if (ny < pad) ny = pad;
  t.style.left = nx + 'px'; t.style.top = ny + 'px';
}
function showTip(html, x, y) {
  if (DRAGGING) return;
  const t = ensureTip();
  t.innerHTML = html;
  t.style.display = 'block';
  positionTip(x, y);
}
function hideTip() { if (unitTip) unitTip.style.display = 'none'; }

const TIP_SELECTOR = '.summon-chip, [data-eqtip], [data-comptip], .xref';
function tipTrigger(target) { return target.closest && target.closest(TIP_SELECTOR); }
function tipHtml(node) {
  if (node.dataset.unit != null) return renderUnitSheet(node.dataset.unit);
  if (node.dataset.eqtip != null) return renderEquipSheet(node.dataset.eqtip);
  if (node.dataset.comptip != null) return renderComponentSheet(node.dataset.comptip);
  if (node.classList && node.classList.contains('xref')) {
    const k = node.dataset.k, n = node.dataset.n;
    if (k === 'spell' && node.dataset.upgrade) return renderUpgradeSheet(n, node.dataset.upgrade);
    if (k === 'spell') return renderSpellSheet(n);
    if (k === 'equipment') return renderEquipSheet(n);
    if (k === 'unit') return renderUnitSheet(n);
    if (k === 'buff') return buffSheetFromNode(node);
  }
  return null;
}
function wireTooltips() {
  document.addEventListener('mouseover', e => {
    const c = tipTrigger(e.target);
    if (c) { const h = tipHtml(c); if (h) showTip(h, e.clientX, e.clientY); }
  });
  document.addEventListener('mousemove', e => {
    if (unitTip && unitTip.style.display === 'block' && tipTrigger(e.target)) positionTip(e.clientX, e.clientY);
  });
  document.addEventListener('mouseout', e => {
    if (tipTrigger(e.target)) hideTip();
  });
  // touch / keyboard / navigation
  document.addEventListener('click', e => {
    const pc = e.target.closest && e.target.closest('.pool-chip');
    if (pc) { e.preventDefault(); hideTip(); gotoPool(pc.dataset.pool); return; }
    const xr = e.target.closest && e.target.closest('.xref');
    if (xr) {
      e.preventDefault();
      // Buffs have no card to navigate to — toggle their glossary tooltip instead.
      if (xr.dataset.k === 'buff') {
        if (unitTip && unitTip.style.display === 'block') hideTip();
        else { const r = xr.getBoundingClientRect(); showTip(buffSheetFromNode(xr), e.clientX || r.left + 20, e.clientY || r.bottom); }
        return;
      }
      hideTip(); gotoEntry(xr.dataset.k, xr.dataset.n); return;
    }
    const c = tipTrigger(e.target);
    if (c) {
      // component tile → let the build handler assign/pick; hover already showed the effect
      if (c.dataset.comptip != null) { hideTip(); return; }
      // summon chip → jump to the full monster entry; equipment-name preview → toggle tip
      if (c.dataset.unit != null) { hideTip(); gotoEntry('unit', c.dataset.unit); return; }
      const h = tipHtml(c);
      if (unitTip && unitTip.style.display === 'block') hideTip();
      else if (h) { const r = c.getBoundingClientRect(); showTip(h, e.clientX || r.left + 20, e.clientY || r.bottom); }
    } else hideTip();
  });
  document.addEventListener('focusin', e => {
    const c = tipTrigger(e.target);
    if (c) { const h = tipHtml(c); if (h) { const r = c.getBoundingClientRect(); showTip(h, r.left, r.bottom); } }
  });
  document.addEventListener('scroll', hideTip, true);
}
// Equipment's "Attributes:" section, as the game's examine panel lists it.
function attrPills(attrs) {
  const pills = Object.entries(attrs || {}).map(([k, v]) => `<span class="stat">${STAT_LABEL[k] || k} <b>${v}</b></span>`).join('');
  return pills ? `<div class="stats" style="margin-top:6px">${pills}</div>` : '';
}
function renderEquipSheet(name) {
  const e = EQ_BY_NAME[name];
  if (!e) return `<div class="unit-sheet"><div class="uname">${esc(name)}</div></div>`;
  const desc = e.desc ? `<div class="udesc">${renderMarkup(e.desc)}</div>` : '';
  const bonuses = e.bonuses.length ? `<div class="bonuses">${e.bonuses.map(b => `<div class="b">${renderMarkup(b)}</div>`).join('')}</div>` : '';
  return `<div class="unit-sheet">
    <div class="uhead">
      <img class="uicon" src="icons/equipment/${esc(e.icon)}${IV}" onerror="this.style.visibility='hidden'">
      <div class="uhmeta">
        <div class="uname">${esc(e.name)}</div>
        <div class="card-meta"><span class="badge slot">${esc(e.slot)}</span>${e.tags.map(tagPill).join('')}</div>
      </div>
    </div>
    ${desc}${bonuses}${attrPills(e.attributes)}
  </div>`;
}
function renderComponentSheet(name) {
  const c = CP_BY_NAME[name];
  if (!c) return `<div class="unit-sheet"><div class="uname">${esc(name)}</div></div>`;
  const badges = `<span class="badge">Tier ${c.tier}</span>`
    + (c.on_craft ? '<span class="badge oncraft">On Craft</span>' : '')
    + (c.on_pickup && !c.on_craft ? '<span class="badge onpickup">On Pickup</span>' : '')
    + (c.rare ? '<span class="badge">rare</span>' : '');
  const desc = c.desc ? `<div class="udesc">${linkify(renderMarkup(c.desc), c.refs, c.btips)}</div>` : '';
  return `<div class="unit-sheet">
    <div class="uhead">
      <img class="uicon" src="icons/components/${esc(c.icon)}${IV}" onerror="this.style.visibility='hidden'">
      <div class="uhmeta">
        <div class="uname">${esc(c.name)}</div>
        <div class="card-meta">${badges}${c.tags.map(tagPill).join('')}</div>
      </div>
    </div>
    ${desc}
  </div>`;
}
let SPELL_BY_NAME = {};
function renderSpellSheet(name) {
  const s = SPELL_BY_NAME[name];
  if (!s) return `<div class="unit-sheet"><div class="uname">${esc(name)}</div></div>`;
  const stats = Object.entries(s.stats).map(([k, v]) => `<span class="stat">${STAT_LABEL[k] || k} <b>${v}</b></span>`).join('');
  return `<div class="unit-sheet">
    <div class="uhead">
      <img class="uicon" src="icons/spells/${esc(s.icon)}${IV}" onerror="this.style.visibility='hidden'">
      <div class="uhmeta">
        <div class="uname">${esc(s.name)}</div>
        <div class="card-meta">${s.forbidden ? `<span class="badge level forbidden">Forbidden</span>` : `<span class="badge level" style="background:${TAGCOLOR[s.tags[0]] || '#2a3550'};color:#0c0e14">${s.level} SP</span>`}${s.tags.map(tagPill).join('')}</div>
      </div>
    </div>
    ${s.desc ? `<div class="udesc">${renderMarkup(s.desc)}</div>` : ''}
    ${stats ? `<div class="stats" style="margin-top:6px">${stats}</div>` : ''}
  </div>`;
}
// An upgrade has no card of its own; it shows a sheet built from its parent spell's
// icon plus the upgrade's own name, SP cost, and description.
function renderUpgradeSheet(spellName, upgradeName) {
  const s = SPELL_BY_NAME[spellName];
  const u = s && (s.upgrades || []).find(u => u.name === upgradeName);
  if (!u) return renderSpellSheet(spellName);
  return `<div class="unit-sheet">
    <div class="uhead">
      <img class="uicon" src="icons/spells/${esc(s.icon)}${IV}" onerror="this.style.visibility='hidden'">
      <div class="uhmeta">
        <div class="uname">${esc(u.name)}</div>
        <div class="card-meta"><span class="badge level" style="background:${TAGCOLOR[s.tags[0]] || '#2a3550'};color:#0c0e14">${u.level} SP</span><span class="badge">${esc(s.name)} upgrade</span></div>
      </div>
    </div>
    ${u.desc ? `<div class="udesc">${renderMarkup(u.desc)}</div>` : ''}
  </div>`;
}

// Buffs are named status effects with no card of their own — hover-only glossary.
// The description + color are resolved per reference site (the actual class and
// args the source applies) and embedded on each link, so RegenBuff(1) vs
// RegenBuff(10) each show their own value. renderBuffSheet reads them off the node.
// t = the btips entry: {desc, color, stack?, type?, up?, stack_up?, on?}. stack/type
// are the game's own labels (Buff.get_stacking_label / get_buff_type_label), absent
// for passives and item effects — the game shows neither for those. `on` = the units
// it's applied to when the card only gives it to a unit its code builds (Mordred's
// transform gives Mordred, Unbound Clarity) rather than to itself or its targets.
function renderBuffSheet(name, t) {
  const col = t.color ? rgb(t.color) : '#fff';
  const badge = t.type ? t.type.toLowerCase() : 'buff';
  // Worded as the game's examine panel words it ("Stack Type: Intensity").
  const stack = t.stack
    ? `<div class="buff-stack">Stack Type: ${esc(t.stack)}${
        (t.stack_up || []).map(([up, lbl]) => `<div class="muted">${esc(up)}: ${esc(lbl)}</div>`).join('')}</div>`
    : '';
  const up = t.up ? `<div class="buff-stack muted">Requires ${esc(t.up)}</div>` : '';
  const on = (t.on || []).length ? `<div class="buff-stack">Applied to ${esc(t.on.join(', '))}</div>` : '';
  return `<div class="unit-sheet buff-sheet">
    <div class="uhead">
      <div class="uhmeta">
        <div class="uname" style="color:${col}">${esc(name)}</div>
        <div class="card-meta"><span class="badge">${esc(badge)}</span></div>
      </div>
    </div>
    ${t.desc ? `<div class="udesc">${renderMarkup(t.desc)}</div>` : ''}${on}${stack}${up}
  </div>`;
}
// The btips entry, embedded on each buff link/chip so every reference site shows the
// values it actually applies (RegenBuff(1) vs RegenBuff(10)).
function buffDataAttrs(name, t) {
  t = t || {};
  let a = `data-n="${esc(name)}"`;
  if (t.desc) a += ` data-desc="${esc(t.desc)}"`;
  if (t.color) a += ` data-color="${esc(t.color.join(','))}"`;
  if (t.stack) a += ` data-stack="${esc(t.stack)}"`;
  if (t.type) a += ` data-type="${esc(t.type)}"`;
  if (t.up) a += ` data-up="${esc(t.up)}"`;
  if (t.stack_up) a += ` data-stack-up="${esc(JSON.stringify(t.stack_up))}"`;
  if (t.on) a += ` data-on="${esc(JSON.stringify(t.on))}"`;
  return a;
}
function buffSheetFromNode(node) {
  const d = node.dataset;
  return renderBuffSheet(d.n, {
    desc: d.desc || '',
    color: d.color ? d.color.split(',').map(Number) : null,
    stack: d.stack, type: d.type, up: d.up,
    stack_up: d.stackUp ? JSON.parse(d.stackUp) : null,
    on: d.on ? JSON.parse(d.on) : null,
  });
}
// Every buff/debuff the card applies (extract.py card_effects). Most never appear by
// name in the card's text ("blinds", "poisons"), so this row is where they show up.
// Chips are .xref buff nodes, so hover/tap-to-toggle comes from the existing wiring.
// A buff the card only gives to a unit it builds names that unit on the chip itself
// ("Clarity → Mordred, Unbound"): bare, it reads as Mordred having Clarity.
function effectsRow(effects, btips) {
  if (!effects || !effects.length) return '';
  const chips = effects.map(n => {
    const t = (btips || {})[n] || {};
    // No color set: white, as the game's Buff.get_tooltip_color falls back to.
    const dot = `<i class="buff-dot" style="background:${t.color ? rgb(t.color) : '#fff'}"></i>`;
    const on = (t.on || []).length ? ` <span class="buff-on">→ ${esc(t.on.join(', '))}</span>` : '';
    return `<span class="xref buff-chip" data-k="buff" ${buffDataAttrs(n, t)} tabindex="0">${dot}${esc(n)}${on}</span>`;
  });
  return `<div class="summon-row effects-row"><span class="section-label">Effects</span><div class="summon-chips">${chips.join('')}</div></div>`;
}

// Cross-reference linking ---------------------------------------------------
// refs = [[displayName, kind], …] this entity references (from AST analysis).
// We only linkify names that are CONFIRMED references, located by position in
// the rendered text — so no false positives from common words.
// btips = {buffName: {desc, color}} resolved per entity; embedded on buff links so
// each tooltip reflects the value that entity actually applies.
function linkify(html, refs, btips) {
  if (!html || !refs || !refs.length) return html;
  const kindOf = {}, canonOf = {};   // exact name -> kind; lowercased -> canonical name
  for (const [n, k] of refs) { kindOf[n] = k; canonOf[n.toLowerCase()] = n; }
  const names = refs.map(r => r[0]).sort((a, b) => b.length - a.length);
  // Case-insensitive so a buff written lower-case links (the game's SimpleCurse
  // renders "Apply conductivity …" for the buff "Conductivity"). A trailing plural
  // is also allowed so "Summon 3 Ash Imps" / "Fae Thorns" link to the singular
  // unit. The base + plural are captured separately; the canonical name is resolved
  // per match, and non-buff kinds are still required to match case-exactly below.
  const re = new RegExp('(?<![A-Za-z])(' + names.map(escapeRegex).join('|') + ')(e?s)?(?![A-Za-z])', 'gi');
  const buffSpan = (text, base) =>
    `<span class="xref" data-k="buff" ${buffDataAttrs(base, btips && btips[base])}>${text}</span>`;
  // Only touch text between tags so we never corrupt existing markup/attributes.
  // Track depth inside renderMarkup's class="mk" spans ([markup] tokens). The game
  // writes buff keywords in markup too (e.g. [Shared Pain:blood]), so being inside
  // markup isn't itself disqualifying — we only skip a buff whose name is ALSO a
  // Tag (damage type/element): inside a [Poison] token that's the damage type, not
  // the Poison status. Non-tag buff names still link anywhere.
  let mkDepth = 0;
  return html.split(/(<[^>]+>)/).map(seg => {
    if (!seg) return seg;
    if (seg[0] === '<') {
      if (seg.startsWith('<span class="mk"')) mkDepth++;
      else if (mkDepth && seg === '</span>') mkDepth--;
      return seg;
    }
    const inMarkup = mkDepth > 0;
    return seg.replace(re, (full, base, plural) => {
      const canon = kindOf[base] ? base : canonOf[base.toLowerCase()];
      const kind = kindOf[canon];
      if (!kind) return full;
      if (kind === 'buff') {
        // Don't pluralize status names ("Poisons" the verb isn't the Poison buff).
        if (plural) return full;
        return (inMarkup && TAGCOLOR[canon]) ? full : buffSpan(full, canon);
      }
      // Units/spells/equipment link only on an exact-case match — case-folding
      // them would wrongly link common lowercase words to unit/spell names.
      if (base !== canon) return full;
      return `<span class="xref" data-k="${kind}" data-n="${esc(canon)}">${full}</span>`;
    });
  }).join('');
}

// Stat search (modifies / scales-with) -------------------------------------
let STAT_META = {};   // stat key -> display label
const STAT_SYNONYMS = {
  damage: ['damage', 'dmg'],
  range: ['range', 'rng'],
  radius: ['radius', 'aoe', 'area', 'blast'],
  duration: ['duration', 'turns'],
  max_charges: ['max charges', 'charges', 'charge'],
  minion_damage: ['minion damage', 'minion dmg', 'summon damage'],
  minion_health: ['minion health', 'minion hp', 'summon hp', 'summon health'],
  minion_duration: ['minion duration', 'summon duration'],
  minion_range: ['minion range', 'summon range'],
  num_summons: ['num summons', 'summons', 'number of summons'],
  num_targets: ['num targets', 'targets', 'number of targets'],
  shields: ['shields', 'shield', 'sh'],
  heal: ['heal', 'healing'],
  hp_cost: ['hp cost', 'health cost', 'life cost'],
  max_channel: ['max channel', 'channel', 'channeling'],
  cascade_range: ['cascade range', 'cascade', 'chain'],
  shot_cooldown: ['shot cooldown', 'shot cd'],
  strikechance: ['strike chance', 'strikechance', 'accuracy', 'hit chance'],
  cooldown: ['cooldown', 'cd'],
};
function statMatches(q) {
  const starts = [], incl = [];
  for (const stat of Object.keys(STAT_META)) {
    const cand = [stat.replace(/_/g, ' '), (STAT_META[stat] || '').toLowerCase(), ...(STAT_SYNONYMS[stat] || [])];
    let best = 2;
    for (const c of cand) { if (c.startsWith(q)) { best = 0; break; } if (c.includes(q)) best = Math.min(best, 1); }
    if (best === 0) starts.push(stat); else if (best === 1) incl.push(stat);
  }
  return [...starts, ...incl].slice(0, 6);
}
function buildStatSuggestions(q, dataset) {
  const out = [];
  for (const stat of statMatches(q)) {
    const label = STAT_META[stat] || stat;
    const modN = dataset.reduce((a, it) => a + (it.mod_stats.includes(stat) ? 1 : 0), 0);
    const useN = dataset.reduce((a, it) => a + (it.use_stats.includes(stat) ? 1 : 0), 0);
    if (modN) out.push({ kind: 'mod', stat, label, count: modN });
    if (useN) out.push({ kind: 'use', stat, label, count: useN });
  }
  return out;
}
const KIND_LABEL = { mod: 'Modifies', use: 'Scales with' };

function makeStatSearch({ inputEl, filtersEl, state, getDataset, render }) {
  state.statFilters = [];
  const dd = el('div', 'stat-dd');
  dd.style.display = 'none';
  document.body.appendChild(dd);

  function positionDD() {
    const r = inputEl.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
    dd.style.width = r.width + 'px';
  }
  function updateDD() {
    const q = inputEl.value.trim().toLowerCase();
    const sugg = q.length >= 2 ? buildStatSuggestions(q, getDataset()) : [];
    if (!sugg.length) { dd.style.display = 'none'; return; }
    dd._sugg = sugg;
    dd.innerHTML = `<div class="stat-dd-head">Filter by stat</div>` + sugg.map((s, i) =>
      `<div class="stat-opt" data-i="${i}"><span class="so-kind ${s.kind}">${KIND_LABEL[s.kind]}</span><b>${esc(s.label)}</b><span class="so-count">${s.count}</span></div>`
    ).join('');
    positionDD();
    dd.style.display = 'block';
  }
  function renderFilters() {
    if (!state.statFilters.length) { filtersEl.classList.add('hidden'); filtersEl.innerHTML = ''; return; }
    filtersEl.classList.remove('hidden');
    filtersEl.innerHTML = `<span class="af-label">Active filters:</span>` + state.statFilters.map((f, i) =>
      `<span class="af-chip"><span class="af-kind ${f.kind}">${KIND_LABEL[f.kind]}</span> ${esc(STAT_META[f.stat] || f.stat)}<button data-af="${i}" title="Remove">✕</button></span>`
    ).join('');
  }
  function addFilter(s) {
    if (!state.statFilters.some(f => f.kind === s.kind && f.stat === s.stat)) state.statFilters.push({ kind: s.kind, stat: s.stat });
    inputEl.value = ''; state.search = ''; dd.style.display = 'none';
    renderFilters(); render();
  }

  inputEl.addEventListener('input', () => { state.search = inputEl.value; updateDD(); render(); });
  inputEl.addEventListener('focus', updateDD);
  inputEl.addEventListener('blur', () => setTimeout(() => { dd.style.display = 'none'; }, 150));
  dd.addEventListener('mousedown', e => {
    const o = e.target.closest('.stat-opt');
    if (o) { e.preventDefault(); addFilter(dd._sugg[+o.dataset.i]); }
  });
  filtersEl.addEventListener('click', e => {
    const b = e.target.closest('[data-af]');
    if (b) { state.statFilters.splice(+b.dataset.af, 1); renderFilters(); render(); }
  });
  window.addEventListener('scroll', () => { if (dd.style.display === 'block') positionDD(); }, true);

  renderFilters();
}
function passesStatFilters(item, filters) {
  for (const f of filters) {
    const arr = f.kind === 'mod' ? item.mod_stats : item.use_stats;
    if (!arr.includes(f.stat)) return false;
  }
  return true;
}

// Monster search: free-text over the grid, plus a summon-pool autocomplete.
// Typing "wizard" suggests the "Any Wizard" pool; picking it (or arriving via a
// spell's pool chip) adds a removable filter that narrows the grid to that roster.
function buildPoolSuggestions(q) {
  const out = [];
  for (const name of Object.keys(DATA.pools || {})) {
    if (MON.pools.has(name)) continue;                 // already an active filter
    if ((name + ' any ' + name).toLowerCase().includes(q))
      out.push({ pool: name, count: (DATA.pools[name] || []).length });
  }
  return out;
}
function makeMonSearch(inputEl, filtersEl) {
  const dd = el('div', 'stat-dd');
  dd.style.display = 'none';
  document.body.appendChild(dd);

  function positionDD() {
    const r = inputEl.getBoundingClientRect();
    dd.style.left = r.left + 'px';
    dd.style.top = (r.bottom + 4) + 'px';
    dd.style.width = r.width + 'px';
  }
  function updateDD() {
    const q = inputEl.value.trim().toLowerCase();
    const sugg = q.length >= 2 ? buildPoolSuggestions(q) : [];
    if (!sugg.length) { dd.style.display = 'none'; return; }
    dd._sugg = sugg;
    dd.innerHTML = `<div class="stat-dd-head">Filter to a summon pool</div>` + sugg.map((s, i) =>
      `<div class="stat-opt" data-i="${i}"><span class="so-kind pool">Pool</span><b>Any ${esc(s.pool)}</b><span class="so-count">${s.count}</span></div>`
    ).join('');
    positionDD();
    dd.style.display = 'block';
  }
  function renderFilters() {
    const bits = [];
    if (MON.depth) {
      bits.push(`<span class="af-chip"><span class="af-kind depth">Depth</span> ${MON.depth}<button data-af-depth="1" title="Remove">✕</button></span>`);
    }
    [...MON.pools].forEach(p => bits.push(
      `<span class="af-chip"><span class="af-kind pool">Pool</span> Any ${esc(p)}<button data-af-pool="${esc(p)}" title="Remove">✕</button></span>`));
    if (!bits.length) { filtersEl.classList.add('hidden'); filtersEl.innerHTML = ''; return; }
    filtersEl.classList.remove('hidden');
    filtersEl.innerHTML = `<span class="af-label">Active filters:</span>` + bits.join('');
  }
  function addPool(pool) {
    MON.pools.add(pool);
    inputEl.value = ''; MON.search = ''; dd.style.display = 'none';
    renderFilters(); renderMonsters();
  }

  inputEl.addEventListener('input', () => { MON.search = inputEl.value; updateDD(); renderMonsters(); });
  inputEl.addEventListener('focus', updateDD);
  inputEl.addEventListener('blur', () => setTimeout(() => { dd.style.display = 'none'; }, 150));
  dd.addEventListener('mousedown', e => {
    const o = e.target.closest('.stat-opt');
    if (o) { e.preventDefault(); addPool(dd._sugg[+o.dataset.i].pool); }
  });
  filtersEl.addEventListener('click', e => {
    if (e.target.closest('[data-af-depth]')) { setMonDepth(0); renderMonsters(); return; }
    const b = e.target.closest('[data-af-pool]');
    if (b) { MON.pools.delete(b.dataset.afPool); renderFilters(); renderMonsters(); }
  });
  window.addEventListener('scroll', () => { if (dd.style.display === 'block') positionDD(); }, true);

  MON._addPool = addPool;         // used by gotoPool (spell's "Any X" chip)
  MON._renderFilters = renderFilters;
  renderFilters();
}

// Multi-select chip groups -------------------------------------------------
function buildChips(container, values, opts = {}) {
  container.innerHTML = '';
  const state = new Set();
  container._chipOpts = opts;
  container._chipState = state;
  values.forEach(v => {
    const label = opts.label ? opts.label(v) : v;
    const chip = el('button', 'chip');
    chip.dataset.val = v;
    if (opts.title) chip.title = opts.title(v);
    if (opts.dot) {
      const d = el('span', 'dot');
      d.style.background = opts.dot(v);
      chip.appendChild(d);
    }
    chip.appendChild(document.createTextNode(label));
    chip.addEventListener('click', () => {
      if (state.has(v)) state.delete(v); else state.add(v);
      if (opts.onToggle) opts.onToggle(v);   // a hand-edited chip drops out of depth mode
      syncChips(container);
      opts.onChange();
    });
    container.appendChild(chip);
  });
  return state;
}
// Repaint a group from its Set. Needed because the depth selector sets chips
// programmatically; `partial` marks chips that are on but only partly in play
// (at depth 4 the Easy class is selected, yet no giant can spawn until depth 7).
function syncChips(container, partial) {
  const opts = container._chipOpts || {}, state = container._chipState;
  if (!state) return;
  [...container.children].forEach(chip => {
    const v = chip.dataset.val;
    const on = state.has(v), part = on && partial && partial.has(v);
    chip.classList.toggle('active', on && !part);
    chip.classList.toggle('partial', !!part);
    chip.style.background = (on && !part)
      ? (opts.activeColor ? opts.activeColor(v) : 'var(--accent)') : '';
  });
}

// ---------------------------------------------------------------------------
// EQUIPMENT
// ---------------------------------------------------------------------------
function equipmentCard(e) {
  const card = el('div', 'card');
  card.id = 'e-' + slug(e.name);
  const recipe = recipeChips(e.recipe);
  const bonuses = e.bonuses.length
    ? `<div class="bonuses">${e.bonuses.map(b => `<div class="b">${linkify(renderMarkup(b), e.refs, e.btips)}</div>`).join('')}</div>` : '';
  const desc = e.desc ? `<div class="desc">${linkify(renderMarkup(e.desc), e.refs, e.btips)}</div>` : '';
  card.innerHTML = `
    <div class="card-head">
      ${iconImg('equipment', e)}
      <div class="card-title">
        <div class="name">${esc(e.name)}</div>
        <div class="card-meta">
          <span class="badge slot">${esc(e.slot)}</span>
          ${e.tags.map(tagPill).join('')}
        </div>
      </div>
      <button class="add-build${WISH.has(e.name) ? ' in' : ''}" data-add="${esc(e.name)}">${WISH.has(e.name) ? '✓ Added' : '＋ Wishlist'}</button>
    </div>
    ${desc}${bonuses}${attrPills(e.attributes)}
    ${summonRow(e.summons, e.pool_summons)}
    ${effectsRow(e.effects, e.btips)}
    <div class="section-label">Recipe · cost ${e.recipe_cost}</div>
    <div class="recipe">${recipe}</div>
    ${shareBtn('equipment', e.name)}`;
  return card;
}

// tagMode: how the tag chips are read. 'item' = the finished item carries the
// tag; 'recipe' = the tag is consumed to craft it. They are genuinely different
// sets (Helm of Hexes crafts from Dark but is tagged only Enchantment).
// sumTags: tags one unit the item can summon must carry (independent of tagMode).
const EQ = { search: '', slots: null, tags: null, sumTags: null, sort: 'cost', craftableOnly: false, statFilters: [], tagMode: 'item' };
const EQ_TAG_MODE_DEFAULT = 'item';
function renderEquipment() {
  const q = EQ.search.toLowerCase();
  const slots = EQ.slots, tags = EQ.tags;
  const pool = EQ.craftableOnly ? inventoryEssences() : null;
  const sc = $('#eq-sumcount'); if (sc) sc.textContent = EQ.sumTags.size || '';
  const all = eqPool();
  let list = all.filter(e => {
    if (slots.size && !slots.has(e.slot)) return false;
    if (EQ.statFilters && !passesStatFilters(e, EQ.statFilters)) return false;
    if (EQ.craftableOnly && evalRecipe(e.recipe, pool).missing > 0) return false;
    if (tags.size) {
      const have = EQ.tagMode === 'recipe' ? new Set(e.recipe.map(r => r[0])) : new Set(e.tags);
      for (const t of tags) if (!have.has(t)) return false;
    }
    if (EQ.sumTags.size && !summonsTagged(e, EQ.sumTags)) return false;
    if (q) {
      const hay = stripMarkup(e.name + ' ' + e.desc + ' ' + e.bonuses.join(' ') + ' ' + e.tags.join(' ') + ' ' + e.slot + ' ' + (e.summons || []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sorters = {
    cost: (a, b) => a.recipe_cost - b.recipe_cost || a.name.localeCompare(b.name),
    'cost-desc': (a, b) => b.recipe_cost - a.recipe_cost || a.name.localeCompare(b.name),
    name: (a, b) => a.name.localeCompare(b.name),
    slot: (a, b) => a.slot.localeCompare(b.slot) || a.recipe_cost - b.recipe_cost,
  };
  list.sort(sorters[EQ.sort]);
  const grid = $('#eq-grid');
  grid.innerHTML = '';
  const msg = list.length ? '' : (EQ.craftableOnly && Object.keys(INVENTORY).length === 0)
    ? 'Add components on the <a class="tablink" data-goto="components">Components tab</a> to see what you can craft.'
    : `No equipment${restrictedEq() ? ' in this subset' : ''} matches those filters.`;
  if (applyView('equipment')) renderCompact('equipment', list, msg);
  else {
    if (msg) grid.appendChild(el('div', 'empty', msg));
    list.forEach(e => {
      const card = equipmentCard(e);
      if (EQ.sumTags.size) markSummonMatches(card, EQ.sumTags);
      grid.appendChild(card);
    });
  }
  const suffix = (EQ.craftableOnly ? ' craftable' : '') + (restrictedEq() ? ' in this subset' : '');
  $('#eq-count').textContent = `${list.length} of ${all.length} items${suffix}`;
}

// ---------------------------------------------------------------------------
// WISHLIST / BUILD (shopping cart)
// ---------------------------------------------------------------------------
let WISH = new Set();     // set of equipment names (each is unique → no quantities)
let EQ_BY_NAME = {};      // name -> equipment object
let EQ_ID_BY_NAME = {};   // name -> stable integer id (from data.json)
let EQ_NAME_BY_ID = {};   // stable integer id -> name

// --- Build state persists in localStorage; the URL belongs to the Guide ------
// WISH (the equipment build) is a Set of names saved under `rw3_build`. The Guide
// (`?g=`) is the sole owner of the URL — keeping the two features from fighting
// over query params. Opening a guide overlays its equipment onto the in-memory
// build (syncGuideEquipmentToBuild) for display; that overlay is only persisted
// if the user then makes an explicit build edit.
const BUILD_KEY = 'rw3_build';
function loadBuild() {
  WISH = new Set();
  try {
    const arr = JSON.parse(localStorage.getItem(BUILD_KEY));
    if (Array.isArray(arr)) for (const n of arr) if (EQ_BY_NAME[n]) WISH.add(n);  // drop removed/renamed
  } catch (e) {}
}
function saveBuild() {
  try { localStorage.setItem(BUILD_KEY, JSON.stringify([...WISH])); } catch (e) {}
}
function wishToggle(name) {
  if (WISH.has(name)) WISH.delete(name); else WISH.add(name);
  if (!WISH.has(name)) delete ASSIGN[name];   // dropping an item frees its components
  saveBuild();
  saveAssign();
  renderBuild();
  renderEquipment();   // refresh button states
}

// ---------------------------------------------------------------------------
// MANUAL COMPONENT ASSIGNMENT (the build workspace)
// ---------------------------------------------------------------------------
// Manual is the default: the user assigns whole components to build items by
// click-to-place or drag. `ASSIGN` is the single source of truth — even the
// "Auto assign" button just overwrites it with a computed allocation. Each
// component is committed WHOLE to one item (extra essences wasted, never shared
// — §7). Persisted locally; the build itself stays in the URL.
let ASSIGN = {};          // equipment name -> [component name, …] committed to it
const ASSIGN_KEY = 'rw3_assign';
let PICK = null;          // currently "held" component: {name, from} (from=equip name | null=pool)

function loadAssign() {
  try { ASSIGN = JSON.parse(localStorage.getItem(ASSIGN_KEY)) || {}; } catch (e) { ASSIGN = {}; }
  if (!ASSIGN || typeof ASSIGN !== 'object' || Array.isArray(ASSIGN)) ASSIGN = {};
}
function saveAssign() { try { localStorage.setItem(ASSIGN_KEY, JSON.stringify(ASSIGN)); } catch (e) {} }

// Keep ASSIGN consistent with the current build + inventory: drop assignments
// for items no longer in the build, and trim any over-allocation if the owned
// count of a component dropped below what's assigned.
function reconcileAssign() {
  let changed = false;
  for (const k of Object.keys(ASSIGN)) {
    if (!WISH.has(k)) { delete ASSIGN[k]; changed = true; }
  }
  const totals = {};
  for (const k in ASSIGN) for (const cn of ASSIGN[k]) totals[cn] = (totals[cn] || 0) + 1;
  for (const cn in totals) {
    let excess = totals[cn] - (INVENTORY[cn] || 0);
    for (const k of Object.keys(ASSIGN)) {
      while (excess > 0) {
        const i = ASSIGN[k].indexOf(cn);
        if (i < 0) break;
        ASSIGN[k].splice(i, 1); excess--; changed = true;
      }
    }
  }
  for (const name of WISH) if (!ASSIGN[name]) ASSIGN[name] = [];
  if (changed) saveAssign();
}

const compEssences = name => { const c = CP_BY_NAME[name]; return c ? c.tags.filter(t => t !== 'Any') : []; };
function totalAssigned(name) { let n = 0; for (const k in ASSIGN) for (const cn of ASSIGN[k]) if (cn === name) n++; return n; }
function availableInPool(name) { return (INVENTORY[name] || 0) - totalAssigned(name); }
function poolCounts() {
  const out = {};
  for (const name in INVENTORY) { const a = availableInPool(name); if (a > 0) out[name] = a; }
  return out;
}

// Evaluate one item's assignment: map each committed component's essences onto
// the recipe's slots (specific tags first, then Any), reporting filled/empty
// slots, per-component used/wasted essences, and total waste.
function evalAssignment(recipe, assignedNames) {
  const slots = [];
  for (const [tag, n] of recipe) for (let i = 0; i < n; i++) slots.push({ req: tag, filled: false, comp: -1, essence: null });
  const comps = assignedNames.map((name, idx) => { const tags = compEssences(name); return { name, idx, tags, used: tags.map(() => false) }; });
  // Phase 1 — specific tags
  for (const slot of slots) {
    if (slot.req === 'Any') continue;
    for (const cmp of comps) {
      const j = cmp.tags.findIndex((t, k) => !cmp.used[k] && t === slot.req);
      if (j >= 0) { cmp.used[j] = true; slot.filled = true; slot.comp = cmp.idx; slot.essence = slot.req; break; }
    }
  }
  // Phase 2 — Any slots take any leftover essence
  for (const slot of slots) {
    if (slot.req !== 'Any' || slot.filled) continue;
    for (const cmp of comps) {
      const j = cmp.used.findIndex(u => !u);
      if (j >= 0) { cmp.used[j] = true; slot.filled = true; slot.comp = cmp.idx; slot.essence = cmp.tags[j]; break; }
    }
  }
  const wasted = comps.reduce((a, c) => a + c.used.filter(u => !u).length, 0);
  const filled = slots.filter(s => s.filled).length;
  return { slots, comps, wasted, filled, total: slots.length, ok: filled === slots.length };
}

// --- assignment mutations ---------------------------------------------------
function doAssign(name, from, equip) {
  if (from === equip) return false;
  if (from == null) { if (availableInPool(name) <= 0) return false; }
  else { const arr = ASSIGN[from]; const i = arr ? arr.indexOf(name) : -1; if (i < 0) return false; arr.splice(i, 1); }
  (ASSIGN[equip] = ASSIGN[equip] || []).push(name);
  saveAssign();
  return true;
}
function unassign(name, fromEquip) {
  const arr = ASSIGN[fromEquip]; if (!arr) return;
  const i = arr.indexOf(name); if (i < 0) return;
  arr.splice(i, 1);
  if (PICK && PICK.from === fromEquip && PICK.name === name) PICK = null;
  saveAssign(); renderBuild();
}
function placeOn(equip) {     // click-to-place the held component
  if (!PICK) return;
  doAssign(PICK.name, PICK.from, equip);
  PICK = null; renderBuild();
}
function togglePick(name, from) {
  PICK = (PICK && PICK.name === name && PICK.from === from) ? null : { name, from };
  renderBuild();
}
const pickMatches = (name, from) => !!PICK && PICK.name === name && PICK.from === from;

function autoAssign() {       // overwrite ASSIGN with the greedy allocation (§7)
  const plan = planBuild();
  ASSIGN = {};
  for (const name of WISH) ASSIGN[name] = (plan.status[name] && plan.status[name].ok) ? plan.status[name].usedNames.slice() : [];
  PICK = null; saveAssign(); renderBuild();
}
function clearBuilt() {       // remove finished items + the components they consumed
  const done = [];
  for (const name of WISH) {
    const e = EQ_BY_NAME[name]; if (!e) continue;
    if (evalAssignment(e.recipe, ASSIGN[name] || []).ok) done.push(name);
  }
  if (!done.length) return;
  for (const name of done) {
    for (const cn of (ASSIGN[name] || [])) {
      if (INVENTORY[cn]) { INVENTORY[cn]--; if (INVENTORY[cn] <= 0) delete INVENTORY[cn]; }
    }
    delete ASSIGN[name];
    WISH.delete(name);
  }
  PICK = null;
  saveInv(); saveAssign(); saveBuild();
  invRefresh();
}

// --- rendering --------------------------------------------------------------
// Single-letter essence codes, matching the game's crafting UI (the tag filter
// hotkeys in RiftWizard3.py). Distinct letters resolve first-letter clashes:
// Eye=Y, Dragon=R, Chaos=K, Slime=Z, Ritual=U; Any=∗. Prefer the value baked
// into data.json (extract.py) if present, else this fallback, else first letter.
const TAG_ABBR = {
  Any: '∗', Fire: 'F', Ice: 'I', Lightning: 'L', Nature: 'N', Arcane: 'A', Dark: 'D',
  Holy: 'H', Metallic: 'M', Blood: 'B', Sorcery: 'S', Enchantment: 'E', Conjuration: 'C',
  Eye: 'Y', Dragon: 'R', Orb: 'O', Chaos: 'K', Slime: 'Z', Word: 'W', Translocation: 'T', Ritual: 'U',
};
function tagAbbr(t) {
  const d = DATA.tags.all[t];
  return (d && d.abbr) || TAG_ABBR[t] || (t ? t[0].toUpperCase() : '?');
}
function essenceCell(tag, used) {
  const col = TAGCOLOR[tag] || 'var(--muted)';
  return `<span class="ess${used === false ? ' wasted' : ''}" style="--ec:${col}" title="${esc(tag)}${used === false ? ' (wasted)' : ''}">${esc(tagAbbr(tag))}</span>`;
}
function compTileHtml(name, opts) {
  const { mode, count, equip, usedFlags } = opts;
  const c = CP_BY_NAME[name];
  const tags = compEssences(name);
  const oncraft = c && c.on_craft;
  const ic = c
    ? `<img class="ct-ic" loading="lazy" src="icons/components/${esc(c.icon)}${IV}" onerror="this.style.visibility='hidden'">`
    : `<div class="ct-ic placeholder">✦</div>`;
  const ess = tags.map((t, j) => essenceCell(t, usedFlags ? usedFlags[j] : null)).join('');
  const picked = mode === 'pool' ? pickMatches(name, null) : pickMatches(name, equip);
  const badge = (mode === 'pool' && count > 1) ? `<span class="ct-count">×${count}</span>` : '';
  const rm = mode === 'assigned' ? `<button class="ct-rm" data-unassign="${esc(name)}" data-equip="${esc(equip)}" title="Unassign">✕</button>` : '';
  const fromAttr = mode === 'assigned' ? ` data-from="${esc(equip)}"` : '';
  // On-craft components show their effect in a rich hover tooltip; others get a plain title.
  const tipAttr = oncraft ? ` data-comptip="${esc(name)}"` : ` title="${esc(name)}"`;
  return `<div class="comp-tile${oncraft ? ' oncraft' : ''}${picked ? ' picked' : ''}" data-pick="${esc(name)}"${fromAttr}${tipAttr} draggable="true">
    ${badge}${rm}
    <div class="ct-name">${esc(name)}</div>
    <div class="ct-bottom">${ic}<div class="ct-ess">${ess || '<span class="ess-none">—</span>'}</div></div>
  </div>`;
}
function slotCell(s) {
  const mark = s.filled ? '✓' : '?';
  if (s.req === 'Any') {
    return `<span class="eslot any ${s.filled ? 'filled' : 'miss'}" title="Any essence${s.filled ? `, filled by ${esc(s.essence)}` : ''}">∗ ${mark}</span>`;
  }
  const col = TAGCOLOR[s.req] || 'var(--muted)';
  return `<span class="eslot ${s.filled ? 'filled' : 'miss'}" style="--ec:${col}" title="${esc(s.req)}${s.filled ? '' : ' (missing)'}">${esc(tagAbbr(s.req))} ${mark}</span>`;
}
function buildItemHtml(name, ev) {
  const e = EQ_BY_NAME[name];
  if (!e) return `<div class="build-item"><div class="bi-left"><span class="bi-name">${esc(name)}</span></div><button class="wl-remove" data-wish-remove="${esc(name)}" title="Remove">✕</button></div>`;
  const assigned = ASSIGN[name] || [];
  const ic = `<img class="bi-ic" loading="lazy" src="icons/equipment/${esc(e.icon)}${IV}" onerror="this.style.visibility='hidden'">`;
  const slotsHtml = ev.slots.map(slotCell).join('');
  const emptyHint = Object.keys(INVENTORY).length
    ? 'drop components here'
    : 'add some <a class="tablink" data-goto="components">components</a> to build this';
  const tiles = assigned.length
    ? assigned.map((cn, idx) => compTileHtml(cn, { mode: 'assigned', equip: name, usedFlags: ev.comps[idx].used })).join('')
    : `<span class="bi-drop-hint">${emptyHint}</span>`;
  // Denominator is the recipe cost, so don't repeat it. Built items show the
  // cost in green; unbuilt show filled/cost.
  const status = ev.ok
    ? `<span class="wl-built" title="Built (recipe cost ${ev.total})">✓ ${ev.total}</span>`
    : `<span class="wl-miss" title="${ev.filled} of ${ev.total} essences filled (recipe cost ${ev.total})">${ev.filled}/${ev.total}</span>`;
  const wasteBadge = ev.wasted ? `<span class="bi-waste" title="${ev.wasted} committed essence${ev.wasted !== 1 ? 's' : ''} wasted">⊘ ${ev.wasted}</span>` : '';
  return `<div class="build-item${ev.ok ? ' is-ok' : ''}${PICK ? ' droppable' : ''}" data-drop-equip="${esc(name)}">
    <button class="wl-remove" data-wish-remove="${esc(name)}" title="Remove from build">✕</button>
    <div class="bi-left">
      ${ic}
      <div class="bi-info">
        <div class="bi-row1">
          <span class="bi-name" data-eqtip="${esc(name)}" tabindex="0">${esc(name)}</span>
          <span class="badge slot">${esc(e.slot)}</span>
          ${status}${wasteBadge}
        </div>
        <div class="bi-slots" title="Recipe: ✓ filled, ? missing">${slotsHtml}</div>
      </div>
    </div>
    <div class="bi-comps" data-drop-equip="${esc(name)}">${tiles}</div>
  </div>`;
}
// The component pool is its own panel on the Equipment tab — shown whenever you
// own components, independent of whether a build is selected, so the inventory
// (and the "Craftable only" flow) is always visible.
// Total essences contributed by the *unused* (unassigned) components in the pool,
// summarised with the canonical one-letter codes (tagAbbr, see §16).
function poolEssenceTotals() {
  const tot = {};
  for (const [name, cnt] of Object.entries(poolCounts()))
    for (const t of compEssences(name)) tot[t] = (tot[t] || 0) + cnt;
  return tot;
}
function essenceSummaryHtml(tot) {
  // One code chip per essence held (4× Fire renders as FFFF, not "F 4"), grouped
  // per tag (tight within a run, spaced between runs), most-plentiful first.
  return Object.entries(tot).sort((a, b) => b[1] - a[1] || tagAbbr(a[0]).localeCompare(tagAbbr(b[0])))
    .map(([t, n]) => `<span class="ess-run">${essenceCell(t).repeat(n)}</span>`)
    .join('');
}
function renderPool() {
  const pool = $('#eq-pool');
  const ownsAny = Object.keys(INVENTORY).length > 0;
  if (!ownsAny) { pool.classList.add('hidden'); pool.innerHTML = ''; pool.classList.remove('picking'); return; }
  pool.classList.remove('hidden');
  const counts = poolCounts();
  const entries = Object.entries(counts).sort((a, b) => {
    const ca = CP_BY_NAME[a[0]], cb = CP_BY_NAME[b[0]];
    return (ca && cb ? ca.tier - cb.tier : 0) || a[0].localeCompare(b[0]);
  });
  const total = Object.values(INVENTORY).reduce((a, b) => a + b, 0);
  let body;
  if (!entries.length) body = `<div class="pool-empty">Every component is assigned. Drag or click one out of an item to free it.</div>`;
  else body = entries.map(([name, cnt]) => compTileHtml(name, { mode: 'pool', count: cnt })).join('');
  const hint = PICK
    ? `<span class="pick-hint">Click equipment to assign <b>${esc(PICK.name)}</b>${PICK.from ? ', or click here to unassign' : ''}</span>`
    : (entries.length && WISH.size
      ? `<span class="pool-hint">Drag components onto build equipment to assign them.</span>`
      : '');
  const essSum = essenceSummaryHtml(poolEssenceTotals());
  pool.innerHTML = `<div class="pool-head"><span class="pool-title">My components <span class="wl-badge">${total}</span> <a class="tablink pool-edit" data-goto="components">edit</a></span>${hint}</div>
    <div class="pool-tiles">${body}</div>
    ${essSum ? `<div class="pool-essences"><span class="pe-label">Total</span>${essSum}</div>` : ''}`;
  pool.classList.toggle('picking', !!PICK);
}
function renderBuild() {
  reconcileAssign();
  const names = [...WISH];
  if (!names.length) PICK = null;     // nothing to assign onto
  renderPool();                       // standalone components panel, independent of the build
  const panel = $('#build');
  if (!names.length) { panel.classList.add('hidden'); return; }
  panel.classList.remove('hidden');
  $('#wl-count').textContent = names.length;

  const evals = {};
  let okCount = 0, waste = 0;
  for (const name of names) {
    const e = EQ_BY_NAME[name];
    const ev = evalAssignment(e ? e.recipe : [], ASSIGN[name] || []);
    evals[name] = ev;
    if (ev.ok) okCount++;
    waste += ev.wasted;
  }
  $('#build-summary').innerHTML =
    `<span class="bs-craft ${okCount === names.length ? 'all' : ''}">${okCount}/${names.length} built</span>` +
    (waste ? `<span class="bs-waste" title="essences committed but unused">⊘ ${waste} wasted</span>` : '');
  $('#wl-clearbuilt').disabled = okCount === 0;

  $('#build-items').innerHTML = names
    .sort((a, b) => (EQ_BY_NAME[a] ? EQ_BY_NAME[a].recipe_cost : 0) - (EQ_BY_NAME[b] ? EQ_BY_NAME[b].recipe_cost : 0) || a.localeCompare(b))
    .map(name => buildItemHtml(name, evals[name])).join('');
  panel.classList.toggle('picking', !!PICK);
}

function wireBuild() {
  document.addEventListener('click', e => {
    const t = e.target;
    const add = t.closest && t.closest('.add-build[data-add]');
    if (add) { wishToggle(add.dataset.add); return; }
    const rm = t.closest && t.closest('[data-wish-remove]');
    if (rm) { wishToggle(rm.dataset.wishRemove); return; }
    const un = t.closest && t.closest('[data-unassign]');
    if (un) { unassign(un.dataset.unassign, un.dataset.equip); return; }
    const tile = t.closest && t.closest('[data-pick]');
    if (tile) { togglePick(tile.dataset.pick, tile.dataset.from || null); return; }
    const drop = t.closest && t.closest('[data-drop-equip]');
    if (drop && PICK) { placeOn(drop.dataset.dropEquip); return; }
    if (PICK && t.closest && t.closest('#eq-pool')) {   // click empty pool → unassign held / cancel
      if (PICK.from) unassign(PICK.name, PICK.from); else { PICK = null; renderBuild(); }
      return;
    }
  });
  $('#wl-clear').addEventListener('click', () => { WISH = new Set(); ASSIGN = {}; PICK = null; saveBuild(); saveAssign(); renderBuild(); renderEquipment(); });
  $('#wl-auto').addEventListener('click', autoAssign);
  $('#wl-clearbuilt').addEventListener('click', clearBuilt);

  // Drag and drop (enhancement; click-to-place is the primary, mobile-friendly path)
  document.addEventListener('dragstart', e => {
    const tile = e.target.closest && e.target.closest('[data-pick]');
    if (!tile) return;
    e.dataTransfer.setData('text/plain', JSON.stringify({ name: tile.dataset.pick, from: tile.dataset.from || null }));
    e.dataTransfer.effectAllowed = 'move';
    tile.classList.add('dragging');
    PICK = null;     // dragging supersedes a click-selection
    DRAGGING = true; // and suppresses the hover tooltip
    hideTip();
  });
  document.addEventListener('dragend', e => {
    DRAGGING = false;
    const tile = e.target.closest && e.target.closest('[data-pick]');
    if (tile) tile.classList.remove('dragging');
  });
  document.addEventListener('dragover', e => {
    if ((e.target.closest && (e.target.closest('[data-drop-equip]') || e.target.closest('#eq-pool')))) {
      e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    }
  });
  document.addEventListener('drop', e => {
    DRAGGING = false;   // re-render below may detach the source before dragend fires
    let payload; try { payload = JSON.parse(e.dataTransfer.getData('text/plain')); } catch (_) { return; }
    if (!payload || !payload.name) return;
    const drop = e.target.closest && e.target.closest('[data-drop-equip]');
    if (drop) { e.preventDefault(); if (doAssign(payload.name, payload.from || null, drop.dataset.dropEquip)) renderBuild(); return; }
    if (e.target.closest && e.target.closest('#eq-pool') && payload.from) {  // drop onto pool → unassign
      e.preventDefault();
      const arr = ASSIGN[payload.from]; const i = arr ? arr.indexOf(payload.name) : -1;
      if (i >= 0) { arr.splice(i, 1); saveAssign(); renderBuild(); }
    }
  });
}

// ---------------------------------------------------------------------------
// COMPONENTS
// ---------------------------------------------------------------------------
function componentCard(c) {
  const card = el('div', 'card');
  card.id = 'c-' + slug(c.name);     // so Recent Changes can link to a component
  card.innerHTML = `
    <div class="card-head">
      ${iconImg('components', c)}
      <div class="card-title">
        <div class="name">${esc(c.name)}${c.rare ? ' <span class="badge">rare</span>' : ''}</div>
        <div class="card-meta">
          <span class="badge">Tier ${c.tier}</span>
          <span class="badge ${c.on_craft ? 'oncraft' : 'onpickup'}">${c.on_craft ? 'On Craft' : 'On Pickup'}</span>
          ${c.tags.map(tagPill).join('')}
        </div>
      </div>
      <button class="add-build${INVENTORY[c.name] ? ' in' : ''}" data-addcomp="${esc(c.name)}">${INVENTORY[c.name] ? `✓ In pool ×${INVENTORY[c.name]}` : '＋ Add to pool'}</button>
    </div>
    <div class="desc">${linkify(renderMarkup(c.desc), c.refs, c.btips)}</div>
    ${summonRow(c.summons, c.pool_summons)}
    ${effectsRow(c.effects, c.btips)}
    ${shareBtn('component', c.name)}`;
  return card;
}

const CP = { search: '', tiers: null, effects: null, tags: null };
function renderComponents() {
  const q = CP.search.toLowerCase();
  let list = DATA.components.filter(c => {
    if (CP.tiers.size && !CP.tiers.has(String(c.tier))) return false;
    if (CP.effects.size) {
      const eff = c.on_craft ? 'craft' : 'pickup';
      if (!CP.effects.has(eff)) return false;
    }
    if (CP.tags.size) { for (const t of CP.tags) if (!c.tags.includes(t)) return false; }
    if (q) {
      const hay = (c.name + ' ' + c.desc + ' ' + c.tags.join(' ') + ' ' + (c.summons || []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const grid = $('#cp-grid');
  grid.innerHTML = '';
  if (!list.length) grid.appendChild(el('div', 'empty', 'No components match.'));
  list.forEach(c => grid.appendChild(componentCard(c)));
  $('#cp-count').textContent = `${list.length} of ${DATA.components.length} components`;
}

// ---------------------------------------------------------------------------
// SPELLS
// ---------------------------------------------------------------------------
const STAT_LABEL = {
  range: 'Range', max_charges: 'Charges', damage: 'Damage', radius: 'Radius',
  duration: 'Duration', minion_damage: 'Minion dmg', minion_health: 'Minion HP',
  minion_duration: 'Minion dur', minion_range: 'Minion rng', num_summons: 'Summons',
  hp_cost: 'HP cost', shields: 'Shields', num_targets: 'Targets',
  max_channel: 'Max channel', shot_cooldown: 'Shot CD', strikechance: 'Accuracy',
  cooldown: 'Cooldown'
};
function spellCard(s) {
  const card = el('div', 'card');
  card.id = 's-' + slug(s.name);
  const stats = Object.entries(s.stats)
    .map(([k, v]) => `<span class="stat">${STAT_LABEL[k] || k} <b>${v}</b></span>`).join('');
  const dt = s.damage_type.length ? `<div class="card-meta">${s.damage_type.map(tagPill).join('')}</div>` : '';
  const upg = s.upgrades.length ? `
    <details class="upgrades"><summary>${s.upgrades.length} upgrade${s.upgrades.length > 1 ? 's' : ''}</summary>
      ${s.upgrades.map(u => `<div class="upg"><span class="uh">${esc(u.name)}</span><span class="ul">${u.level} SP</span><div class="desc">${linkify(renderMarkup(u.desc), s.refs, s.btips)}</div></div>`).join('')}
    </details>` : '';
  const levelBadge = s.forbidden
    ? `<span class="badge level forbidden" title="Forbidden — granted by equipment, not bought with SP">Forbidden</span>`
    : `<span class="badge level" style="background:${TAGCOLOR[s.tags[0]] || '#2a3550'};color:#0c0e14">${s.level} SP</span>`;
  const granted = s.granted_by
    ? `<div class="granted-by">Granted by <span class="xref" data-k="equipment" data-n="${esc(s.granted_by)}">${esc(s.granted_by)}</span></div>`
    : '';
  card.innerHTML = `
    <div class="card-head">
      ${iconImg('spells', s)}
      <div class="card-title">
        <div class="name">${esc(s.name)}</div>
        <div class="card-meta">
          ${levelBadge}
          ${s.tags.map(tagPill).join('')}
          ${s.quick_cast ? '<span class="badge">quick cast</span>' : ''}
          ${s.melee ? '<span class="badge">melee</span>' : ''}
          ${!s.melee && s.requires_los === false ? '<span class="badge">ignores LoS</span>' : ''}
        </div>
      </div>
    </div>
    <div class="desc">${linkify(renderMarkup(s.desc), s.refs, s.btips)}</div>
    ${granted}
    ${stats ? `<div class="stats">${stats}</div>` : ''}
    ${dt}${summonRow(s.summons, s.pool_summons)}${effectsRow(s.effects, s.btips)}${upg}
    ${shareBtn('spell', s.name)}`;
  return card;
}

// xtags: tags to exclude (always the spell's base tags). upgTags: let the
// positive tag chips also match tags the spell's upgrades add. sumTags: tags a
// unit the spell can summon must carry (all of them, on that one unit).
const SP = { search: '', levels: null, tags: null, xtags: null, sumTags: null, upgTags: false };
// The game's upgrade tooltip line for SpellUpgrade.added_tags (text.TAG_ADD),
// plus one hand-written "Adds [Nature] tag". Read back out of the rendered
// markup like everything else (§2); matches added_tags on every upgrade.
const ADDS_TAG_RE = /^Adds (?:the )?\[([^\]:]+)(?::[^\]]*)?\] tag$/gm;
const SPELL_UPG_TAGS = new Map();   // spell -> base tags + every upgrade-added tag
function spellTagsWithUpgrades(s) {
  let tags = SPELL_UPG_TAGS.get(s);
  if (!tags) {
    tags = new Set(s.tags);
    for (const u of s.upgrades) for (const m of u.desc.matchAll(ADDS_TAG_RE)) tags.add(m[1]);
    SPELL_UPG_TAGS.set(s, tags);
  }
  return tags;
}
function setSpUpgTags(on) {
  SP.upgTags = on;
  const b = $('#sp-upgtags');
  if (b) { b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
}
function renderSpells() {
  const q = SP.search.toLowerCase();
  const xc = $('#sp-xcount'); if (xc) xc.textContent = SP.xtags.size || '';
  const sc = $('#sp-sumcount'); if (sc) sc.textContent = SP.sumTags.size || '';
  const all = spPool();
  let list = all.filter(s => {
    if (SP.levels.size && !SP.levels.has(s.forbidden ? 'Forbidden' : String(s.level))) return false;
    if (SP.statFilters && !passesStatFilters(s, SP.statFilters)) return false;
    if (SP.tags.size) {
      const have = SP.upgTags ? spellTagsWithUpgrades(s) : new Set(s.tags);
      for (const t of SP.tags) if (!have.has(t)) return false;
    }
    if (SP.xtags.size && s.tags.some(t => SP.xtags.has(t))) return false;
    if (SP.sumTags.size && !summonsTagged(s, SP.sumTags)) return false;
    if (q) {
      const hay = stripMarkup(s.name + ' ' + s.desc + ' ' + s.tags.join(' ') + ' ' + s.upgrades.map(u => u.name + ' ' + u.desc).join(' ') + ' ' + (s.summons || []).join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const grid = $('#sp-grid');
  grid.innerHTML = '';
  const msg = list.length ? '' : restrictedSp() ? 'No spells in this subset match.' : 'No spells match.';
  if (applyView('spells')) renderCompact('spells', list, msg);
  else {
    if (msg) grid.appendChild(el('div', 'empty', msg));
    list.forEach(s => {
      const card = spellCard(s);
      if (SP.sumTags.size) markSummonMatches(card, SP.sumTags);
      grid.appendChild(card);
    });
  }
  $('#sp-count').textContent = `${list.length} of ${all.length} spells${restrictedSp() ? ' in this subset' : ''}`;
}

// ---------------------------------------------------------------------------
// MONSTERS / units
// ---------------------------------------------------------------------------
const slug = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
const unitCardId = name => 'u-' + slug(name);
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const KIND_CARD_PREFIX = { spell: 's-', equipment: 'e-', unit: 'u-', component: 'c-', costume: 'cos-' };
const KIND_TAB = { spell: 'spells', equipment: 'equipment', unit: 'monsters', component: 'components', costume: 'costumes' };

function flashCard(node) {
  node.classList.remove('flash');
  void node.offsetWidth;       // restart the animation
  node.classList.add('flash');
  setTimeout(() => node.classList.remove('flash'), 3200);
}
function smoothScrollTo(y, dur) {
  const startY = window.scrollY, dist = y - startY, t0 = performance.now();
  function step(now) {
    const p = Math.min(1, (now - t0) / dur);
    const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;  // easeInOutQuad
    window.scrollTo(0, startY + dist * e);
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}
function scrollToCard(node) {
  const header = document.querySelector('header');
  const offset = (header ? header.offsetHeight : 0) + 12;
  const y = window.scrollY + node.getBoundingClientRect().top - offset;
  smoothScrollTo(Math.max(0, y), 260);
}
function clearChipGroup(set, sel) {
  if (set) set.clear();
  $$(sel + ' .chip').forEach(c => {
    c.classList.remove('active'); c.classList.remove('partial'); c.style.background = '';
  });
}
// State + DOM only (no render): callers decide when to repaint, and clearFilters
// runs before its own render pass.
function setEqTagMode(mode) {
  EQ.tagMode = mode;
  const box = $('#eq-tagmode');
  if (!box) return;
  box.dataset.mode = mode;          // drives the thumb slide in CSS
  $$('#eq-tagmode .seg-opt').forEach(b => {
    const on = b.dataset.mode === mode;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on ? 'true' : 'false');
  });
}
function clearFilters(tab) {
  if (tab === 'equipment') {
    EQ.search = ''; const i = $('#eq-search'); if (i) i.value = ''; EQ.statFilters.length = 0;
    EQ.craftableOnly = false; const b = $('#eq-craftable'); if (b) b.classList.remove('active');
    clearChipGroup(EQ.slots, '#eq-slots'); clearChipGroup(EQ.tags, '#eq-tags');
    clearChipGroup(EQ.sumTags, '#eq-sumtags');
    setEqTagMode(EQ_TAG_MODE_DEFAULT);
    const f = $('#eq-filters'); if (f) { f.classList.add('hidden'); f.innerHTML = ''; }
  } else if (tab === 'spells') {
    SP.search = ''; const i = $('#sp-search'); if (i) i.value = ''; SP.statFilters.length = 0;
    clearChipGroup(SP.levels, '#sp-levels'); clearChipGroup(SP.tags, '#sp-tags');
    clearChipGroup(SP.xtags, '#sp-xtags'); clearChipGroup(SP.sumTags, '#sp-sumtags'); setSpUpgTags(false);
    const f = $('#sp-filters'); if (f) { f.classList.add('hidden'); f.innerHTML = ''; }
  } else if (tab === 'components') {
    CP.search = ''; const i = $('#cp-search'); if (i) i.value = '';
    clearChipGroup(CP.tiers, '#cp-tiers'); clearChipGroup(CP.effects, '#cp-effects');
    clearChipGroup(CP.tags, '#cp-tags');
  } else if (tab === 'costumes') {
    // Search only — navigating to a costume must never un-hide its art.
    COS.search = ''; const i = $('#cos-search'); if (i) i.value = '';
  } else if (tab === 'monsters') {
    MON.search = ''; const i = $('#mon-search'); if (i) i.value = '';
    clearChipGroup(MON.types, '#mon-types');
    MON.depth = 0; const ds = $('#mon-depth'); if (ds) ds.value = '0';
    clearChipGroup(MON.diffs, '#mon-diffs'); clearChipGroup(MON.rares, '#mon-rares');
    if (MON.pools) MON.pools.clear(); if (MON._renderFilters) MON._renderFilters();
    clearChipGroup(MON.moves, '#mon-moves'); clearChipGroup(MON.tags, '#mon-tags');
  }
}
// A pool "summon" chip → Monsters tab, prefilling the pool as an active search
// filter (the same state you'd reach by typing "wizard" and picking "Any Wizard").
function gotoPool(pool) {
  switchTab('monsters');
  clearFilters('monsters');
  if (MON._addPool) MON._addPool(pool);
  else { MON.pools.add(pool); renderMonsters(); }
  requestAnimationFrame(() => { const p = $('#tab-monsters'); if (p) p.scrollIntoView({ block: 'start' }); });
}
const TAB_RENDER = { equipment: () => renderEquipment(), spells: () => renderSpells(), monsters: () => renderMonsters(),
                     components: () => renderComponents(), costumes: () => renderCostumes() };
function gotoEntry(kind, name) {
  // A subset link (?r=) hides everything outside it; say so instead of landing
  // on a tab where the card can't appear.
  if (!entryInSubset(kind, name)) { restrictNote(`${name} isn't in this subset`); return; }
  const tab = KIND_TAB[kind];
  const id = KIND_CARD_PREFIX[kind] + slug(name);
  switchTab(tab);
  if (!document.getElementById(id)) { clearFilters(tab); TAB_RENDER[tab](); }
  requestAnimationFrame(() => {
    const node = document.getElementById(id);
    if (!node) return;
    scrollToCard(node); flashCard(node);
    // Compact view: the id is a chip's; pin it so the pane shows the full card.
    if (node.classList.contains('cv-chip')) pinCompact(tab, name);
  });
}

// ---------------------------------------------------------------------------
// Sharing — the per-card "copy link" button
// ---------------------------------------------------------------------------
// The copied URL is deliberately NOT `index.html#<card id>`: chat clients only
// see what the server returns, and a hash never reaches it, so the whole site
// would unfurl as one generic preview. Instead each entry has a tiny generated
// page under `s/<kind>/<slug>/` (share.py) carrying that entry's Open Graph
// tags + a pre-rendered picture of this very card, which then redirects to
// `index.html#<card id>`. init() and the hashchange handler resolve that hash
// back through gotoEntry(), so a clicked link lands exactly like an in-app
// cross-reference: right tab, scrolled to the card, flashing.
const SHARE_DIR = { equipment: 'equipment', spell: 'spell', unit: 'unit', component: 'component' };
const SHARE_ENTRY = {};        // card DOM id -> [kind, name]; filled in init()

// Resolved against the current page, so the same code yields
// http://localhost:8777/s/... in dev and https://<user>.github.io/rw3/s/...
// in production. URL() drops the current query/hash, which is what we want —
// the branch rides in the path instead, as an optional trailing segment
// (share.py page_rel). Suffix, not prefix, so `s/<kind>/<slug>/` names the
// entry identically whichever version you're reading, the default branch keeps
// the short URL, and trimming the tail off a beta link gives you live's page
// for the same entry rather than a differently-shaped path.
function shareUrlFor(kind, name) {
  const v = ACTIVE_VERSION && ACTIVE_VERSION.id !== defaultVersionId() ? ACTIVE_VERSION.id + '/' : '';
  return new URL(`s/${SHARE_DIR[kind]}/${slug(name)}/${v}`, location.href).href;
}
const SHARE_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><line x1="8.4" y1="10.6" x2="15.6" y2="6.4"/><line x1="8.4" y1="13.4" x2="15.6" y2="17.6"/></svg>';
const SHARE_OK_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';

// Carries kind+name on the button rather than reading them back off the card's
// DOM id, because Recent changes strips the id from its cards (recentCard) —
// this way the button works there too.
function shareBtn(kind, name) {
  const n = esc(name);
  return `<div class="card-share"><button type="button" class="share-btn" data-share-k="${kind}" data-share-n="${n}"`
       + ` title="Copy a link to ${n}" aria-label="Copy a link to ${n}">${SHARE_ICON}</button></div>`;
}

// -> Promise<bool>. The execCommand branch is the fallback for a non-secure
// context (plain-http host), where navigator.clipboard is undefined.
function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText)
    return navigator.clipboard.writeText(text).then(() => true, () => false);
  const ta = el('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (_) {}
  ta.remove();
  return Promise.resolve(ok);
}

function onShareClick(btn) {
  if (btn.classList.contains('copied') || btn.classList.contains('failed')) return;  // still showing feedback
  const kind = btn.dataset.shareK, name = btn.dataset.shareN;
  if (!kind || !name) return;
  copyText(shareUrlFor(kind, name)).then(ok => {
    btn.classList.add(ok ? 'copied' : 'failed');
    btn.innerHTML = ok ? SHARE_OK_ICON : SHARE_ICON;
    btn.title = ok ? 'Link copied' : 'Copy failed — check clipboard permissions';
    setTimeout(() => {
      btn.classList.remove('copied', 'failed');
      btn.innerHTML = SHARE_ICON;
      btn.title = `Copy a link to ${name}`;
    }, 1600);
  });
}

function wireShare() {
  // Document-level so cards rendered later (every grid repaint, and the cards
  // Recent changes builds) are covered without re-wiring.
  document.addEventListener('click', ev => {
    const btn = ev.target.closest('.share-btn');
    if (btn) onShareClick(btn);
  });
}

// A hash that names a card ("e-treelord-staff") rather than a tab. Returns
// whether it matched, so callers can fall through to their own default.
function gotoHashEntry(hash) {
  const target = SHARE_ENTRY[hash];
  if (!target) return false;
  gotoEntry(target[0], target[1]);
  return true;
}

// Build the name->kind index and the linkify() that wraps references in <span class="xref">.
function renderAbility(a, refs, btips) {
  const bits = [];
  if (a.damage) bits.push(`<span class="udmg">${a.damage}${a.damage_type ? ' ' + a.damage_type.join('/') : ''} dmg</span>`);
  if (a.range && a.range > 1.5) bits.push(`rng ${Math.round(a.range)}`);
  else if (a.melee) bits.push('melee');
  if (a.radius) bits.push(`rad ${a.radius}`);
  if (a.cool_down) bits.push(`cd ${a.cool_down}`);
  if (a.hp_cost) bits.push(`${a.hp_cost} hp`);
  if (a.quick_cast) bits.push('quick');
  return `<div class="uab"><span class="uabn">${esc(a.name)}</span>${bits.length ? ` <span class="ubits">${bits.join(' · ')}</span>` : ''}${a.desc ? `<div class="udesc">${linkify(renderMarkup(a.desc), refs, btips)}</div>` : ''}</div>`;
}

// The middle column of the game's spawn table. Datasets built before the rename
// ship it as `depth`, so the un-rebuilt branch keeps working.
function unitDifficulty(u) { return u.difficulty != null ? u.difficulty : u.depth; }

// Which rift depths can place a common difficulty: directly from the shipped
// band or as the one-tier-higher extras added on depths 3–17.
function difficultyDepths(diff) {
  const bands = DATA.spawn_bands;
  if (!bands || !diff) return '';
  const ds = Object.keys(bands).map(Number)
    .filter(d => (bands[d][0] <= diff && diff <= bands[d][1]) || eliteDifficulty(d) === diff)
    .sort((a, b) => a - b);
  if (!ds.length) return '';
  const ranges = [];
  let start = ds[0], end = ds[0];
  for (const d of ds.slice(1)) {
    if (d === end + 1) end = d;
    else { ranges.push(start === end ? `${start}` : `${start}–${end}`); start = end = d; }
  }
  ranges.push(start === end ? `${start}` : `${start}–${end}`);
  return ranges.join(', ');
}

// One ladder across both spawn tables, for the Difficulty sort:
// commons 1-9, then the elite classes, then bosses, then everything that never
// spawns in a rift. The 15 units whose only role is escorting someone else have
// no rank of their own, so they sit just after the difficulty they arrive with
// rather than falling to the bottom among the summonables.
function monsterRank(u) {
  const d = unitDifficulty(u);
  if (d != null) return d;
  if (u.rare) return 10 + Math.max(0, RARE_CLASSES.indexOf(u.rare.class));
  if ((u.escorts || []).length) {
    const ds = u.escorts.map(n => unitDifficulty(DATA.units[n] || {})).filter(x => x != null);
    if (ds.length) return Math.min(...ds) + 0.5;
  }
  if (u.is_boss) return 13;
  return 14;                                  // summonable + companion
}

function monsterCard(u) {
  const card = el('div', 'card mon-card');
  card.id = unitCardId(u.name);
  const flags = [u.flying && 'Flying', u.stationary && 'Immobile', u.burrowing && 'Burrowing'].filter(Boolean);
  const resists = Object.entries(u.resists).sort((a, b) => b[1] - a[1])
    .map(([t, v]) => `<span class="ures" style="color:${TAGCOLOR[t] || 'var(--muted)'}">${v}% ${esc(t)}</span>`).join('');
  const abilities = u.abilities.map(a => renderAbility(a, u.refs, u.btips)).join('');
  const passives = u.passives.map(p => `<div class="upass">${linkify(renderMarkup(p), u.refs, u.btips)}</div>`).join('')
    + clarityPassive(u, true);
  const diff = unitDifficulty(u);
  const depths = difficultyDepths(diff);
  const diffBadge = diff
    ? `<span class="badge"${depths ? ` title="Spawns at depths ${depths}"` : ''}>Difficulty ${diff}</span>` : '';
  // Two separate facts, so two badges: the class the depth bands gate on, and
  // which of the six rosters it comes from.
  const rareBadge = u.rare
    ? `<span class="badge badge-rare">${esc(u.rare.class)} Elite</span>`
      + `<span class="badge badge-group">${esc(u.rare.group)}</span>`
      + (u.rare.max > 1
        ? `<span class="badge badge-spawn-count">Spawns ${u.rare.min === u.rare.max ? u.rare.min : `${u.rare.min}–${u.rare.max}`} at a time</span>`
        : '') : '';
  const typeBadge = u.is_boss ? '<span class="badge badge-boss">boss</span>'
    : u.is_companion ? '<span class="badge">companion</span>'
    : u.is_monster ? '' : '<span class="badge">summon</span>';
  // The spawn table's alpha column, both ways round. Not an evolution: nothing
  // transforms — one alpha is placed alongside the monsters it escorts.
  const uref = n => `<span class="xref" data-k="unit" data-n="${esc(n)}">${esc(n)}</span>`;
  const escorts = [
    u.escorted_by ? `<div class="uesc"><span class="uescl">Escorted by</span> ${uref(u.escorted_by)}</div>` : '',
    (u.escorts || []).length ? `<div class="uesc"><span class="uescl">Escorts</span> ${u.escorts.map(uref).join(', ')}</div>` : ''
  ].join('');
  const hp = u.hp ? `${u.hp} HP` : 'HP varies';
  card.innerHTML = `
    <div class="card-head">
      ${unitSprite(u, 'mon-art')}
      <div class="card-title">
        <div class="name">${esc(u.name)}</div>
        <div class="card-meta">${diffBadge}${rareBadge}${typeBadge}${u.tags.map(tagPill).join('')}</div>
        <div class="uline"><span class="uhp">❤ ${hp}</span>${u.shields ? `<span class="ush">◆ ${u.shields} SH</span>` : ''}${flags.length ? `<span class="uflags">${flags.join(' · ')}</span>` : ''}</div>
      </div>
    </div>
    ${escorts}
    ${resists ? `<div class="uresists">${resists}</div>` : ''}
    ${abilities ? `<div class="usec">Abilities</div>${abilities}` : ''}
    ${passives ? `<div class="usec">Passives</div>${passives}` : ''}
    ${effectsRow(u.effects, u.btips)}
    ${shareBtn('unit', u.name)}`;
  return card;
}

const MON = { search: '', types: null, pools: null, moves: null, tags: null,
              diffs: null, rares: null, depth: 0, sort: 'name' };
const MOVE_FLAG = { Flying: 'flying', Immobile: 'stationary', Burrowing: 'burrowing' };

// --- What can actually spawn at a given rift depth ---------------------------
// Mirrors the gates in LevelGenerator.__init__ rather than approximating them:
// the depth->difficulty band (shipped as spawn_bands), the elite band one above
// it, the alpha gate, the rare class band, the giant lockout, and the miniboss
// slot. Deliberately NOT modelled: the level mutators that fire on 15% of depths
// 8-20 and can replace the roster wholesale — folding those in would make almost
// everything possible almost everywhere and the selector would stop meaning much.
const RARE_CLASSES = ['Easy', 'Medium', 'Hard'];
const GIANT_GROUPS = new Set(['Idol', 'Super Spawner', 'Kaiju']);   // locked below depth 7
const MINIBOSS_GROUPS = new Set(['Super Spawner', 'Kaiju']);        // the depth%5 slot
function depthBand(d) { return (DATA.spawn_bands || {})[d]; }
function eliteDifficulty(d) {
  const b = depthBand(d);                       // get_elites: max band difficulty + 1
  return (b && d >= 3 && d <= 17) ? Math.min(b[1] + 1, 9) : null;
}
function depthRareClasses(d) {                  // get_rare_spawn_bounds
  return d < 9 ? ['Easy'] : d < 13 ? ['Easy', 'Medium'] : d < 17 ? ['Medium'] : ['Hard'];
}
function minibossClass(d) {                     // add_miniboss: ceil(depth/5), clamped
  return (d % 5 === 0 && d <= 20) ? RARE_CLASSES[Math.min(3, Math.ceil(d / 5)) - 1] : null;
}
function inDepthPool(u, d) {
  const band = depthBand(d);
  if (!band) return false;
  const diff = unitDifficulty(u);
  if (diff != null) {
    if (diff >= band[0] && diff <= band[1]) return true;
    if (diff === eliteDifficulty(d)) return true;
  }
  // An alpha rides in with the monsters it escorts, from depth 4 (add_alphas).
  if (d >= 4 && (u.escorts || []).some(n => {
    const e = unitDifficulty(DATA.units[n] || {});
    return e != null && e >= band[0] && e <= band[1];
  })) return true;
  if (u.rare) {
    if (d >= 4 && depthRareClasses(d).includes(u.rare.class)
        && (d > 6 || !GIANT_GROUPS.has(u.rare.group)))
      return true;
    // The miniboss slot passes an explicit group, so it sidesteps both the giant
    // lockout (a kaiju on depth 5) and the class band (Hard on depth 15).
    if (u.rare.class === minibossClass(d) && MINIBOSS_GROUPS.has(u.rare.group)) return true;
  }
  if (u.boss_kind === 'final' && d === 20) return true;
  if (u.boss_kind === 'mordred' && d === 21) return true;
  return false;
}
// Which chips a depth lights, and which of them are only partly in play.
function depthChipState(d) {
  const band = depthBand(d), diffs = new Set(), rares = new Set(), partial = new Set();
  if (band) for (let t = band[0]; t <= band[1]; t++) diffs.add(String(t));
  const el = eliteDifficulty(d);
  if (el) diffs.add(String(el));
  const general = d >= 4 ? depthRareClasses(d) : [];
  general.forEach(c => rares.add(c));
  const mb = minibossClass(d);
  if (mb) rares.add(mb);
  rares.forEach(c => {
    if (!general.includes(c)) partial.add(c);   // reachable only via the miniboss
    else if (d <= 6) partial.add(c);            // giants still locked out
  });
  return { diffs, rares, partial };
}
// Selecting a depth drives the chips; the pool it filters by stays the accurate
// one, so the chips are an indication of the depth rather than the query itself.
function setMonDepth(d) {
  MON.depth = d;
  const sel = $('#mon-depth');
  if (sel) sel.value = String(d);
  MON.diffs.clear(); MON.rares.clear();
  let partial = null;
  if (d) {
    const st = depthChipState(d);
    st.diffs.forEach(v => MON.diffs.add(v));
    st.rares.forEach(v => MON.rares.add(v));
    partial = st.partial;
  }
  syncChips($('#mon-diffs'));
  syncChips($('#mon-rares'), partial);
  if (MON._renderFilters) MON._renderFilters();
}
// Any hand-edited difficulty chip means the user is no longer asking "what
// spawns at depth N", so the depth drops away and the chips mean themselves.
function dropMonDepth() {
  if (!MON.depth) return;
  MON.depth = 0;
  const sel = $('#mon-depth');
  if (sel) sel.value = '0';
  syncChips($('#mon-rares'));      // clear any partial styling
  if (MON._renderFilters) MON._renderFilters();
}
function renderMonsters() {
  const q = MON.search.toLowerCase();
  let list = Object.values(DATA.units).filter(u => {
    if (MON.types.size) {
      const ty = u.is_boss ? 'boss' : u.is_companion ? 'companion' : u.is_monster ? 'monster' : 'summon';
      if (!MON.types.has(ty)) return false;
    }
    // The two difficulty rows are halves of one axis, so they OR with each other
    // (unlike the other chip groups, which AND). In depth mode the accurate pool
    // wins outright — the lit chips can't express the giant/miniboss exceptions.
    if (MON.depth) {
      if (!inDepthPool(u, MON.depth)) return false;
    } else if (MON.diffs.size || MON.rares.size) {
      const diff = unitDifficulty(u);
      let ok = diff != null && MON.diffs.has(String(diff));
      if (!ok && MON.diffs.size) ok = (u.escorts || []).some(n => {
        const e = unitDifficulty(DATA.units[n] || {});
        return e != null && MON.diffs.has(String(e));
      });
      if (!ok && u.rare) ok = MON.rares.has(u.rare.class);
      if (!ok) return false;
    }
    if (MON.pools.size) { for (const p of MON.pools) if (!(u.pools || []).includes(p)) return false; }
    if (MON.moves.size) { for (const mv of MON.moves) if (!u[MOVE_FLAG[mv]]) return false; }
    if (MON.tags.size) { for (const t of MON.tags) if (!u.tags.includes(t)) return false; }
    if (q) {
      const hay = stripMarkup(u.name + ' ' + u.tags.join(' ') + ' '
        + u.abilities.map(a => a.name + ' ' + (a.desc || '')).join(' ') + ' '
        + u.passives.join(' ') + (u.clarity ? ' clarity' : '')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sorters = {
    name: (a, b) => a.name.localeCompare(b.name),
    difficulty: (a, b) => monsterRank(a) - monsterRank(b) || a.name.localeCompare(b.name),
    hp: (a, b) => b.hp - a.hp || a.name.localeCompare(b.name),
  };
  list.sort(sorters[MON.sort]);
  const grid = $('#mon-grid');
  grid.innerHTML = '';
  if (!list.length) grid.appendChild(el('div', 'empty', 'No monsters match.'));
  list.forEach(u => grid.appendChild(monsterCard(u)));
  $('#mon-count').textContent = `${list.length} of ${Object.keys(DATA.units).length} units`;
}

// ---------------------------------------------------------------------------
// COSTUMES (wardrobe outfits)
// ---------------------------------------------------------------------------
// Cosmetic player skins whose unlock conditions spoil bosses, vaults and secret
// interactions, so the ART is hidden behind a spoiler veil by default. The name
// and the unlock condition are always visible — they're what you'd look this up
// for; the reveal is the picture. Individual reveals persist so a costume you
// chose to see stays seen across reloads.
const COS = { search: '', showAll: false };
const COS_KEY = 'rw3_costumes_revealed_v1';
let COS_REVEALED = new Set();

function loadRevealed() {
  try { COS_REVEALED = new Set(JSON.parse(localStorage.getItem(COS_KEY)) || []); }
  catch (e) { COS_REVEALED = new Set(); }
}
function saveRevealed() {
  try { localStorage.setItem(COS_KEY, JSON.stringify([...COS_REVEALED])); } catch (e) {}
}
// A costume with no unlock achievement (the default Wizard) is available from
// the start, so there is nothing to spoil: always shown, and not toggleable.
function costumeFree(c) { return !c.achievement; }
let COS_FREE = new Set();
function costumeShownByName(name) {
  return COS_FREE.has(name) || COS.showAll || COS_REVEALED.has(name);
}
function costumeShown(c) { return costumeFree(c) || COS.showAll || COS_REVEALED.has(c.name); }

const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true">' +
  '<path d="M3 3l18 18"/>' +
  '<path d="M10.6 6.2A9.9 9.9 0 0 1 12 6c5 0 9 4.5 10 6-.4.7-1.4 2-2.9 3.2"/>' +
  '<path d="M6.6 8.2C4.6 9.5 3.3 11.3 2 12c1 1.5 5 6 10 6 1.3 0 2.5-.3 3.6-.8"/>' +
  '<path d="M9.9 10.2a3 3 0 0 0 4.1 4.2"/></svg>';

function costumeCard(c) {
  const card = el('div', 'card cos-card');
  card.id = 'cos-' + slug(c.name);
  card.dataset.name = c.name;
  const free = costumeFree(c);
  const shown = costumeShown(c);
  if (free) card.classList.add('cos-open');      // no spoiler: no veil, no toggle
  else {
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', shown ? 'true' : 'false');
    card.setAttribute('aria-label', `${c.name} costume art, ${shown ? 'revealed' : 'hidden as a spoiler'}`);
  }
  card.classList.toggle('revealed', shown);
  // Same spritesheet convention as units: cols = idle frames, idle = last row.
  const anim = c.cols > 1 ? ' c' + c.cols : '';
  const unlock = c.unlock
    ? `<div class="cos-unlock">${esc(c.unlock)}</div>`
    : `<div class="cos-unlock free">Unlocked from the start</div>`;
  card.innerHTML = `
    <div class="cos-art-wrap">
      <div class="sprite cos-art${anim}" style="--cols:${c.cols || 1};--rows:${c.rows || 1};background-image:url(icons/costumes/${esc(c.icon)})"></div>
      <div class="cos-veil">${EYE_OFF_SVG}<span class="cos-hint">Click to reveal</span></div>
    </div>
    <div class="cos-name">${esc(c.name)}</div>
    ${unlock}`;
  return card;
}

// Update one card in place (rather than re-rendering the grid) so the clicked
// card keeps DOM focus and its idle animation doesn't restart.
function syncCostumeCard(card, shown) {
  card.classList.toggle('revealed', shown);
  card.setAttribute('aria-pressed', shown ? 'true' : 'false');
  card.setAttribute('aria-label', `${card.dataset.name} costume art, ${shown ? 'revealed' : 'hidden as a spoiler'}`);
}
function updateCostumeCount() {
  const out = $('#cos-count');
  if (!out) return;
  const cards = $$('#cos-grid .cos-card');
  const revealed = cards.filter(c => c.classList.contains('revealed')).length;
  out.textContent = `${cards.length} of ${(DATA.costumes || []).length} costumes · ${revealed} revealed`;
}
function toggleCostume(name) {
  if (COS_FREE.has(name)) return;               // nothing to hide
  // With "Show all" on everything is already visible, so a click there means
  // "keep this one when Show all goes back off" rather than hiding it now.
  if (COS.showAll) COS_REVEALED.add(name);
  else if (COS_REVEALED.has(name)) COS_REVEALED.delete(name);
  else COS_REVEALED.add(name);
  saveRevealed();
  // The same costume can be on screen twice (its tab + Recent changes), so sync
  // every copy, not just the one clicked.
  const shown = costumeShownByName(name);
  $$('.cos-card').forEach(c => { if (c.dataset.name === name) syncCostumeCard(c, shown); });
  updateCostumeCount();
}

function setCostumeShowAll(on) {
  COS.showAll = on;
  const b = $('#cos-showall');
  if (b) {
    b.classList.toggle('active', on);
    b.textContent = on ? 'Hide all' : 'Show all';
    b.title = on ? 'Re-hide every costume image (clears individual reveals)' : 'Reveal every costume image';
  }
  if (!on) { COS_REVEALED.clear(); saveRevealed(); }   // "Hide all" is a full reset
  renderCostumes();
}

function renderCostumes() {
  const grid = $('#cos-grid');
  if (!grid) return;
  const all = DATA.costumes || [];
  const q = COS.search.toLowerCase();
  const list = q
    ? all.filter(c => (c.name + ' ' + (c.unlock || '')).toLowerCase().includes(q))
    : all;
  grid.innerHTML = '';
  if (!list.length) grid.appendChild(el('div', 'empty', 'No costumes match.'));
  list.forEach(c => grid.appendChild(costumeCard(c)));
  updateCostumeCount();
}

// ---------------------------------------------------------------------------
// RECENT CHANGES
// ---------------------------------------------------------------------------
// history.json records the date each name was FIRST SEEN in this dataset (see
// history.py — the game itself carries no timestamps). Bulk first-imports are
// flagged as baselines and excluded here: they're this project learning to read
// a category, not the game shipping 350 items in a day.
let HISTORY = null;
const RECENT_KIND_LABEL = { spell: 'Spells', equipment: 'Equipment', component: 'Components',
                            unit: 'Monsters & units', costume: 'Costumes' };
const RECENT_KIND_ORDER = ['spell', 'equipment', 'component', 'unit', 'costume'];
// Shown when a branch has no changes to report — either nothing recorded yet, or
// everything recorded is baseline (live was reset to a clean slate).
const RECENT_EMPTY = 'Nothing so far. New changes will show up here.';

function historyBranch() {
  const id = (ACTIVE_VERSION && ACTIVE_VERSION.id) || 'live';
  return (HISTORY && HISTORY.branches && HISTORY.branches[id]) || null;
}

// The real card from the entry's own tab, so an addition reads exactly as it
// does natively. Ids are stripped: the native tab owns the id that cross-ref
// navigation resolves, and duplicates would be invalid HTML.
function recentCard(kind, name) {
  const find = coll => (coll || []).find(i => i.name === name);
  let node = null;
  if (kind === 'spell') { const s = find(DATA.spells); node = s && spellCard(s); }
  else if (kind === 'equipment') { const e = find(DATA.equipment); node = e && equipmentCard(e); }
  else if (kind === 'component') { const c = find(DATA.components); node = c && componentCard(c); }
  else if (kind === 'unit') { const u = DATA.units && DATA.units[name]; node = u && monsterCard(u); }
  else if (kind === 'costume') { const c = find(DATA.costumes); node = c && costumeCard(c); }
  if (node) node.removeAttribute('id');
  return node;
}

// Field-level diff for a changed entry: {f: field, o: old, n: new} rows from
// history.py. Values are game text, so they render through the same markup
// pipeline as the cards (renderMarkup escapes as it goes).
// A value that parses as a JSON object/array is structured data, not game text:
// escape it, or renderMarkup would read its brackets as [markup] tokens. Game
// text like "[Holy] allies" never parses as JSON, so it still renders coloured.
function diffValue(s) {
  if (typeof s === 'string' && /^[[{]/.test(s.trim())) {
    try {
      const v = JSON.parse(s);
      if (v && typeof v === 'object') return esc(s);
    } catch (e) { /* game text, fall through */ }
  }
  return renderMarkup(s);
}

function diffBlock(rows) {
  const box = el('div', 'rc-diff');
  box.innerHTML = (rows || []).map(r => {
    // Field paths read like "upgrades: Impalement.level" — show the leaf plainly.
    const label = esc(r.f || 'value');
    // `op` rows are membership, not a value transition: one word, one colour,
    // no arrow — "present → removed" reads as nonsense.
    if (r.op) {
      const cls = r.op === 'added' ? 'rc-dnew' : 'rc-dold';
      const val = r.v ? ` <span class="${cls}">${diffValue(r.v)}</span>` : '';
      return `<div class="rc-drow">
        <span class="rc-dfield">${label}</span>
        <span class="rc-dvals"><span class="rc-dop ${esc(r.op)}">${esc(r.op)}</span>${val}</span>
      </div>`;
    }
    const long = (r.o || '').length + (r.n || '').length > 60;
    return `<div class="rc-drow${long ? ' long' : ''}">
      <span class="rc-dfield">${label}</span>
      <span class="rc-dvals">
        <span class="rc-dold">${diffValue(r.o)}</span>
        <span class="rc-darrow">→</span>
        <span class="rc-dnew">${diffValue(r.n)}</span>
      </span>
    </div>`;
  }).join('');
  return box;
}

function renderRecent() {
  const body = $('#recent-body');
  if (!body) return;
  const br = historyBranch();
  body.innerHTML = '';
  if (!br || (!br.added && !br.changed)) {
    body.appendChild(el('div', 'empty', RECENT_EMPTY));
    return;
  }
  const added = br.added || {}, changed = br.changed || {};
  const baseline = br.baseline || {}, builds = br.builds || {};
  // A build can be pure rebalance (no additions at all), so take both key sets.
  const dates = [...new Set([...Object.keys(added), ...Object.keys(changed)])].sort().reverse();

  let sections = 0;
  for (const date of dates) {
    // Each kind that gained entries on this date, minus its bulk first-import.
    const kinds = RECENT_KIND_ORDER
      .filter(k => ((added[date] || {})[k] || []).length && baseline[k] !== date)
      .map(k => [k, added[date][k]]);
    const changedKinds = RECENT_KIND_ORDER
      .map(k => [k, (changed[date] || {})[k] || null])
      .filter(([, entries]) => entries && Object.keys(entries).length);
    if (!kinds.length && !changedKinds.length) continue;
    sections++;
    const total = kinds.reduce((n, [, names]) => n + names.length, 0);
    const build = builds[date] ? ` <span class="rc-build">build ${esc(builds[date])}</span>` : '';
    const sec = el('section', 'rc-section');
    const totalChanged = changedKinds.reduce((n, [, e]) => n + Object.keys(e).length, 0);
    const counts = [total ? `${total} new` : '', totalChanged ? `${totalChanged} changed` : '']
      .filter(Boolean).join(' · ');
    sec.innerHTML = `<h3 class="rc-title">${esc(date)}${build}<span class="rc-total">${counts}</span></h3>`;
    for (const [kind, names] of kinds) {
      sec.appendChild(el('div', 'rc-kind',
        `${esc(RECENT_KIND_LABEL[kind] || kind)} <span class="rc-kcount">${names.length}</span>`));
      const grid = el('div', 'grid');
      for (const n of names) {
        const card = recentCard(kind, n);
        // History is append-only across builds; something a later patch removed
        // has no card in this dataset, so name it rather than dropping it.
        grid.appendChild(card || el('div', 'card rc-gone', `${esc(n)} — no longer in this version`));
      }
      sec.appendChild(grid);
    }
    // Buffs / nerfs / reworks: the card as it reads NOW, plus what moved.
    for (const [kind, entries] of changedKinds) {
      const names = Object.keys(entries).sort();
      sec.appendChild(el('div', 'rc-kind',
        `${esc(RECENT_KIND_LABEL[kind] || kind)} changed <span class="rc-kcount">${names.length}</span>`));
      const grid = el('div', 'grid');
      for (const n of names) {
        const card = recentCard(kind, n);
        const wrap = el('div', 'rc-change');
        wrap.appendChild(card || el('div', 'card rc-gone', `${esc(n)} — no longer in this version`));
        wrap.appendChild(diffBlock(entries[n]));
        grid.appendChild(wrap);
      }
      sec.appendChild(grid);
    }
    body.appendChild(sec);
  }
  if (!sections) body.appendChild(el('div', 'empty', RECENT_EMPTY));
}

// ---------------------------------------------------------------------------
// COMPONENT INVENTORY ("I have 2 Chaos Seeds and 1 Blood Basin")
// ---------------------------------------------------------------------------
let INVENTORY = {};        // component name -> count
let CP_BY_NAME = {};       // name -> component object
const INV_KEY = 'rw3_inventory';

function loadInv() {
  try { INVENTORY = JSON.parse(localStorage.getItem(INV_KEY)) || {}; } catch (e) { INVENTORY = {}; }
}
function saveInv() {
  try { localStorage.setItem(INV_KEY, JSON.stringify(INVENTORY)); } catch (e) {}
}
function invRefresh() { renderInventory(); renderComponents(); renderBuild(); renderEquipment(); }
function invChange(name, d) {
  const n = (INVENTORY[name] || 0) + d;
  if (n <= 0) delete INVENTORY[name]; else INVENTORY[name] = n;
  saveInv();
  invRefresh();
}
function invRemove(name) { delete INVENTORY[name]; saveInv(); invRefresh(); }
function invClear() { INVENTORY = {}; saveInv(); invRefresh(); }

// Essence pool derived from the component inventory (each component contributes
// one of each of its tags per copy held).
function inventoryEssences() {
  const tot = {};
  for (const [name, n] of Object.entries(INVENTORY)) {
    const c = CP_BY_NAME[name];
    if (!c) continue;
    for (const t of c.tags) { if (t === 'Any') continue; tot[t] = (tot[t] || 0) + n; }
  }
  return tot;
}
function invChipsHtml() {
  return Object.keys(INVENTORY)
    .sort((a, b) => { const ca = CP_BY_NAME[a], cb = CP_BY_NAME[b]; return (ca && cb ? (ca.tier - cb.tier || a.localeCompare(b)) : a.localeCompare(b)); })
    .map(name => {
      const c = CP_BY_NAME[name];
      const ic = c ? `<img src="icons/components/${esc(c.icon)}${IV}" onerror="this.remove()">` : '';
      return `<span class="inv-chip">${ic}<span class="inv-name">${esc(name)}</span>
        <span class="inv-qty"><button data-inv="${esc(name)}" data-d="-1">−</button><b>${INVENTORY[name]}</b><button data-inv="${esc(name)}" data-d="1">＋</button></span>
        <button class="inv-rm" data-inv-rm="${esc(name)}" title="Remove">✕</button></span>`;
    }).join('');
}
function essenceChipsHtml() {
  const tot = inventoryEssences();
  return Object.entries(tot).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([t, n]) => `<span class="req" style="color:${TAGCOLOR[t] || 'var(--muted)'}"><span class="n">${n}×</span> ${esc(t)}</span>`).join('');
}
function renderInventory() {
  const names = Object.keys(INVENTORY);
  const has = names.length > 0;
  const count = names.reduce((a, n) => a + INVENTORY[n], 0);
  const chips = invChipsHtml();
  const essences = essenceChipsHtml();

  // Components-tab section
  const cp = $('#cp-inventory');
  if (cp) {
    if (!has) { cp.classList.add('hidden'); cp.innerHTML = ''; }
    else {
      cp.classList.remove('hidden');
      cp.innerHTML = `<div class="inv-head"><span class="inv-title">My components <span class="wl-badge">${count}</span></span><button class="btn-ghost inv-clear">Clear</button></div>
        <div class="inv-chips">${chips}</div>
        <div class="inv-essences"><span class="inv-ess-label">Essence pool:</span> ${essences || '—'}</div>
        <div class="inv-tip"><a class="tablink" data-find-craftable href="#">Find craftable equipment →</a></div>`;
    }
  }
  // The Equipment tab's component pool (renderPool) now reflects the inventory,
  // so the old compact read-only readout is gone.
}
function wireInventory() {
  document.addEventListener('click', e => {
    const inc = e.target.closest && e.target.closest('[data-inv]');
    if (inc) { invChange(inc.dataset.inv, parseInt(inc.dataset.d, 10)); return; }
    const rm = e.target.closest && e.target.closest('[data-inv-rm]');
    if (rm) { invRemove(rm.dataset.invRm); return; }
    const add = e.target.closest && e.target.closest('[data-addcomp]');
    if (add) { invChange(add.dataset.addcomp, 1); return; }
    const cl = e.target.closest && e.target.closest('.inv-clear');
    if (cl) { invClear(); return; }
    const fc = e.target.closest && e.target.closest('[data-find-craftable]');
    if (fc) {
      e.preventDefault();
      switchTab('equipment');
      if (!EQ.craftableOnly) { EQ.craftableOnly = true; const b = $('#eq-craftable'); if (b) b.classList.add('active'); renderEquipment(); }
      return;
    }
    const go = e.target.closest && e.target.closest('[data-goto]');
    if (go) { e.preventDefault(); switchTab(go.dataset.goto); return; }
  });
}

// ---------------------------------------------------------------------------
// CRAFTING LOGIC
// ---------------------------------------------------------------------------
// Single-item craftability from a flat essence pool. Because a single recipe
// may draw from the entire inventory and any unused essences of a committed
// component are simply wasted, this flat check is exact for one item.
// returns {ok, missing} where missing is how many essences short.
function evalRecipe(recipe, pool) {
  const avail = { ...pool };
  let anyNeed = 0, missing = 0;
  for (const [tag, n] of recipe) {
    if (tag === 'Any') { anyNeed += n; continue; }
    const have = avail[tag] || 0;
    const use = Math.min(have, n);
    avail[tag] = have - use;
    if (use < n) missing += (n - use);
  }
  let leftover = 0;
  for (const k in avail) leftover += avail[k];
  if (leftover < anyNeed) missing += (anyNeed - leftover);
  return { ok: missing === 0, missing };
}

function recipeNeeds(recipe) {
  const specifics = {}; let anyNeed = 0, total = 0;
  for (const [tag, n] of recipe) {
    total += n;
    if (tag === 'Any') anyNeed += n; else specifics[tag] = (specifics[tag] || 0) + n;
  }
  return { specifics, anyNeed, total };
}

// Crafting commits WHOLE components: a component's full tag set is spent on one
// recipe (extra tags wasted, never shared). Greedily satisfy one recipe from a
// pool of component instances; returns which were used + remaining shortfalls.
function satisfyFromPool(recipe, pool, avail) {
  const { specifics, total } = recipeNeeds(recipe);
  const need = { ...specifics };
  const used = [];
  let E = 0;
  // Phase 1: cover specific tags, preferring components that cover the most
  // still-needed tags with the least waste.
  while (Object.values(need).some(v => v > 0)) {
    let best = -1, bestCov = 0, bestWaste = Infinity;
    for (const i of avail) {
      const tags = pool[i].tags;
      let cov = 0;
      for (const t of tags) if (need[t] > 0) cov++;
      if (cov <= 0) continue;
      const waste = tags.length - cov;
      if (cov > bestCov || (cov === bestCov && waste < bestWaste)) { best = i; bestCov = cov; bestWaste = waste; }
    }
    if (best < 0) break;                 // cannot cover remaining specifics
    avail.delete(best); used.push(best); E += pool[best].tags.length;
    for (const t of pool[best].tags) if (need[t] > 0) need[t]--;
  }
  const specificsMet = Object.values(need).every(v => v <= 0);
  // Phase 2: commit more components (smallest first to minimize waste) until we
  // have enough total essences to also fill the Any slots.
  if (specificsMet) {
    while (E < total && avail.size) {
      let best = -1, bestLen = Infinity;
      for (const i of avail) { const l = pool[i].tags.length; if (l < bestLen) { bestLen = l; best = i; } }
      avail.delete(best); used.push(best); E += pool[best].tags.length;
    }
  }
  return { ok: specificsMet && E >= total, used, need, E, total, specificsMet };
}

function expandInventory() {
  const pool = [];
  for (const [name, n] of Object.entries(INVENTORY)) {
    const c = CP_BY_NAME[name];
    if (!c) continue;
    const tags = c.tags.filter(t => t !== 'Any');
    for (let i = 0; i < n; i++) pool.push({ name, tags });
  }
  return pool;
}

// Allocate the inventory across all build items (no component shared between
// items). Best-effort: hardest recipes first. Returns per-item status + leftovers.
function planBuild() {
  const pool = expandInventory();
  const avail = new Set(pool.map((_, i) => i));
  const names = [...WISH];
  const order = names.slice().sort((a, b) => {
    const ea = EQ_BY_NAME[a], eb = EQ_BY_NAME[b];
    return (eb ? eb.recipe_cost : 0) - (ea ? ea.recipe_cost : 0);
  });
  const status = {};
  for (const name of order) {
    const e = EQ_BY_NAME[name];
    if (!e) { status[name] = { ok: false, need: {}, E: 0, total: 0, specificsMet: false, usedNames: [] }; continue; }
    // Trial on a copy; only consume components from the real pool if it succeeds.
    const r = satisfyFromPool(e.recipe, pool, new Set(avail));
    if (r.ok) r.used.forEach(i => avail.delete(i));
    status[name] = { ...r, usedNames: r.ok ? r.used.map(i => pool[i].name) : [] };
  }
  const leftover = {};
  for (const i of avail) leftover[pool[i].name] = (leftover[pool[i].name] || 0) + 1;
  return { status, leftover, hasInventory: pool.length > 0 };
}

// ---------------------------------------------------------------------------
// GUIDE — shareable build guides (Spells/upgrades + Equipment), URL-encoded
// ---------------------------------------------------------------------------
// A guide has two ordered "supersections" — SP (spells & upgrades, the points
// you spend leveling) and EQUIPMENT (a separately-earned currency). Each is a
// list of labeled sections (heading from a fixed vocab); each section holds
// ordered items; each item is an OR-group of ids (alternatives, e.g. "A or B").
// The whole thing lives in the URL `?g=` (see encodeGuide). The Guide tab is in
// VIEW mode when the URL carries a `?g=`, and EDIT mode otherwise.
const GUIDE_PARAM = 'g';
const GUIDE_VER = '1';
const GUIDE_TITLE_MAX = 40;
const CORE = 'C';
// Top-level field separator. `_` is one of the few chars URLSearchParams leaves
// un-percent-encoded (along with `.-*`), so share URLs stay clean (no `%7E`).
const GUIDE_SEP = '_';
// Heading letter -> display label. The letter is ALSO the section delimiter in
// the URL: it's uppercase, so it never collides with the lowercase base36 ids.
// APPEND-ONLY — a new heading must take an unused letter or old links re-map.
const GUIDE_HEADINGS = [
  ['C', 'Core'], ['E', 'Early'], ['T', 'Late'], ['L', 'Luxury'],
  ['U', 'Utility'], ['D', 'Defensive'], ['A', 'AoE'], ['N', 'Not Recommended'],
  ['M', 'Maybe'], ['V', 'Variant 1'], ['W', 'Variant 2'], ['X', 'Variant 3'],
];
const HEADING_LABEL = Object.fromEntries(GUIDE_HEADINGS);
// A custom-titled section. Like a heading letter it both starts a section and is
// uppercase (so it never collides with lowercase base36 ids), but it is followed
// by a 1-char base36 LENGTH then that many label chars. Length-prefixing (vs. a
// terminator) is what lets the label safely contain '-' (the OR-separator) and
// spaces — the parser counts rather than scanning for a delimiter. APPEND-ONLY
// like the headings: 'Z' is now reserved. The label alphabet is restricted to
// [a-z0-9], space, hyphen and apostrophe: that keeps the shared URL clean (only
// the apostrophe ever percent-encodes; space rides as '+') and dodges the chars
// that carry structural meaning (uppercase = section, '.' = item, '_' = field).
const CUSTOM = 'Z';
const GUIDE_CUSTOM_MAX = 30;
const cleanCustom = s => (s || '').toLowerCase().replace(/[^a-z0-9 '-]/g, '').slice(0, GUIDE_CUSTOM_MAX);
// What to show for a section's label (handles fixed headings + custom + Core).
function sectionLabel(sec) {
  if (sec.h === CUSTOM) return sec.label || 'Custom';
  return HEADING_LABEL[sec.h] || 'Core';
}

// id lookups for the SP track (spells + upgrades share one `sp_id` space)
let SP_BY_ID = {};   // sp_id -> {kind:'spell'|'upgrade', name, spell, level, icon, has_icon}
function buildSpLookup() {
  SP_BY_ID = {};
  for (const s of DATA.spells) {
    if (s.sp_id == null) continue;
    SP_BY_ID[s.sp_id] = {
      kind: 'spell', name: s.name, spell: s.name, level: s.level,
      icon: s.icon, has_icon: s.has_icon, forbidden: !!s.forbidden,
      granted_by: s.granted_by || ''
    };
    for (const u of s.upgrades || []) {
      if (u.sp_id == null) continue;
      SP_BY_ID[u.sp_id] = { kind: 'upgrade', name: u.name, spell: s.name, level: u.level, icon: s.icon, has_icon: s.has_icon };
    }
  }
}

// --- Guide state ---
// GUIDE = { title, sp:[section], eq:[section] }; section = { h, items }; item = [id,…]
let GUIDE = null;
let GUIDE_MODE = 'view';   // 'view' | 'edit'

function emptyGuide() { return { title: '', sp: [{ h: CORE, items: [] }], eq: [{ h: CORE, items: [] }] }; }
function ensureCore(track) { if (!track.some(s => s.h === CORE)) track.unshift({ h: CORE, items: [] }); }
function trackOf(superKey) { return superKey === 'eq' ? GUIDE.eq : GUIDE.sp; }
function flattenIds(secs) { const out = []; for (const s of secs) for (const it of s.items) out.push(...it); return out; }

// An upgrade is only legal if its parent spell appears in a STRICTLY EARLIER
// item (you can't upgrade a spell you haven't learned). Enforced on decode and
// after every edit, so both shared and authored guides stay valid.
function sanitizeUpgrades(secs) {
  const learned = new Set();
  for (const sec of secs) {
    const kept = [];
    for (const item of sec.items) {
      const ok = item.filter(id => {
        const e = SP_BY_ID[id];
        if (!e) return false;
        return !(e.kind === 'upgrade' && !learned.has(e.spell));
      });
      if (ok.length) kept.push(ok);
      for (const id of ok) { const e = SP_BY_ID[id]; if (e && e.kind === 'spell') learned.add(e.name); }
    }
    sec.items = kept;
  }
}

// --- URL encoding ----------------------------------------------------------
// g = VER _ <equipment> _ <sp> _ <title?>   ('_' = GUIDE_SEP, see above)
//   track   = section*          (sections run together; an uppercase HEADING
//                                letter starts each one)
//   section = HEADING item ('.' item)*
//   item    = id ('-' id)*      ('-' joins OR-alternatives; ids are base36)
// Ids are variable-length and self-delimiting (a run of [0-9a-z] between the
// uppercase / '.' / '-' markers), so there's no id ceiling — a large id just
// takes one more char. Unknown ids (removed or newer content) drop on decode.
function encHead(sec) {
  // Custom: marker + base36 length + raw label (see CUSTOM). Otherwise a single
  // heading letter, which doubles as the section-start delimiter.
  if (sec.h !== CUSTOM) return sec.h;
  const label = cleanCustom(sec.label);
  return CUSTOM + label.length.toString(36) + label;
}
function encTrack(secs) {
  return secs.filter(s => s.items.length).map(sec =>
    encHead(sec) + sec.items.map(it => it.map(id => id.toString(36)).join('-')).join('.')
  ).join('');
}
function encodeGuide(g) {
  // Title is left raw and kept LAST: URLSearchParams.set encodes the whole `g`
  // value (so don't double-encode here), and slice(3).join(SEP) on decode lets a
  // title even contain the separator char.
  return [GUIDE_VER, encTrack(g.eq), encTrack(g.sp), g.title || ''].join(GUIDE_SEP);
}
function parseTrack(str, valid) {
  const secs = [];
  let cur = null, item = null, tok = '';
  const flushTok = () => { if (tok) { const id = parseInt(tok, 36); if (item && valid(id)) item.push(id); tok = ''; } };
  const flushItem = () => { flushTok(); if (cur && item && item.length) cur.items.push(item); item = null; };
  const startSec = sec => { flushItem(); cur = sec; secs.push(cur); item = []; };
  // Index-based so the custom marker can consume a fixed run of label chars.
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === CUSTOM) {
      const len = parseInt(str[i + 1] || '0', 36) || 0;
      const label = cleanCustom(str.slice(i + 2, i + 2 + len));
      startSec({ h: CUSTOM, label, items: [] });
      i += 1 + len;   // skip the length char + label (loop's i++ skips the marker)
    }
    else if (ch >= 'A' && ch <= 'Z') { startSec({ h: HEADING_LABEL[ch] ? ch : CORE, items: [] }); }
    else if (ch === '.') { flushItem(); item = []; }
    else if (ch === '-') { flushTok(); }
    else if (cur) { tok += ch; }
  }
  flushItem();
  return secs.filter(s => s.items.length);
}
function decodeGuide(str) {
  const parts = String(str).split(GUIDE_SEP);
  const eq = parseTrack(parts[1] || '', id => EQ_NAME_BY_ID[id] != null);
  const sp = parseTrack(parts[2] || '', id => SP_BY_ID[id] != null);
  const title = parts.slice(3).join(GUIDE_SEP);   // already decoded by URLSearchParams.get
  const g = { title: title.slice(0, GUIDE_TITLE_MAX), sp, eq };
  ensureCore(g.sp); ensureCore(g.eq);
  sanitizeUpgrades(g.sp);
  return g;
}

function guideInUrl() { return new URL(location.href).searchParams.get(GUIDE_PARAM); }
function loadGuideFromUrl() { const g = guideInUrl(); GUIDE = g ? decodeGuide(g) : null; }
function guideHasContent() { return GUIDE && (GUIDE.title || flattenIds(GUIDE.sp).length || flattenIds(GUIDE.eq).length); }
function updateGuideUrl() {
  const url = new URL(location.href);
  if (guideHasContent()) url.searchParams.set(GUIDE_PARAM, encodeGuide(GUIDE));
  else url.searchParams.delete(GUIDE_PARAM);
  history.replaceState(null, '', url);
}
// Explicit one-way transfer: copy this guide's equipment into the Wishlist
// (the localStorage build) and persist. Triggered by the view-mode button so a
// guide never silently mutates the reader's Wishlist.
function sendGuideEquipToWishlist(btn) {
  let added = 0;
  for (const id of flattenIds(GUIDE.eq)) { const n = EQ_NAME_BY_ID[id]; if (n && !WISH.has(n)) { WISH.add(n); added++; } }
  saveBuild(); renderBuild(); renderEquipment();
  if (!btn) return;
  const orig = btn.innerHTML;
  btn.innerHTML = added ? `✓ Added ${added} to Wishlist` : '✓ Already in Wishlist';
  setTimeout(() => { btn.innerHTML = orig; }, 1800);
}

// --- Rendering -------------------------------------------------------------
function renderGuide() {
  const root = $('#guide-root'); if (!root) return;
  if (!GUIDE) GUIDE = emptyGuide();
  const editing = GUIDE_MODE === 'edit';
  root.classList.toggle('editing', editing);
  const has = guideHasContent();
  root.innerHTML =
    guideHeadHtml(editing, has) +
    (editing ? `<div class="g-instr">Build a shareable guide. Add spells/upgrades and equipment to sections, drag to set priority order, and group alternatives with <b>+or</b>. The link updates live as you edit, so just copy it to share.</div>` : '') +
    superHtml('sp', 'Spells &amp; Upgrades', GUIDE.sp, editing) +
    superHtml('eq', 'Equipment', GUIDE.eq, editing) +
    (!editing && !has ? `<div class="g-empty">This guide is empty.</div>` : '');
}
function guideHeadHtml(editing, has) {
  const title = editing
    ? `<input id="guide-title-input" class="g-title-input" maxlength="${GUIDE_TITLE_MAX}" placeholder="Untitled build" value="${esc(GUIDE.title)}">`
    : `<h2 class="g-title">${esc(GUIDE.title || 'Untitled build')}</h2>`;
  const actions = editing
    ? `${has ? `<button class="btn-ghost" data-guide-mode="view">✓ Done</button>` : ''}<button class="btn-ghost" data-guide-copy>🔗 Copy link</button>`
    : `<button class="btn-ghost" data-guide-mode="edit">✎ Edit</button><button class="btn-ghost" data-guide-copy>🔗 Copy link</button>`;
  return `<div class="g-head">${title}<div class="g-head-actions">${actions}</div></div>`;
}
function superHtml(superKey, label, secs, editing) {
  // In view mode, hide empty sections (and the whole supersection if it's empty)
  // so a reader never sees a bare heading. Edit mode shows everything.
  const list = editing ? secs : secs.filter(s => s.items.length);
  if (!editing && !list.length) return '';
  let action = '';
  if (superKey === 'eq') {
    action = editing
      ? `<button class="btn-ghost g-import" data-import-eq title="Copy the equipment from your Wishlist into the Core section">⇣ Import from Wishlist</button>`
      : `<button class="btn-ghost" data-send-wishlist title="Add this guide's equipment to your Wishlist on the Equipment tab">← Send to Wishlist</button>`;
  }
  const body = list.map((sec, si) => sectionHtml(superKey, sec, si, list.length, editing)).join('');
  return `<section class="g-super" data-super="${superKey}">
    <div class="g-super-head"><h3>${label}</h3>${action}</div>
    <div class="g-sections">${body}</div>
    ${editing ? `<div class="g-super-foot"><button class="btn-ghost" data-add-section="${superKey}">+ Add section</button></div>` : ''}
  </section>`;
}
function sectionHtml(superKey, sec, si, total, editing) {
  let head;
  if (editing) {
    const isCore = sec.h === CORE;
    let sel;
    if (isCore) {
      sel = `<span class="g-sec-label h-C">Core</span>`;
    } else {
      const opts = GUIDE_HEADINGS.filter(([l]) => l !== CORE)
        .map(([l, lab]) => `<option value="${l}"${l === sec.h ? ' selected' : ''}>${lab}</option>`).join('')
        + `<option value="${CUSTOM}"${sec.h === CUSTOM ? ' selected' : ''}>Custom…</option>`;
      sel = `<select class="g-sec-select h-${sec.h}" data-heading data-super="${superKey}" data-sec="${si}">${opts}</select>`
        + (sec.h === CUSTOM
          ? `<input class="g-sec-custom" data-sec-custom data-super="${superKey}" data-sec="${si}" maxlength="${GUIDE_CUSTOM_MAX}" placeholder="Section name" value="${esc(sec.label || '')}">`
          : '');
    }
    head = `<div class="g-sec-head editing">${sel}<span class="g-sec-tools">
      <button class="g-iconbtn" data-sec-move="up" data-super="${superKey}" data-sec="${si}" title="Move up"${si === 0 ? ' disabled' : ''}>↑</button>
      <button class="g-iconbtn" data-sec-move="down" data-super="${superKey}" data-sec="${si}" title="Move down"${si === total - 1 ? ' disabled' : ''}>↓</button>
      ${isCore ? '' : `<button class="g-iconbtn danger" data-sec-remove data-super="${superKey}" data-sec="${si}" title="Remove section">✕</button>`}
    </span></div>`;
  } else {
    head = `<div class="g-sec-head"><span class="g-sec-label h-${sec.h}">${esc(sectionLabel(sec))}</span></div>`;
  }
  const items = sec.items.map((it, ii) => itemHtml(superKey, it, si, ii, editing)).join('');
  const add = editing ? `<button class="g-add-item" data-add-item data-super="${superKey}" data-sec="${si}">+ ${superKey === 'eq' ? 'equipment' : 'spell / upgrade'}</button>` : '';
  return `<div class="g-section" data-super="${superKey}" data-sec="${si}">${head}<div class="g-items">${items}${add}</div></div>`;
}
function itemHtml(superKey, item, si, ii, editing) {
  const alts = item.map((id, ai) => altHtml(superKey, id, si, ii, ai, editing)).join('<span class="g-or">or</span>');
  if (!alts) return '';
  return `<div class="g-item" data-super="${superKey}" data-sec="${si}" data-item="${ii}"${editing ? ' draggable="true"' : ''}>${alts}${editing ? `<button class="g-or-add" data-or-add data-super="${superKey}" data-sec="${si}" data-item="${ii}" title="Add an OR alternative">+or</button>` : ''}</div>`;
}
function altHtml(superKey, id, si, ii, ai, editing) {
  let icon, name, sub = '', lv = '', cls, k, forbidden = false, grantedBy = '';
  if (superKey === 'eq') {
    const e = EQ_BY_NAME[EQ_NAME_BY_ID[id]]; if (!e) return '';
    icon = iconImg('equipment', e); name = e.name; sub = e.slot || ''; cls = 'eq'; k = 'equipment';
  } else {
    const e = SP_BY_ID[id]; if (!e) return '';
    icon = iconImg('spells', e); name = e.name; cls = e.kind; lv = e.level; k = 'spell';
    forbidden = e.kind === 'spell' && e.forbidden;
    grantedBy = e.granted_by || '';
    if (forbidden && grantedBy) sub = 'Granted by ' + grantedBy;
    if (e.kind === 'upgrade') { sub = e.spell + ' upgrade'; name = e.name; }
  }
  const isUpg = superKey === 'sp' && SP_BY_ID[id].kind === 'upgrade';
  const navName = editing
    ? `<span class="g-alt-name">${esc(name)}</span>`
    : `<span class="g-alt-name xref" data-k="${k}" data-n="${esc(isUpg ? SP_BY_ID[id].spell : name)}"${isUpg ? ` data-upgrade="${esc(name)}"` : ''}>${esc(name)}</span>`;
  // Forbidden spells are granted by equipment rather than learned with SP;
  // their upgrades still show their normal SP cost.
  const badge = superKey === 'sp'
    ? `<span class="g-lv${forbidden ? ' forbidden' : ''}" title="${forbidden ? esc(grantedBy ? 'Granted by ' + grantedBy : 'Granted by equipment') : 'SP cost'}">${forbidden ? 'Forbidden' : lv + ' SP'}</span>`
    : '';
  const rm = editing ? `<button class="g-alt-x" data-alt-remove data-super="${superKey}" data-sec="${si}" data-item="${ii}" data-alt="${ai}" title="Remove">✕</button>` : '';
  return `<span class="g-alt ${cls}">${icon}<span class="g-alt-text">${navName}${sub ? `<span class="g-alt-sub">${esc(sub)}</span>` : ''}</span>${badge}${rm}</span>`;
}

// --- Add/remove/reorder edits ---------------------------------------------
function afterGuideEdit() { sanitizeUpgrades(GUIDE.sp); updateGuideUrl(); renderGuide(); }
function gSection(superKey, si) { return trackOf(superKey)[si]; }
function addGuideItem(superKey, si, id) {
  const sec = gSection(superKey, si); if (!sec) return;
  const before = flattenIds(GUIDE.sp).length;
  sec.items.push([id]);
  sanitizeUpgrades(GUIDE.sp);
  if (superKey === 'sp' && flattenIds(GUIDE.sp).length === before) gFlash('Add the spell before its upgrade.');
  updateGuideUrl(); renderGuide();
}
function addGuideAlt(superKey, si, ii, id) {
  const sec = gSection(superKey, si); if (!sec || !sec.items[ii]) return;
  if (!sec.items[ii].includes(id)) sec.items[ii].push(id);
  afterGuideEdit();
}
function removeGuideAlt(superKey, si, ii, ai) {
  const sec = gSection(superKey, si); if (!sec || !sec.items[ii]) return;
  sec.items[ii].splice(ai, 1);
  if (!sec.items[ii].length) sec.items.splice(ii, 1);
  afterGuideEdit();
}
function addGuideSection(superKey) {
  const track = trackOf(superKey);
  const used = new Set(track.map(s => s.h));
  const next = GUIDE_HEADINGS.find(([l]) => l !== CORE && !used.has(l)) || GUIDE_HEADINGS.find(([l]) => l !== CORE);
  track.push({ h: next[0], items: [] });
  afterGuideEdit();
}
function removeGuideSection(superKey, si) {
  const track = trackOf(superKey);
  if (track[si] && track[si].h === CORE) return;   // Core is mandatory
  track.splice(si, 1);
  afterGuideEdit();
}
function moveGuideSection(superKey, si, dir) {
  const track = trackOf(superKey);
  const j = si + (dir === 'up' ? -1 : 1);
  if (j < 0 || j >= track.length) return;
  [track[si], track[j]] = [track[j], track[si]];
  afterGuideEdit();
}
function setSectionHeading(superKey, si, h) {
  const sec = gSection(superKey, si); if (!sec || sec.h === CORE) return;
  sec.h = h;
  if (h === CUSTOM) { if (sec.label == null) sec.label = ''; }
  else delete sec.label;   // leaving custom drops its label
  afterGuideEdit();         // re-render so the text input appears/disappears
}
// Live label edits: update the model + URL but DON'T re-render (would steal focus
// from the input mid-type) — same pattern as the guide title input.
function setSectionCustomLabel(superKey, si, val) {
  const sec = gSection(superKey, si); if (!sec || sec.h !== CUSTOM) return;
  sec.label = cleanCustom(val);
  updateGuideUrl();
}
function importBuildEquipment() {
  const core = GUIDE.eq.find(s => s.h === CORE) || GUIDE.eq[0];
  const present = new Set(flattenIds(GUIDE.eq));
  let added = 0;
  for (const name of WISH) {
    const id = EQ_ID_BY_NAME[name];
    if (id != null && !present.has(id)) { core.items.push([id]); present.add(id); added++; }
  }
  if (!added) { gFlash(WISH.size ? 'That equipment is already in the guide.' : 'Your Wishlist is empty.'); return; }
  afterGuideEdit();
}

// Move an item to another position (within the same supersection only). Revert
// if it would orphan an upgrade (upgrade before its parent spell).
function moveGuideItem(superKey, fromSec, fromItem, toSec, toItem) {
  const track = trackOf(superKey);
  if (!track[fromSec] || !track[toSec]) return;
  const snapshot = JSON.stringify(GUIDE.sp);
  const [moved] = track[fromSec].items.splice(fromItem, 1);
  if (!moved) return;
  let idx = toItem;
  if (fromSec === toSec && fromItem < toItem) idx--;   // account for the removal
  if (idx < 0) idx = 0;
  track[toSec].items.splice(idx, 0, moved);
  if (superKey === 'sp') {
    const before = flattenIds(GUIDE.sp).length;
    const clone = JSON.parse(JSON.stringify(GUIDE.sp));
    sanitizeUpgrades(clone);
    if (flattenIds(clone).length !== before) { GUIDE.sp = JSON.parse(snapshot); gFlash('An upgrade must stay after its spell.'); renderGuide(); return; }
  }
  updateGuideUrl(); renderGuide();
}

let gFlashTimer = null;
function gFlash(msg) {
  let f = $('#g-flash');
  if (!f) { f = el('div'); f.id = 'g-flash'; f.className = 'g-flash'; document.body.appendChild(f); }
  f.textContent = msg; f.classList.add('show');
  clearTimeout(gFlashTimer); gFlashTimer = setTimeout(() => f.classList.remove('show'), 2200);
}

// --- Item picker (search-to-add dropdown) ---------------------------------
let gPicker = null;
function closePicker() { if (gPicker) { gPicker.remove(); gPicker = null; document.removeEventListener('mousedown', pickerOutside, true); } }
function pickerOutside(e) { if (gPicker && !gPicker.contains(e.target)) closePicker(); }
function pickerCandidates(superKey) {
  if (superKey === 'eq') return DATA.equipment.filter(e => e.id != null)
    .map(e => ({ id: e.id, name: e.name, sub: e.slot || '', cls: 'eq', tag: 'EQ', search: (e.name + ' ' + (e.slot || '')).toLowerCase() }));
  const present = new Set();
  for (const id of flattenIds(GUIDE.sp)) { const e = SP_BY_ID[id]; if (e && e.kind === 'spell') present.add(e.name); }
  // Upgrades of already-present spells float to the top (they're the only ones
  // addable, and would otherwise be buried under all 186 spells), then spells.
  const upgrades = [], spells = [];
  for (const s of DATA.spells) {
    if (s.sp_id != null) {
      const sub = s.forbidden ? ['Forbidden', s.granted_by].filter(Boolean).join(' • ') : s.level + ' SP';
      spells.push({ id: s.sp_id, name: s.name, sub, cls: 'spell', tag: 'SPELL', search: (s.name + ' ' + (s.granted_by || '')).toLowerCase() });
    }
    if (present.has(s.name)) for (const u of s.upgrades || []) if (u.sp_id != null)
      upgrades.push({ id: u.sp_id, name: u.name, sub: s.name + ' • ' + u.level + ' SP', cls: 'upg', tag: 'UPG', search: (u.name + ' ' + s.name).toLowerCase() });
  }
  return [...upgrades, ...spells];
}
function openPicker(anchor, superKey, onPick) {
  closePicker();
  gPicker = el('div', 'g-picker');
  gPicker.innerHTML = `<input class="g-pick-search" placeholder="Search ${superKey === 'eq' ? 'equipment' : 'spells & upgrades'}…"><div class="g-pick-list"></div>`;
  document.body.appendChild(gPicker);
  const r = anchor.getBoundingClientRect();
  gPicker.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 320)) + 'px';
  gPicker.style.top = (r.bottom + 4) + 'px';
  const input = $('.g-pick-search', gPicker), list = $('.g-pick-list', gPicker);
  const cands = pickerCandidates(superKey);
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    const res = cands.filter(c => !q || c.search.includes(q)).slice(0, 40);
    list.innerHTML = res.map(c => `<div class="g-pick-opt" data-id="${c.id}"><span class="g-pick-tag ${c.cls}">${c.tag}</span><b>${esc(c.name)}</b>${c.sub ? `<span class="g-pick-sub">${esc(c.sub)}</span>` : ''}</div>`).join('') || `<div class="g-pick-empty">No matches</div>`;
  };
  input.addEventListener('input', draw);
  input.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); closePicker(); } });
  list.addEventListener('click', e => { const o = e.target.closest('[data-id]'); if (!o) return; onPick(parseInt(o.dataset.id, 10)); closePicker(); });
  draw(); input.focus();
  setTimeout(() => document.addEventListener('mousedown', pickerOutside, true), 0);
}

// --- Wiring ----------------------------------------------------------------
function showGuideTab() {
  if (guideInUrl()) {
    if (!GUIDE) loadGuideFromUrl();
    if (GUIDE_MODE !== 'edit') GUIDE_MODE = 'view';
  } else {
    if (!GUIDE) GUIDE = emptyGuide();
    GUIDE_MODE = 'edit';
  }
  renderGuide();
}
function wireGuide() {
  const root = $('#guide-root'); if (!root) return;
  root.addEventListener('click', e => {
    const t = e.target;
    const mode = t.closest('[data-guide-mode]'); if (mode) { GUIDE_MODE = mode.dataset.guideMode; renderGuide(); return; }
    if (t.closest('[data-guide-copy]')) { guideCopyLink(t.closest('[data-guide-copy]')); return; }
    if (t.closest('[data-import-eq]')) { importBuildEquipment(); return; }
    const send = t.closest('[data-send-wishlist]'); if (send) { sendGuideEquipToWishlist(send); return; }
    const addSec = t.closest('[data-add-section]'); if (addSec) { addGuideSection(addSec.dataset.addSection); return; }
    const rmSec = t.closest('[data-sec-remove]'); if (rmSec) { removeGuideSection(rmSec.dataset.super, +rmSec.dataset.sec); return; }
    const mv = t.closest('[data-sec-move]'); if (mv) { moveGuideSection(mv.dataset.super, +mv.dataset.sec, mv.dataset.secMove); return; }
    const rmAlt = t.closest('[data-alt-remove]'); if (rmAlt) { removeGuideAlt(rmAlt.dataset.super, +rmAlt.dataset.sec, +rmAlt.dataset.item, +rmAlt.dataset.alt); return; }
    const addItem = t.closest('[data-add-item]'); if (addItem) { openPicker(addItem, addItem.dataset.super, id => addGuideItem(addItem.dataset.super, +addItem.dataset.sec, id)); return; }
    const orAdd = t.closest('[data-or-add]'); if (orAdd) { openPicker(orAdd, orAdd.dataset.super, id => addGuideAlt(orAdd.dataset.super, +orAdd.dataset.sec, +orAdd.dataset.item, id)); return; }
  });
  root.addEventListener('change', e => {
    const sel = e.target.closest('[data-heading]'); if (sel) setSectionHeading(sel.dataset.super, +sel.dataset.sec, e.target.value);
  });
  // Back/forward changes the `?g=` guide. Re-derive and re-render it. The
  // Wishlist is independent localStorage now, so navigation never touches it.
  window.addEventListener('popstate', () => {
    loadGuideFromUrl();
    if (guideInUrl()) GUIDE_MODE = 'view';
    if (currentTab === 'guide') renderGuide();
  });
  root.addEventListener('input', e => {
    if (e.target.id === 'guide-title-input') { GUIDE.title = e.target.value.slice(0, GUIDE_TITLE_MAX); updateGuideUrl(); }
    const cust = e.target.closest('[data-sec-custom]');
    if (cust) {
      // Reject illegal chars live (covers paste too): rewrite the box to the
      // cleaned value and restore the caret by the number of chars dropped, so
      // editing mid-string doesn't jump to the end. Value stays lowercase (the
      // encoding needs that); CSS text-transform shows it uppercase.
      const el = e.target, start = el.selectionStart, cleaned = cleanCustom(el.value);
      if (cleaned !== el.value) {
        const dropped = el.value.length - cleaned.length;
        el.value = cleaned;
        const pos = Math.max(0, (start == null ? cleaned.length : start) - dropped);
        el.setSelectionRange(pos, pos);
      }
      setSectionCustomLabel(cust.dataset.super, +cust.dataset.sec, cleaned);
    }
  });
  // Drag to reorder items. The drop target is the GAP nearest the pointer (not
  // "whatever item I released over"), shown live by an insertion marker — so
  // releasing in the space before an item lands there, not at the section end.
  // Stays within one supersection (never across the SP/EQ line).
  root.addEventListener('dragstart', e => {
    const it = e.target.closest('.g-item'); if (!it) return;
    gDragFrom = { superKey: it.dataset.super, sec: +it.dataset.sec, item: +it.dataset.item };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '1');   // some browsers need data set to start a drag
    it.classList.add('dragging'); DRAGGING = true; hideTip();
  });
  root.addEventListener('dragend', () => { DRAGGING = false; gClearDrop(); gDragFrom = null; });
  root.addEventListener('dragover', e => {
    if (!gDragFrom) return;
    // Resolve the section BEFORE detaching the marker — if the pointer is over
    // the marker itself, clearing it first would orphan e.target (parentNode
    // null) and closest() would miss the section, causing flicker.
    const sec = e.target.closest('.g-section');
    if (!sec || sec.dataset.super !== gDragFrom.superKey) { gClearDrop(); return; }
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    gClearDrop();                                   // detach before measuring (marker-free layout)
    const pos = gDropIndex(sec, e.clientX, e.clientY);
    gShowMarker(sec, pos);
    gDropPos = { secIdx: +sec.dataset.sec, pos };
  });
  root.addEventListener('drop', e => {
    DRAGGING = false;
    const from = gDragFrom, to = gDropPos;
    gClearDrop(); gDragFrom = null;
    if (!from || !to) return;
    e.preventDefault();
    moveGuideItem(from.superKey, from.sec, from.item, to.secIdx, to.pos);
  });
}
// Insertion-marker drag helpers ---------------------------------------------
let gDragFrom = null;     // {superKey, sec, item} of the item being dragged
let gDropMarker = null;   // the live insertion indicator element
let gDropPos = null;      // {secIdx, pos} the marker currently represents
function gMarker() { if (!gDropMarker) gDropMarker = el('div', 'g-drop-marker'); return gDropMarker; }
function gClearDrop() { if (gDropMarker && gDropMarker.parentNode) gDropMarker.parentNode.removeChild(gDropMarker); gDropPos = null; }
// Which gap (0..n) in this section's item row is nearest the pointer. Items wrap,
// so: the first item whose row is below the pointer, or — on the pointer's row —
// the first item whose horizontal midpoint is past the pointer; else the end.
function gDropIndex(sec, x, y) {
  const items = [...sec.querySelectorAll('.g-item')];
  for (let i = 0; i < items.length; i++) {
    const r = items[i].getBoundingClientRect();
    if (y < r.top) return i;
    if (y <= r.bottom && x < r.left + r.width / 2) return i;
  }
  return items.length;
}
function gShowMarker(sec, pos) {
  const itemsEl = sec.querySelector('.g-items');
  const items = [...itemsEl.querySelectorAll('.g-item')];
  itemsEl.insertBefore(gMarker(), items[pos] || itemsEl.querySelector('.g-add-item'));
}
function guideCopyLink(btn) {
  updateGuideUrl();
  const label = btn.innerHTML;
  copyText(location.href).then(ok => {
    btn.innerHTML = ok ? '✓ Copied!' : '⚠ Failed';
    setTimeout(() => { btn.innerHTML = label; }, 1600);
  });
}

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------
const TAB_SCROLL = {};
// 'recent' has a panel but no tab button — it's reached from the header link.
const TAB_NAMES = ['equipment', 'components', 'spells', 'monsters', 'costumes', 'guide', 'recent'];
let currentTab = 'equipment';
function switchTab(name, fromHash) {
  if (name === currentTab) return;
  TAB_SCROLL[currentTab] = window.scrollY;   // remember where we were
  $$('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  currentTab = name;
  // Don't rewrite the hash when we're reacting to a hashchange (back/forward) —
  // re-writing it there would clobber the forward-history stack.
  if (!fromHash) location.hash = name;
  if (name === 'guide') showGuideTab();
  if (name === 'recent') renderRecent();     // rebuilt on entry: cheap, always fresh
  window.scrollTo(0, TAB_SCROLL[name] || 0); // restore this tab's last position
}

// ---------------------------------------------------------------------------
// Subset links (`?r=`) — show only some spells / equipment on their tabs.
// Written by the game mod mods/CompendiumExport for runs that randomly cut the
// spellbook or crafting list (Improviser, Limited Spellbook): the link carries
// that run's lists, and the Spells / Equipment tabs then show only those, with
// every normal filter and sort still working on top. Machine-written, so it is
// packed for length, not readability:
//   r = VER '.' <equipment bits> '.' <spell bits>
// Each bits field is a bitset over stable ids (equipment `id`, spell `sp_id`;
// ids.json, §13) in the base64url alphabet, 6 ids per char, least significant
// bit first: char k bit j <=> id 6k+j. An empty field leaves that tab whole.
// Forbidden spells come along when the equipment that grants them is in the
// subset (or equipment isn't restricted), as they would in that run. Like `g`,
// the state lives only in the URL — never localStorage. The header badge's ×
// drops the param as a NEW history entry, and every same-page history move
// re-reads it (syncRestrictFromUrl), so Back restores the subset and Forward
// clears it again.
// ---------------------------------------------------------------------------
const RESTRICT_PARAM = 'r';
const RESTRICT_VER = '1';
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
let RESTRICT = null;   // null, or { eq: Set(name) | null, sp: Set(name) | null }
let RESTRICT_RAW = ''; // the `r` value RESTRICT was built from
let EQ_POOL = null, SP_POOL = null;   // cached subset arrays (DATA order)

function decodeIdBits(str) {
  const ids = new Set();
  for (let k = 0; k < str.length; k++) {
    const v = B64URL.indexOf(str[k]);
    if (v < 0) continue;
    for (let j = 0; j < 6; j++) if ((v >> j) & 1) ids.add(k * 6 + j);
  }
  return ids;
}
const restrictInUrl = () => new URL(location.href).searchParams.get(RESTRICT_PARAM) || '';
function loadRestrictFromUrl() {
  RESTRICT = null; EQ_POOL = SP_POOL = null;
  const raw = RESTRICT_RAW = restrictInUrl();
  if (!raw) return;
  const parts = raw.split('.');
  if (parts[0] !== RESTRICT_VER) return;            // a future format this build can't read
  const eqIds = parts[1] ? decodeIdBits(parts[1]) : null;
  const spIds = parts[2] ? decodeIdBits(parts[2]) : null;
  if (!eqIds && !spIds) return;
  const eq = eqIds && new Set(DATA.equipment.filter(e => eqIds.has(e.id)).map(e => e.name));
  const sp = spIds && new Set(DATA.spells.filter(s =>
    spIds.has(s.sp_id) || (s.forbidden && (!eq || eq.has(s.granted_by)))).map(s => s.name));
  RESTRICT = { eq, sp };
}
const restrictedEq = () => !!(RESTRICT && RESTRICT.eq);
const restrictedSp = () => !!(RESTRICT && RESTRICT.sp);
function eqPool() {
  if (!restrictedEq()) return DATA.equipment;
  return EQ_POOL || (EQ_POOL = DATA.equipment.filter(e => RESTRICT.eq.has(e.name)));
}
function spPool() {
  if (!restrictedSp()) return DATA.spells;
  return SP_POOL || (SP_POOL = DATA.spells.filter(s => RESTRICT.sp.has(s.name)));
}
function entryInSubset(kind, name) {
  if (kind === 'spell') return !restrictedSp() || RESTRICT.sp.has(name);
  if (kind === 'equipment') return !restrictedEq() || RESTRICT.eq.has(name);
  return true;
}
function restrictLabel() {
  const parts = [];
  if (restrictedSp()) parts.push(`${RESTRICT.sp.size} spells`);
  if (restrictedEq()) parts.push(`${RESTRICT.eq.size} equipment`);
  return 'Showing a subset: ' + parts.join(' · ');
}
function renderRestrictBadge() {
  const b = $('#restrict-badge'); if (!b) return;
  b.classList.toggle('hidden', !RESTRICT);
  if (RESTRICT) $('#restrict-text').textContent = restrictLabel();
}
let restrictNoteTimer = null;
function restrictNote(msg) {
  const t = $('#restrict-text'); if (!t || !RESTRICT) return;
  t.textContent = msg;
  t.parentNode.classList.add('note');
  clearTimeout(restrictNoteTimer);
  restrictNoteTimer = setTimeout(() => { t.parentNode.classList.remove('note'); renderRestrictBadge(); }, 2600);
}
// Apply whatever `r` the URL now carries (no-op if unchanged). Runs on popstate,
// which fires for every same-page Back/Forward, query-only moves included.
function syncRestrictFromUrl() {
  if (restrictInUrl() === RESTRICT_RAW) return;
  loadRestrictFromUrl();
  clearTimeout(restrictNoteTimer);
  const b = $('#restrict-badge'); if (b) b.classList.remove('note');
  renderRestrictBadge();
  renderEquipment(); renderSpells();
}
function clearRestrict() {
  const url = new URL(location.href);
  url.searchParams.delete(RESTRICT_PARAM);
  history.pushState(null, '', url);     // its own entry, so Back brings the subset back
  syncRestrictFromUrl();
}

// ---------------------------------------------------------------------------
// Compact view (Spells / Equipment) — a Cards | Compact switch on the count line.
// Compact lists the filtered, sorted entries as one-line chips (icon, name, tag
// letters) in bands: SP cost for spells; recipe cost, or slot, or one A–Z band
// for equipment, following the Sort select. A preview pane beside the bands
// shows the hovered entry's FULL card (built by spellCard/equipmentCard, so it
// can't drift from the Cards view; every card control is document-delegated, so
// Wishlist, share, upgrades, summon sheets and cross-links all work in it).
// Clicking a chip pins it (a pin icon after its name); Unpin or clicking it
// again lets the pane follow the mouse again. Chips carry the cards' DOM ids
// (s-/e-<slug>), so gotoEntry and share-link hashes land on the chip and pin it.
// The choice of view is a per-tab viewer preference in localStorage; a tab
// with no saved choice opens Compact when the page was opened on a subset link
// (?r=, §20) that restricts it, else Cards.
// ---------------------------------------------------------------------------
const VIEW_KEY = 'rw3_view';
let VIEW_PREF = {};                       // tab -> 'cards' | 'compact' (only once picked)
let VIEW_DEFAULT = { spells: 'cards', equipment: 'cards' };
const CV = { spells: { pin: null, hover: null, list: [] }, equipment: { pin: null, hover: null, list: [] } };
const CV_IDS = { spells: ['#sp-grid', '#sp-compact', '#sp-cv-list', '#sp-cv-pane'],
                 equipment: ['#eq-grid', '#eq-compact', '#eq-cv-list', '#eq-cv-pane'] };

function loadViewPref() {
  try { VIEW_PREF = JSON.parse(localStorage.getItem(VIEW_KEY) || '{}') || {}; } catch (e) { VIEW_PREF = {}; }
}
function saveViewPref() { try { localStorage.setItem(VIEW_KEY, JSON.stringify(VIEW_PREF)); } catch (e) {} }
const viewOf = tab => (VIEW_PREF[tab] === 'compact' || VIEW_PREF[tab] === 'cards') ? VIEW_PREF[tab] : VIEW_DEFAULT[tab];
function setView(tab, view) {
  if (viewOf(tab) === view) return;
  VIEW_PREF[tab] = view;
  saveViewPref();
  TAB_RENDER[tab]();
}
// Sync the switch and which container shows; true when the tab is compact.
function applyView(tab) {
  const compact = viewOf(tab) === 'compact';
  const box = document.querySelector(`.view-toggle[data-tab="${tab}"]`);
  if (box) {
    box.querySelector('.segmented').dataset.mode = compact ? 'compact' : 'cards';
    box.querySelectorAll('.seg-opt').forEach(b => {
      const on = b.dataset.view === (compact ? 'compact' : 'cards');
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  }
  const [grid, cv, list, pane] = CV_IDS[tab].map(s => $(s));
  grid.classList.toggle('hidden', compact);
  cv.classList.toggle('hidden', !compact);
  if (!compact) { list.innerHTML = ''; pane.innerHTML = ''; CV[tab].list = []; }
  else syncHeaderHeight();
  return compact;
}

function compactGroups(tab, list) {
  const groups = [], byKey = new Map();
  const add = (key, label, item) => {
    let g = byKey.get(key);
    if (!g) { g = { key, label, items: [] }; byKey.set(key, g); groups.push(g); }
    g.items.push(item);
  };
  if (tab === 'spells') {
    for (const s of list) add(s.forbidden ? 1e9 : s.level, s.forbidden ? 'Forbidden' : `${s.level} SP`, s);
    groups.sort((a, b) => a.key - b.key);
    for (const g of groups) g.items.sort((a, b) => a.name.localeCompare(b.name));
  } else {
    // The list is already in Sort order; bands follow it in order of first appearance.
    for (const e of list) {
      if (EQ.sort === 'slot') add(e.slot, e.slot, e);
      else if (EQ.sort === 'name') add('az', 'A–Z', e);
      else add(e.recipe_cost, `${e.recipe_cost} cost`, e);
    }
  }
  const noun = tab === 'spells' ? ['spell', 'spells'] : ['item', 'items'];
  for (const g of groups) g.count = `${g.items.length} ${noun[g.items.length === 1 ? 0 : 1]}`;
  return groups;
}
function chipHtml(tab, x) {
  const cat = tab === 'spells' ? 'spells' : 'equipment';
  const id = (tab === 'spells' ? 's-' : 'e-') + slug(x.name);
  const pinned = CV[tab].pin === x.name;
  const icon = x.has_icon === false
    ? '<span class="cv-ic ph">✦</span>'
    : `<img class="cv-ic" loading="lazy" src="icons/${cat}/${esc(x.icon)}${IV}" alt="">`;
  const tags = (x.tags || []).map(t => `<span style="color:${TAGCOLOR[t] || 'var(--muted)'}" title="${esc(t)}">${esc(tagAbbr(t))}</span>`).join('');
  return `<button type="button" class="cv-chip${pinned ? ' pinned' : ''}" id="${id}" data-cv-name="${esc(x.name)}" aria-pressed="${pinned}">`
    + `${icon}<span class="cv-name">${esc(x.name)}</span><span class="cv-pin" role="img" aria-label="Pinned"></span>`
    + `<span class="cv-fill"></span><span class="cv-tags">${tags}</span></button>`;
}
function renderCompact(tab, list, emptyMsg) {
  const [, , listEl] = CV_IDS[tab].map(s => $(s));
  const st = CV[tab];
  st.list = list;
  if (st.hover && !list.some(x => x.name === st.hover)) st.hover = null;
  listEl.innerHTML = list.length
    ? compactGroups(tab, list).map(g =>
        `<section class="cv-band" aria-label="${esc(g.label)}"><div class="cv-gutter"><div class="cv-glabel">${esc(g.label)}</div>`
        + `<div class="cv-gcount">${g.count}</div></div><div class="cv-chips">${g.items.map(x => chipHtml(tab, x)).join('')}</div></section>`
      ).join('')
    : `<div class="empty">${emptyMsg}</div>`;
  renderPane(tab);
}
// The pane shows the pinned entry, else the hovered one, else the first listed.
function renderPane(tab) {
  const st = CV[tab];
  const pane = $(CV_IDS[tab][3]);
  const spells = tab === 'spells';
  const name = st.pin || st.hover || (st.list[0] && st.list[0].name);
  const entry = name && (spells ? SPELL_BY_NAME : EQ_BY_NAME)[name];
  pane.classList.toggle('open', !!st.pin);
  if (!entry) { pane.innerHTML = ''; delete pane.dataset.shown; return; }
  const card = spells ? spellCard(entry) : equipmentCard(entry);
  card.removeAttribute('id');               // the chip owns the entry's DOM id
  const sum = spells ? SP.sumTags : EQ.sumTags;
  if (sum.size) markSummonMatches(card, sum);
  pane.innerHTML = st.pin
    ? `<div class="cv-pane-head"><span class="cv-pin" aria-hidden="true"></span>Pinned<button type="button" class="cv-unpin" data-cv-unpin>Unpin</button></div>`
    : `<div class="cv-pane-head">Hover ${spells ? 'a spell' : 'an item'} · click to pin</div>`;
  pane.appendChild(card);
  pane.dataset.shown = entry.name;
}
function pinCompact(tab, name) {
  const st = CV[tab];
  st.pin = name;
  const listEl = $(CV_IDS[tab][2]);
  listEl.querySelectorAll('.cv-chip.pinned').forEach(c => { c.classList.remove('pinned'); c.setAttribute('aria-pressed', 'false'); });
  if (name) {
    const chip = [...listEl.querySelectorAll('.cv-chip')].find(c => c.dataset.cvName === name);
    if (chip) { chip.classList.add('pinned'); chip.setAttribute('aria-pressed', 'true'); }
  }
  renderPane(tab);
}
function hoverCompact(tab, name) {
  const st = CV[tab];
  if (st.hover === name) return;
  st.hover = name;
  if (!st.pin && $(CV_IDS[tab][3]).dataset.shown !== name) renderPane(tab);
}
function wireCompact() {
  document.querySelectorAll('.view-toggle').forEach(box => box.addEventListener('click', e => {
    const b = e.target.closest('[data-view]');
    if (b) setView(box.dataset.tab, b.dataset.view);
  }));
  for (const tab of ['spells', 'equipment']) {
    const [, , listEl, pane] = CV_IDS[tab].map(s => $(s));
    // Hover intent: sweeping the mouse across chips on the way to the pane
    // shouldn't swap the card under it, so a chip previews after a short rest.
    let timer = null;
    listEl.addEventListener('mouseover', e => {
      const chip = e.target.closest('.cv-chip');
      clearTimeout(timer);
      if (chip) timer = setTimeout(() => hoverCompact(tab, chip.dataset.cvName), 80);
    });
    listEl.addEventListener('mouseleave', () => clearTimeout(timer));
    listEl.addEventListener('focusin', e => {
      const chip = e.target.closest('.cv-chip');
      if (chip) hoverCompact(tab, chip.dataset.cvName);
    });
    listEl.addEventListener('click', e => {
      const chip = e.target.closest('.cv-chip');
      if (!chip) return;
      const name = chip.dataset.cvName;
      CV[tab].hover = name;
      pinCompact(tab, CV[tab].pin === name ? null : name);
    });
    pane.addEventListener('click', e => { if (e.target.closest('[data-cv-unpin]')) pinCompact(tab, null); });
  }
  syncHeaderHeight();
  const header = document.querySelector('header');
  if (window.ResizeObserver) new ResizeObserver(syncHeaderHeight).observe(header);
  window.addEventListener('resize', syncHeaderHeight);
}
// Keep the sticky pane clear of the sticky header, whatever its height (the
// subset badge or a narrow window can wrap it onto more lines). Also run from
// applyView, since ResizeObserver doesn't fire for a page that isn't painting.
function syncHeaderHeight() {
  const h = document.querySelector('header').offsetHeight;
  if (h) document.documentElement.style.setProperty('--hdr-h', h + 'px');
}

// ---------------------------------------------------------------------------
// Version selector (live vs beta) — see gameinfo.py / versions.json.
// The active version picks which data file we fetch. It also rides in the URL as
// a human-readable `v=<branch>` param (absent = the default/live branch), so a
// shared Guide link like `?g=…&v=beta` shows at a glance that it targets beta and
// opens against the matching dataset, so its stable ids resolve. Ids are a single
// append-only namespace across branches (see ARCHITECTURE.md §3/§13), so a name
// means the same id in whichever version has it.
// ---------------------------------------------------------------------------
const VERSION_PARAM = 'v';
let VERSIONS = [];          // versions.json: [{id,label,file,build_id,generated}]
let ACTIVE_VERSION = null;

function defaultVersionId() {
  if (VERSIONS.some(v => v.id === 'live')) return 'live';
  return VERSIONS[0] ? VERSIONS[0].id : 'live';
}
function activeDataFile() { return (ACTIVE_VERSION && ACTIVE_VERSION.file) || 'data.json'; }

async function initVersions() {
  try { VERSIONS = await fetch('versions.json').then(r => r.ok ? r.json() : []); }
  catch (_) { VERSIONS = []; }               // no manifest yet -> single-file legacy behavior
  if (!Array.isArray(VERSIONS)) VERSIONS = [];
  const want = new URL(location.href).searchParams.get(VERSION_PARAM);
  ACTIVE_VERSION = VERSIONS.find(v => v.id === want)
                || VERSIONS.find(v => v.id === defaultVersionId())
                || null;
  syncVersionUrl();
  renderVersionSelector();
}

// Keep the URL clean: `v` is present only for a non-default branch. replaceState
// so it doesn't add a history entry. Runs before the Guide reads the URL, and
// updateGuideUrl preserves other params, so `v` and `g` never fight.
function syncVersionUrl() {
  const url = new URL(location.href);
  if (!ACTIVE_VERSION || ACTIVE_VERSION.id === defaultVersionId()) url.searchParams.delete(VERSION_PARAM);
  else url.searchParams.set(VERSION_PARAM, ACTIVE_VERSION.id);
  history.replaceState(null, '', url);
}

function renderVersionSelector() {
  const wrap = $('#version-picker'), sel = $('#version-select');
  if (!wrap || !sel) return;
  if (VERSIONS.length < 2) { wrap.classList.add('hidden'); return; }   // nothing to switch between
  wrap.classList.remove('hidden');
  sel.innerHTML = VERSIONS.map(v =>
    `<option value="${esc(v.id)}"${ACTIVE_VERSION && v.id === ACTIVE_VERSION.id ? ' selected' : ''}>${esc(v.label || v.id)}</option>`
  ).join('');
  sel.onchange = () => {
    const url = new URL(location.href);
    if (sel.value === defaultVersionId()) url.searchParams.delete(VERSION_PARAM);
    else url.searchParams.set(VERSION_PARAM, sel.value);
    // Full reload rebuilds every module-global lookup table cleanly against the
    // other dataset — simpler and safer than re-running init's wiring in place.
    location.href = url.toString();
  };
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------
async function init() {
  await initVersions();
  DATA = await fetch(activeDataFile()).then(r => r.json());
  // First-seen dates for Recent changes. Optional: an older deploy without the
  // file still works, the screen just reports no history.
  try { HISTORY = await fetch('history.json').then(r => r.ok ? r.json() : null); }
  catch (_) { HISTORY = null; }
  COLORS = DATA.colors;
  UNITS = DATA.units || {};
  for (const [name, info] of Object.entries(DATA.tags.all)) TAGCOLOR[name] = rgb(info.color);
  COMPONENT_TAGS = DATA.tags.component_tags.filter(t => t !== 'Any').sort();
  STAT_META = DATA.stat_meta || {};
  if (DATA.generated) $('#last-updated').textContent = DATA.generated;
  injectSpriteKeyframes();
  for (const e of DATA.equipment) {
    EQ_BY_NAME[e.name] = e;
    if (e.id != null) { EQ_ID_BY_NAME[e.name] = e.id; EQ_NAME_BY_ID[e.id] = e.name; }
  }
  for (const c of DATA.components) CP_BY_NAME[c.name] = c;
  for (const s of DATA.spells) SPELL_BY_NAME[s.name] = s;
  // Reverse of the card DOM ids, so a share link's #e-<slug> resolves to the
  // (kind, display name) pair gotoEntry wants. Same slug() both sides, so
  // share.py can mint the URLs without shipping a lookup table to the client.
  for (const e of DATA.equipment) SHARE_ENTRY['e-' + slug(e.name)] = ['equipment', e.name];
  for (const s of DATA.spells) SHARE_ENTRY['s-' + slug(s.name)] = ['spell', s.name];
  for (const c of DATA.components) SHARE_ENTRY['c-' + slug(c.name)] = ['component', c.name];
  for (const n of Object.keys(UNITS)) SHARE_ENTRY[unitCardId(n)] = ['unit', n];
  buildSpLookup();
  loadRestrictFromUrl();
  renderRestrictBadge();
  { const x = $('#restrict-clear'); if (x) x.addEventListener('click', clearRestrict); }
  window.addEventListener('popstate', syncRestrictFromUrl);
  // A tab the opening subset link restricts starts Compact unless the viewer has picked a view.
  VIEW_DEFAULT = { spells: restrictedSp() ? 'compact' : 'cards', equipment: restrictedEq() ? 'compact' : 'cards' };
  loadViewPref();
  wireCompact();
  loadBuild();
  loadGuideFromUrl();
  loadInv();
  loadAssign();
  wireTooltips();
  wireShare();
  wireBuild();
  wireGuide();
  wireInventory();

  // tabs
  $$('#tabs button').forEach(b => b.addEventListener('click', () => switchTab(b.dataset.tab)));
  // Tab switches push a hash entry (switchTab sets location.hash). Back/forward
  // changes the hash, so sync the active tab to it (switchTab no-ops if already
  // there, so this won't loop with switchTab's own location.hash write).
  window.addEventListener('hashchange', () => {
    const t = location.hash.slice(1) || 'equipment';   // empty hash = the default tab
    if (TAB_NAMES.includes(t)) { if (t !== currentTab) switchTab(t, true); return; }
    // Not a tab: a share link's card hash pasted into an already-open page.
    // gotoEntry's own switchTab rewrites the hash to the tab name, which fires
    // this listener once more and lands in the no-op branch above.
    gotoHashEntry(t);
  });

  // --- Equipment controls ---
  EQ.slots = buildChips($('#eq-slots'), DATA.slots, { onChange: renderEquipment, activeColor: () => '#fff' });
  EQ.tags = buildChips($('#eq-tags'), COMPONENT_TAGS, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    onChange: renderEquipment
  });
  EQ.sumTags = buildSummonTagChips($('#eq-sumtags'), DATA.equipment, 'Equipment', renderEquipment);
  const tagmode = $('#eq-tagmode');
  if (tagmode) tagmode.addEventListener('click', ev => {
    const btn = ev.target.closest('.seg-opt');
    if (!btn || btn.dataset.mode === EQ.tagMode) return;
    setEqTagMode(btn.dataset.mode);
    renderEquipment();
  });
  makeStatSearch({ inputEl: $('#eq-search'), filtersEl: $('#eq-filters'), state: EQ, getDataset: eqPool, render: renderEquipment });
  $('#eq-sort').addEventListener('change', e => { EQ.sort = e.target.value; renderEquipment(); });
  $('#eq-craftable').addEventListener('click', e => {
    EQ.craftableOnly = !EQ.craftableOnly;
    e.target.classList.toggle('active', EQ.craftableOnly);
    renderEquipment();
  });

  // --- Components controls ---
  CP.tiers = buildChips($('#cp-tiers'), ['1', '2', '3'], { label: t => 'Tier ' + t, onChange: renderComponents, activeColor: () => '#fff' });
  CP.effects = buildChips($('#cp-effects'), ['pickup', 'craft'], {
    label: e => e === 'pickup' ? 'On Pickup' : 'On Craft',
    activeColor: e => e === 'craft' ? '#caa24a' : '#5aa9ff',
    onChange: renderComponents
  });
  CP.tags = buildChips($('#cp-tags'), COMPONENT_TAGS, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    onChange: renderComponents
  });
  $('#cp-search').addEventListener('input', e => { CP.search = e.target.value; renderComponents(); });

  // --- Spells controls ---
  const levels = [...new Set(DATA.spells.filter(s => !s.forbidden).map(s => s.level))].sort((a, b) => a - b).map(String);
  if (DATA.spells.some(s => s.forbidden)) levels.push('Forbidden');
  SP.levels = buildChips($('#sp-levels'), levels, { label: l => l === 'Forbidden' ? 'Forbidden' : l + ' SP', onChange: renderSpells, activeColor: () => '#fff' });
  const spellTags = [...new Set(DATA.spells.flatMap(s => s.tags))].sort();
  SP.tags = buildChips($('#sp-tags'), spellTags, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    onChange: renderSpells
  });
  SP.xtags = buildChips($('#sp-xtags'), spellTags, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    onChange: renderSpells
  });
  SP.sumTags = buildSummonTagChips($('#sp-sumtags'), DATA.spells, 'Spells', renderSpells);
  $('#sp-upgtags').addEventListener('click', () => { setSpUpgTags(!SP.upgTags); renderSpells(); });
  makeStatSearch({ inputEl: $('#sp-search'), filtersEl: $('#sp-filters'), state: SP, getDataset: spPool, render: renderSpells });

  // --- Monsters controls ---
  MON.types = buildChips($('#mon-types'), ['monster', 'summon', 'companion', 'boss'], {
    label: t => ({ monster: 'Regular', summon: 'Summonable', companion: 'Companion', boss: 'Boss' }[t]),
    title: t => ({ monster: 'Appears in rifts under its own power — hides summonables, companions and bosses',
                   summon: 'Only exists when something summons it',
                   companion: 'Permanent ally bought at the Tavern',
                   boss: 'The depth-20 roster and Mordred' }[t]),
    onChange: renderMonsters, activeColor: () => '#fff'
  });
  // Two halves of one axis: the 1-9 spawn table, and the coarse class the rare
  // rosters use instead. Selecting a difficulty also brings in the alphas that
  // escort it, so no unit is unreachable through these rows.
  MON.diffs = buildChips($('#mon-diffs'), ['1', '2', '3', '4', '5', '6', '7', '8', '9'], {
    onToggle: dropMonDepth, onChange: renderMonsters, activeColor: () => '#fff'
  });
  MON.rares = buildChips($('#mon-rares'), RARE_CLASSES, {
    title: c => `${c} rares: packs, wizards, specials, idols, super spawners and kaiju`,
    onToggle: dropMonDepth, onChange: renderMonsters, activeColor: () => '#fff'
  });
  const depthSel = $('#mon-depth');
  if (depthSel) {
    const last = Object.keys(DATA.spawn_bands || {}).length;
    depthSel.innerHTML = '<option value="0">Any</option>' + Array.from({ length: last },
      (_, i) => `<option value="${i + 1}">Depth ${i + 1}</option>`).join('');
    depthSel.addEventListener('change', () => { setMonDepth(+depthSel.value); renderMonsters(); });
    // A dataset built before spawn_bands existed can't answer either question,
    // so those two controls stay out of the way rather than filtering to nothing.
    if (!last) {
      depthSel.closest('.control-group').classList.add('hidden');
      const rg = $('#mon-rares'); if (rg) rg.closest('.control-group').classList.add('hidden');
    }
  }
  MON.pools = new Set();
  MON.moves = buildChips($('#mon-moves'), ['Flying', 'Immobile', 'Burrowing'], {
    onChange: renderMonsters, activeColor: () => '#fff'
  });
  const monTags = [...new Set(Object.values(DATA.units).flatMap(u => u.tags))].sort();
  MON.tags = buildChips($('#mon-tags'), monTags, {
    dot: t => TAGCOLOR[t] || 'var(--muted)',
    activeColor: t => TAGCOLOR[t] || 'var(--accent)',
    onChange: renderMonsters
  });
  makeMonSearch($('#mon-search'), $('#mon-filters'));
  $('#mon-sort').addEventListener('change', e => { MON.sort = e.target.value; renderMonsters(); });

  // --- Costume controls ---
  // The wardrobe is newer than the released build, so a dataset without it just
  // drops the tab rather than showing an empty one.
  const hasCostumes = (DATA.costumes || []).length > 0;
  if (!hasCostumes) {
    // Drop the tab entirely (and its route) rather than offering an empty panel.
    const cosBtn = $('#tabbtn-costumes'); if (cosBtn) cosBtn.remove();
    const panel = $('#tab-costumes'); if (panel) panel.remove();
    const i = TAB_NAMES.indexOf('costumes'); if (i >= 0) TAB_NAMES.splice(i, 1);
  } else {
    loadRevealed();
    COS_FREE = new Set(DATA.costumes.filter(costumeFree).map(c => c.name));
    $('#cos-search').addEventListener('input', e => { COS.search = e.target.value; renderCostumes(); });
    $('#cos-showall').addEventListener('click', () => setCostumeShowAll(!COS.showAll));
    // Document-level so costume cards also work inside Recent changes.
    document.addEventListener('click', e => {
      const card = e.target.closest('.cos-card');
      if (card) toggleCostume(card.dataset.name);
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const card = e.target.closest('.cos-card');
      if (!card) return;
      e.preventDefault();                       // Space must not scroll the page
      toggleCostume(card.dataset.name);
    });
  }

  // render all
  renderBuild();
  renderInventory();
  renderEquipment(); renderComponents(); renderSpells(); renderMonsters();
  if (hasCostumes) renderCostumes();

  renderGuide();

  // initial tab from hash (a `?g=` link, or a #guide hash, opens the Guide tab)
  const hash = location.hash.slice(1);
  if (guideInUrl() || hash === 'guide') switchTab('guide');
  else if (TAB_NAMES.includes(hash)) switchTab(hash);
  else gotoHashEntry(hash);      // a share link handing us off: #e-<slug> etc.
}

init();
