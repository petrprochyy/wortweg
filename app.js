import { starterWords, topics } from './words.js';
import * as E from './engine.js';

const $main = document.getElementById('main');
const SVG = 'http://www.w3.org/2000/svg';
const DAY = 864e5;

// Builds elements from text only, so nothing a word or backup contains can run as code.
function h(tag, props = {}, ...kids) {
  const svg = ['svg', 'path', 'circle'].includes(tag);
  const el = svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === false || v === null) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  return el;
}
const button = (label, onclick, cls = '', props = {}) => h('button', { type: 'button', class: cls, onclick, ...props }, label);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const problem = (text) => { const p = document.getElementById('problem'); p.textContent = text; p.hidden = !text; };

let store, S;
try {
  store = await import('./store.js');
  S = await store.load();
} catch (e) {
  console.error(e);
  $main.replaceChildren(h('h1', {}, 'Wortweg can’t open its storage'), h('p', {}, 'Your browser is blocking saved data, often because of private browsing. Open Wortweg in a normal window and try again.'));
  throw e;
}
navigator.storage?.persist?.();

const keep = (promise) => promise.catch((e) => {
  console.error(e);
  problem('The last change was not saved. Save a backup in Settings, then reload.');
  return false;
});
const words = () => [...S.words, ...starterWords];
const nounClass = (w) => (w.type === 'noun' ? w.article : 'plainword');
const full = (w) => (w.type === 'noun' ? `${w.article} ${w.de}` : w.de);
const pluralText = (w) => w.type !== 'noun' ? '' : w.pluralOnly ? 'only used in the plural' : w.plural ? `die ${w.plural}` : w.own ? 'no plural saved' : 'no common plural';
const pluralLine = (w) => w.plural ? h('p', { class: 'plural' }, 'plural: ', h('span', { lang: 'de' }, pluralText(w))) : w.type === 'noun' && h('p', { class: 'plural' }, pluralText(w));
const stone = (w) => h('div', { class: `stone ${nounClass(w)}` }, h('p', { class: 'word', lang: 'de' }, full(w)), pluralLine(w));
const example = (w) => w.ex && h('div', { class: 'example' }, h('p', { lang: 'de' }, w.ex), h('p', { class: 'quiet' }, w.exEn));

function log(entry, progress) {
  const e = { t: Date.now(), ...entry };
  S.log.push(e);
  if (progress) S.progress.set(progress.id, progress);
  keep(store.save(progress, e));
}

function show(...nodes) {
  $main.replaceChildren(...nodes.flat().filter(Boolean));
  const title = $main.querySelector('h1');
  if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
  scrollTo(0, 0);
}

function ask(title, text, yes, danger) {
  return new Promise((ok) => {
    const d = h('dialog', { 'aria-label': title }, h('div', {}, h('h2', {}, title), h('p', {}, text),
      button('Cancel', () => d.close('no')), button(yes, () => d.close('yes'), danger ? 'danger' : 'main')));
    d.addEventListener('close', () => { d.remove(); ok(d.returnValue === 'yes'); });
    document.body.append(d); d.showModal();
  });
}

// ---------- Today ----------

// Simple shapes in the spirit of painted hiking-trail marks, one per topic
const MARKS = {
  people: 'M12 5a7 7 0 1 0 .01 0z', food: 'M5 9h14v6H5z', home: 'M12 4l8 8v7H4v-7z', time: 'M5 5h14L5 19h14z',
  school: 'M12 4l8 8-8 8-8-8z', city: 'M9 5h6v4h4v6h-4v4H9v-4H5V9h4z', body: 'M4 7l8 5 8-5v10l-8-5-8 5z', free: 'M12 4l8 15H4z',
};

function trail() {
  const gap = 108, xs = [110, 62, 50, 82, 160, 230, 260, 210];
  const pts = topics.map((_, i) => [xs[i], 50 + i * gap]);
  const d = pts.map(([x, y], i) => i ? `C${pts[i - 1][0]} ${y - gap / 2} ${x} ${y - gap / 2} ${x} ${y}` : `M${x} ${y}`).join('');
  const height = gap * (topics.length - 1) + 100;
  return h('div', { class: 'trail', style: `height:${height}px` },
    h('svg', { viewBox: `0 0 320 ${height}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, h('path', { d })),
    h('ol', {}, topics.map((t, i) => {
      const all = starterWords.filter((w) => w.topic === t.id);
      const n = all.filter((w) => E.isLearned(S.progress.get(w.id))).length;
      const met = all.some((w) => S.progress.has(w.id));
      const [x, y] = pts[i], left = x > 150;
      return h('li', { class: `${n === all.length ? 'full' : met ? 'started' : ''} ${left ? 'leftside' : ''}`, style: `left:${x / 3.2}%;top:${y}px` },
        h('a', { href: `#words/${t.id}`, 'aria-label': `${t.name}: ${n} of ${all.length} words learned` }, h('svg', { viewBox: '-3 -3 30 30', 'aria-hidden': 'true' }, h('path', { d: MARKS[t.id] }))),
        h('p', { style: left ? 'right:3rem' : 'left:3rem', 'aria-hidden': 'true' }, t.name, h('small', {}, `${n} of ${all.length} learned`)));
    })));
}

function today() {
  const now = new Date();
  const plan = E.planSession(words(), S.progress, S.log, S.settings, now);
  const nothing = !plan.due.length && !plan.fresh.length;
  const days = E.practiceDays(S.log), wk = E.week(now), count = wk.filter((d) => days.has(d)).length;
  const goal = S.settings.weeklyGoal, lv = E.level(E.totalPoints(S.log));
  const first = S.log[0]?.t;
  const backupDue = first && Date.now() - Math.max(first, S.lastBackup ?? 0) > 14 * DAY;
  const drills = E.drillWords(words(), S.progress);
  show(
    h('h1', {}, nothing ? 'Done for today' : S.log.length ? 'Today’s words' : 'Your first words'),
    h('section', { class: 'stack' },
      h('p', {}, nothing
        ? plan.waiting ? 'You’ve used today’s practice time.' : (S.settings.newPerDay === 0 ? 'No reviews are due. New words are switched off in Settings.' : 'Nothing is due. Your words come back when it is time to review them.')
        : `${plan.due.length ? `${plural(plan.due.length, 'word')} to review and ` : ''}${plan.fresh.length ? `${plural(plan.fresh.length, 'new word')}` : 'no new words'}. About ${plural(plan.minutes, 'minute')}.`),
      plan.waiting > 0 && h('p', { class: 'quiet' }, `${plural(plan.waiting, 'more review')} can wait until tomorrow. The ones you are most likely to forget come first.`),
      !nothing ? button('Start', () => { location.hash = '#session'; }, 'main')
        : drills.length > 0 && button('Practise der, die, das', () => { location.hash = '#session'; }, 'main')),
    h('section', { class: 'stack' },
      h('h2', {}, count >= goal ? `Weekly goal reached: ${plural(count, 'day')}` : `${count} of ${goal} days this week`),
      h('ol', { class: 'goal' }, wk.map((d, i) => h('li', { class: days.has(d) ? 'yes' : '', 'aria-current': d === E.dayKey(now) ? 'date' : undefined, 'aria-label': days.has(d) ? `${d}, practised` : d },
        h('i', { 'aria-hidden': 'true' }, days.has(d) ? '✓' : ''), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i])))),
    backupDue && h('section', { class: 'stack' }, h('p', {}, 'Your last backup is more than two weeks old. Your progress is only on this device.'), button('Save a backup', saveBackup)),
    h('section', { class: 'stack' },
      h('div', { class: 'row' }, h('h2', {}, `Level ${lv.n}`), h('span', { class: 'quiet' }, `${E.totalPoints(S.log)} of ${lv.to} points`)),
      h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${(E.totalPoints(S.log) - lv.from) / (lv.to - lv.from) * 100}%` }))),
    trail());
}

// ---------- Session ----------

let keys = null; // what the number keys do on the current step
addEventListener('keydown', (e) => {
  if (!keys || e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'radio' || document.querySelector('dialog[open]')) return;
  const go = keys[e.key];
  if (go) { e.preventDefault(); go(); }
});

function session() {
  const plan = E.planSession(words(), S.progress, S.log, S.settings, new Date());
  const queue = [...plan.due.map((w) => ({ w, kind: 'review' })), ...plan.fresh.map((w) => ({ w, kind: 'new', intro: true }))];
  const begin = E.totalPoints(S.log), misses = new Set(), shown = new Map(), met = new Map();
  let finished = 0, drills = null, drilled = 0, started = 0;

  const frame = (step, foot, left) => {
    keys = null;
    const share = finished / Math.max(1, finished + left);
    show(h('div', { class: 'top' },
      button('✕', () => { location.hash = '#today'; }, '', { 'aria-label': 'Stop here. Your answers are saved.' }),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Session progress', 'aria-valuenow': Math.round(share * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: `width:${share * 100}%` }))),
    h('div', { class: 'step' }, step), h('div', { class: 'foot' }, foot));
  };
  const left = () => queue.length + (drills ? drills.length : 8) + 1;
  const footer = (...kids) => $main.querySelector('.foot').replaceChildren(...kids.flat().filter(Boolean));
  const verdict = (ok, title, body, next, label = 'Continue') => {
    const go = button(label, next, 'main');
    footer(h('div', { class: `verdict ${ok ? 'ok' : 'no'}`, role: 'status' }, h('h2', {}, `${ok ? '✓' : '✕'} ${title}`), body), go);
    go.focus();
    go.scrollIntoView({ block: 'nearest' });
  };

  function grade(task, g) {
    const now = new Date(), { w } = task;
    const p = E.review(S.progress.get(w.id) ?? E.newProgress(w.id, now), g, now);
    log({ id: w.id, kind: task.kind, grade: g, ms: Date.now() - started + (task.introMs ?? 0), points: E.POINTS[g] }, p);
    met.set(w.id, w); finished++;
    if (g === E.AGAIN) misses.add(w.id);
    shown.set(w.id, (shown.get(w.id) ?? 0) + 1);
    if (E.showAgain(p, now, shown.get(w.id))) queue.splice(Math.min(5, queue.length), 0, { w, kind: task.kind });
  }

  function next() {
    started = Date.now();
    const task = queue.shift();
    if (!task) return drill();
    if (task.intro) return intro(task);
    const p = S.progress.get(task.w.id);
    return E.isLearned(p) ? typed(task) : tapped(task);
  }

  function intro(task) {
    const { w } = task;
    const go = button('I’ve read it', () => {
      queue.splice(Math.min(3, queue.length), 0, { w, kind: 'new', introMs: Date.now() - started });
      next();
    }, 'main');
    frame([h('h1', {}, 'New word'), stone(w), h('p', { class: 'meaning' }, w.en), example(w), w.note && h('p', { class: 'quiet' }, w.note)], go, left() + 1);
    go.focus();
  }

  function tapped(task) {
    const { w } = task;
    const reveal = (hinted) => {
      const body = $main.querySelector('.step');
      body.replaceChildren(h('h1', {}, w.en), stone(w), example(w) || '');
      const rate = (g) => { grade(task, g); next(); };
      if (hinted) {
        const go = button('Continue', () => rate(E.AGAIN), 'main');
        footer(h('p', { class: 'quiet' }, 'You used the hint, so this word comes back soon.'), go);
        return go.focus();
      }
      footer(h('p', {}, 'Did you know it?'), h('div', { class: 'rate' },
        button('Missed it', () => rate(E.AGAIN)), button('Hard', () => rate(E.HARD)), button('Knew it', () => rate(E.GOOD))));
      keys = { 1: () => rate(E.AGAIN), 2: () => rate(E.HARD), 3: () => rate(E.GOOD) };
      $main.querySelector('.rate').lastChild.focus();
    };
    const open = button('Show answer', () => reveal(false), 'main');
    frame([h('h1', {}, w.type === 'noun' && !w.pluralOnly ? 'Which article, and what does it mean?' : 'What does it mean?'),
      h('div', { class: 'stone blank' }, h('p', { class: 'word', lang: 'de' }, w.de))],
    [w.ex && button('Give me a hint', () => {
      $main.querySelector('.step').append(h('p', { class: 'example', lang: 'de', role: 'status' }, w.type === 'noun' ? hideArticle(w) : w.ex));
      footer(button('Show answer', () => reveal(true), 'main'));
      $main.querySelector('.foot button').focus();
    }), open], left() + 1);
    open.focus();
  }

  function typed(task) {
    const { w } = task;
    const noun = w.type === 'noun';
    let tries = 0;
    const field = h('input', { id: 'answer', lang: 'de', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    const form = h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (form.inert) return;
      const article = form.querySelector('input[name=article]:checked')?.value ?? '';
      const tip = form.querySelector('.error');
      if (noun && !article) { tip.textContent = 'Choose der, die or das first.'; return; }
      if (!field.value.trim()) { tip.textContent = 'Type the German word. If you can’t remember it, ask for a hint.'; field.focus(); return; }
      const r = E.checkTyped(w, field.value, article);
      if (!r.ok && !tries) return again(r.hint);
      finish(r);
    } },
    noun && h('fieldset', {}, h('legend', {}, 'Article'), h('div', { class: 'articles' }, ['der', 'die', 'das'].map((a) =>
      h('label', { class: a }, h('input', { type: 'radio', name: 'article', value: a }), h('span', { lang: 'de' }, a))))),
    h('label', { for: 'answer' }, 'German word'), field,
    h('div', { class: 'chars', role: 'group', 'aria-label': 'German letters' }, [...'äöüß'].map((c) => button(c, () => { field.setRangeText(c, field.selectionStart, field.selectionEnd, 'end'); field.focus(); }))),
    h('p', { class: 'error', role: 'status' }));
    const again = (hint) => {
      tries = 1;
      form.querySelector('.error').textContent = `${hint} Try once more.`;
      hintButton.replaceWith(button('Show answer', () => finish({ ok: false }), ''));
      field.focus(); field.select();
    };
    const finish = (r) => {
      form.inert = true;
      form.querySelector('.error').textContent = '';
      const g = r.ok && !tries ? E.GOOD : E.AGAIN;
      grade(task, g);
      verdict(r.ok, r.ok ? (tries ? 'Right on the second try' : 'Correct') : 'Not yet', [
        h('p', { lang: 'de' }, h('strong', {}, full(w)), w.plural ? `, ${pluralText(w)}` : ''), example(w),
        r.note && h('p', { class: 'tip' }, r.note), g === E.AGAIN && h('p', { class: 'tip' }, `${E.articleRule(w)} This word comes back soon.`.trim())], next);
    };
    const hintButton = button('Give me a hint', () => again(E.checkTyped(w, '', w.article).hint));
    const check = button('Check', () => form.requestSubmit(), 'main');
    frame([h('h1', {}, w.en), h('p', { class: 'quiet' }, `Type the German ${w.type === 'other' ? 'word' : w.type}.`), form], [hintButton, check], left() + 1);
    (noun ? form.querySelector('input') : field).focus();
  }

  function drill() {
    drills ??= E.drillWords(words(), S.progress);
    started = Date.now();
    const w = drills.shift();
    if (!w) return writing();
    const pick = (a) => {
      keys = null;
      const ok = a === w.article, p = S.progress.get(w.id);
      drilled++; finished++;
      log({ id: w.id, kind: 'drill', ok, points: ok ? E.POINTS.drill : 0 }, { ...p, drillSeen: p.drillSeen + 1, drillWrong: p.drillWrong + !ok });
      $main.querySelector('.stone').replaceWith(stone(w));
      verdict(ok, ok ? 'Correct' : `It’s ${w.article} ${w.de}`, [E.articleRule(w) && h('p', {}, E.articleRule(w))], drill);
    };
    frame([h('h1', {}, 'der, die or das?'), h('div', { class: 'stone blank' }, h('p', { class: 'word', lang: 'de' }, w.de), h('p', { class: 'quiet' }, w.en))],
      h('div', { class: 'articles' }, ['der', 'die', 'das'].map((a) => button(a, () => pick(a), a, { lang: 'de' }))), drills.length + 2);
    keys = { 1: () => pick('der'), 2: () => pick('die'), 3: () => pick('das') };
  }

  function writing() {
    const pool = [...met.values()], missed = pool.filter((w) => misses.has(w.id));
    const from = missed.length ? missed : pool;
    const w = from[Math.floor(Math.random() * from.length)];
    if (!w) return summary();
    const area = h('textarea', { id: 'sentence', rows: 3, lang: 'de', maxlength: 500, spellcheck: 'false' });
    const save = () => {
      const text = area.value.trim();
      if (!text) { area.focus(); return; }
      area.readOnly = true; finished++;
      log({ id: w.id, kind: 'sentence', text, points: E.POINTS.sentence });
      const go = button('Finish', summary, 'main');
      footer(h('div', { class: 'stack', role: 'status' }, h('h2', {}, 'Saved'), w.ex && h('p', {}, 'Compare it with this example. Wortweg does not check your sentence.'), example(w)), go);
      go.focus();
    };
    frame([h('h1', {}, `Write one sentence with “${w.de}”`), h('p', { class: 'quiet' }, `${full(w)}: ${w.en}`), h('label', { for: 'sentence' }, 'Your sentence'), area],
      [button('Skip', summary), button('Save sentence', save, 'main')], 1);
    area.focus();
  }

  function summary() {
    log({ kind: 'done' });
    const gained = E.totalPoints(S.log) - begin, missed = [...met.values()].filter((w) => misses.has(w.id));
    const days = E.practiceDays(S.log), count = E.week(new Date()).filter((d) => days.has(d)).length;
    const before = E.level(begin).n, after = E.level(begin + gained).n;
    finished = 1;
    const go = button('Back to today', () => { location.hash = '#today'; }, 'main');
    frame([h('h1', {}, 'Session finished'),
      h('p', {}, `${met.size ? plural(met.size, 'word') : plural(drilled, 'article')} practised, ${plural(gained, 'point')} earned.${after > before ? ` You reached level ${after}.` : ''}`),
      h('p', {}, count >= S.settings.weeklyGoal ? 'You’ve reached your weekly goal.' : `That’s ${count} of ${S.settings.weeklyGoal} days this week.`),
      missed.length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'These come back soon'), wordList(missed))], go, 0);
    go.focus();
  }

  document.body.classList.add('session');
  next();
}

// A hint sentence must not give the article away.
const hideArticle = (w) => w.ex.replace(/\b(der|die|das|den|dem|ein|eine|einen|einem|einer|kein|keine|keinen|mein|meine|meinen|deine?|unsere)\b(?=\s+(?:\p{Ll}+\s+)?\p{Lu})/giu, '…');

// ---------- Words ----------

const status = (w) => { const p = S.progress.get(w.id); return !p ? 'New' : E.isLearned(p) ? 'Learned' : 'Learning'; };
const wordList = (list) => h('ul', { class: 'list' }, list.map((w) => h('li', {}, h('button', { type: 'button', onclick: () => detail(w) },
  h('b', { class: nounClass(w), lang: 'de' }, w.article), h('span', { class: 'de', lang: 'de' }, w.de, ' ', w.unsure && h('span', { class: 'tag', lang: 'en' }, 'Check this')),
  h('span', { class: 'status' }, status(w)), h('span', { class: 'en' }, w.en)))));

function detail(w) {
  const p = S.progress.get(w.id);
  const d = h('dialog', { 'aria-label': w.de }, h('div', {},
    stone(w), h('p', {}, h('strong', {}, w.en)), example(w),
    w.unsure && h('p', {}, h('span', { class: 'tag' }, 'Check this'), ' The plural is uncertain.'), w.note && h('p', { class: 'quiet' }, w.note),
    h('p', { class: 'quiet' }, [w.own ? 'You added this word, so it has not been checked.' : topics.find((t) => t.id === w.topic).name + '.',
      p ? ` Next review: ${p.card.dueAt <= new Date() ? 'now' : p.card.dueAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : ' Not started yet.']),
    w.own && button('Edit word', () => { d.close(); edit(w); }),
    w.own && button('Delete word', async () => {
      if (!await ask(`Delete “${w.de}”?`, 'This also deletes its review history. You can’t undo it.', 'Delete word', true)) return;
      if (await keep(store.deleteWord(w.id)) === false) return;
      S.words = S.words.filter((x) => x.id !== w.id); S.progress.delete(w.id); d.close(); route();
    }, 'danger'),
    button('Close', () => d.close(), 'main')));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
}

function edit(w) {
  const old = w ?? { type: 'noun', article: '', de: '', plural: '', en: '', ex: '', exEn: '', note: '' };
  const field = (name, label, props = {}) => h('label', {}, label, h('input', { name, value: old[name], maxlength: 200, autocomplete: 'off', ...props }));
  const nounPart = h('div', { class: 'stack' },
    h('fieldset', {}, h('legend', {}, 'Article'), h('div', { class: 'articles' }, ['der', 'die', 'das'].map((a) =>
      h('label', { class: a }, h('input', { type: 'radio', name: 'article', value: a, checked: old.article === a }), h('span', { lang: 'de' }, a))))),
    field('plural', 'Plural without die (leave empty if there is none)', { lang: 'de' }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'pluralOnly', checked: old.pluralOnly }), 'Only used in the plural, like Eltern'));
  const type = h('select', { name: 'type', onchange: () => { nounPart.hidden = type.value !== 'noun'; } },
    [['noun', 'Noun'], ['verb', 'Verb'], ['adjective', 'Adjective'], ['other', 'Other']].map(([v, l]) => h('option', { value: v, selected: old.type === v }, l)));
  nounPart.hidden = old.type !== 'noun';
  const error = h('p', { class: 'error', role: 'alert' });
  const d = h('dialog', { 'aria-label': w ? 'Edit word' : 'Add a word' }, h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const f = new FormData(e.target), get = (k) => (f.get(k) ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
    const noun = get('type') === 'noun';
    const nw = { ...old, id: old.id ?? `own:${crypto.randomUUID()}`, topic: 'own', own: true, unsure: false, type: get('type'), de: get('de'), en: get('en'), ex: get('ex'), exEn: get('exEn'),
      article: noun ? get('article') : '', pluralOnly: noun && f.has('pluralOnly'), plural: noun && !f.has('pluralOnly') ? get('plural').replace(/^die /i, '') : '' };
    error.textContent = E.wordProblem(nw, words());
    if (error.textContent) return;
    if (await keep(store.saveWord(nw)) === false) { error.textContent = 'The word was not saved. Try again.'; return; }
    S.words = [...S.words.filter((x) => x.id !== nw.id), nw]; d.close(); route();
  } },
  h('h2', {}, w ? 'Edit word' : 'Add a word'), h('label', {}, 'Type', type), field('de', 'German', { lang: 'de' }), field('en', 'English'), nounPart,
  field('ex', 'Example sentence in German (optional)', { lang: 'de' }), field('exEn', 'Its translation (optional)'), error,
  h('button', { class: 'main' }, w ? 'Save changes' : 'Add word'), button('Cancel', () => d.close())));
  d.addEventListener('close', () => d.remove());
  document.body.append(d); d.showModal();
}

function wordsView(topic = '') {
  const results = h('div', { class: 'stack' });
  const search = h('input', { type: 'search', 'aria-label': 'Search German or English', placeholder: 'Search German or English', autocomplete: 'off', oninput: () => update() });
  const pick = (label, options) => h('select', { 'aria-label': label, onchange: () => update() }, options.map(([v, l]) => h('option', { value: v, selected: v === topic }, l)));
  const byTopic = pick('Topic', [['', 'All topics'], ['own', 'My own words'], ...topics.map((t) => [t.id, t.name])]);
  const byStatus = pick('Status', [['all', 'Any status'], ...['New', 'Learning', 'Learned'].map((s) => [s, s]), ['unsure', 'Check this']]);
  const update = () => {
    const q = search.value.trim().toLowerCase();
    const list = words().filter((w) => (!q || w.de.toLowerCase().includes(q) || w.en.toLowerCase().includes(q)) && (!byTopic.value || w.topic === byTopic.value)
      && (byStatus.value === 'all' || (byStatus.value === 'unsure' ? w.unsure : status(w) === byStatus.value)));
    results.replaceChildren(h('p', { class: 'quiet', role: 'status' }, plural(list.length, 'word')),
      list.length ? wordList(list) : h('p', {}, byTopic.value === 'own' && !q ? 'You haven’t added any words yet. Words you add are taught before the starter words.' : 'No words match. Change the search or the filters.'));
  };
  show(h('div', { class: 'row' }, h('h1', {}, 'Words'), button('Add a word', () => edit())), search, h('div', { class: 'row', style: 'flex-wrap:nowrap' }, byTopic, byStatus), results);
  update();
}

// ---------- Progress ----------

function progressView() {
  const now = new Date(), answers = S.log.filter((e) => e.grade), days = E.practiceDays(S.log);
  if (!answers.length) return show(h('h1', {}, 'Progress'), h('p', {}, 'Finish your first session and your results appear here.'), button('Go to today', () => { location.hash = '#today'; }, 'main'));
  const learned = words().filter((w) => E.isLearned(S.progress.get(w.id))).length;
  const right = answers.filter((e) => e.grade !== E.AGAIN).length;
  const missCount = new Map();
  for (const e of answers) if (e.grade === E.AGAIN) missCount.set(e.id, (missCount.get(e.id) ?? 0) + 1);
  const weakest = words().filter((w) => missCount.has(w.id)).sort((a, b) => missCount.get(b.id) - missCount.get(a.id)).slice(0, 5);
  const sentences = S.log.filter((e) => e.kind === 'sentence').slice(-20).reverse();
  const monday = new Date(`${E.week(now)[0]}T12:00`);
  const cal = [...Array(35)].map((_, i) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 28 + i, 12));
  return show(h('h1', {}, 'Progress'),
    h('dl', { class: 'facts' }, [['Words learned', `${learned} of ${words().length}`], ['Answered correctly', `${Math.round(right / answers.length * 100)}%`], ['Days practised', days.size]]
      .map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b)))),
    h('section', { class: 'stack' }, h('h2', {}, 'Articles you get right'), ['der', 'die', 'das'].map((a) => {
      const ps = words().filter((w) => w.article === a).map((w) => S.progress.get(w.id)).filter(Boolean);
      const seen = ps.reduce((s, p) => s + p.drillSeen, 0), ok = seen - ps.reduce((s, p) => s + p.drillWrong, 0);
      return h('div', { class: `meter ${a}` }, h('b', { lang: 'de' }, a), h('div', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${seen ? ok / seen * 100 : 0}%` })), h('span', {}, seen ? `${ok} of ${seen}` : 'none yet'));
    })),
    h('section', { class: 'stack' }, h('h2', {}, 'Last five weeks'), h('ol', { class: 'cal' }, cal.map((d) => h('li', { class: days.has(E.dayKey(d)) ? 'yes' : '', 'aria-label': `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}${days.has(E.dayKey(d)) ? ', practised' : ''}` }, d.getDate())))),
    weakest.length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'Words you miss most'), wordList(weakest)),
    sentences.length > 0 && h('section', { class: 'stack' }, h('h2', {}, 'Your sentences'), h('p', { class: 'quiet' }, 'The 20 newest. These have not been corrected.'), h('ul', { class: 'stack' }, sentences.map((e) => h('li', { lang: 'de' }, e.text)))));
}

// ---------- Settings ----------

function download(file) {
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
}

async function saveBackup() {
  const text = E.makeBackup({ words: S.words, progress: [...S.progress.values()], log: S.log, settings: S.settings }, new Date());
  const file = new File([text], `wortweg-backup-${E.dayKey(new Date())}.json`, { type: 'application/json' });
  // Phones save files through the share sheet; installed iPhone apps handle plain downloads badly.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) {
      if (e.name === 'AbortError') return; // the person closed the share sheet
      download(file);
    }
  } else download(file);
  S.lastBackup = Date.now();
  await keep(store.saveSetting('lastBackup', S.lastBackup));
  route();
}

async function restore(input) {
  const file = input.files[0];
  input.value = '';
  if (!file) return;
  let data;
  try { data = E.readBackup(await file.text()); } catch (e) { problem(e.message); return; }
  if (!await ask('Replace your progress?', `The backup has ${plural(data.progress.length, 'started word')} and ${plural(data.words.length, 'word')} of your own. It replaces everything now on this device.`, 'Replace with backup', true)) return;
  if (await keep(store.replaceAll(data)) === false) return;
  S = await store.load(); problem(''); location.hash = '#today';
}

function settingsView() {
  const choice = (key, label, options, unit) => h('label', {}, label, h('select', { onchange: (e) => {
    S.settings = { ...S.settings, [key]: +e.target.value };
    keep(store.saveSetting('settings', S.settings));
  } }, [...new Set([...options, S.settings[key]])].sort((a, b) => a - b).map((n) => h('option', { value: n, selected: S.settings[key] === n }, unit(n)))));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: (e) => restore(e.target) });
  show(h('h1', {}, 'Settings'),
    h('section', { class: 'stack' }, h('h2', {}, 'Sessions'),
      choice('newPerDay', 'Most new words a day', [0, 3, 5, 10, 15], (n) => n ? plural(n, 'word') : 'No new words'),
      choice('minutes', 'Session length', [10, 15, 20, 30], (n) => plural(n, 'minute')),
      choice('weeklyGoal', 'Weekly goal', [2, 3, 4, 5, 6, 7], (n) => plural(n, 'day')),
      h('p', { class: 'quiet' }, 'Busy review days give you fewer new words, so the session keeps to its length.')),
    h('section', { class: 'stack' }, h('h2', {}, 'Reminder'),
      h('p', {}, 'Add a repeating event called “German” to your phone’s calendar, at the same time as something you already do every day. Turn on its alert.')),
    h('section', { class: 'stack' }, h('h2', {}, 'Backup'),
      h('p', {}, 'Your words and results are stored only on this device. A backup also moves them to another one.'),
      h('p', { class: 'quiet' }, S.lastBackup ? `Last backup: ${new Date(S.lastBackup).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'No backup saved yet.'),
      button('Save a backup', saveBackup), button('Restore a backup', () => file.click()), file),
    h('section', { class: 'stack' }, h('h2', {}, 'Start over'), h('p', {}, 'Deletes your progress, your results and the words you added.'),
      button('Delete everything', async () => {
        if (!await ask('Delete everything?', 'This deletes your progress, results and own words from this device. Only a backup can bring them back.', 'Delete everything', true)) return;
        if (await keep(store.replaceAll({ words: [], progress: [], log: [], settings: E.DEFAULTS })) === false) return;
        S = await store.load(); location.hash = '#today';
      }, 'danger')));
}

// ---------- Navigation ----------

function route() {
  const [view, arg] = location.hash.slice(1).split('/');
  keys = null;
  document.body.classList.remove('session');
  const current = { words: 'words', progress: 'progress', settings: 'settings' }[view] ?? 'today';
  for (const a of document.querySelectorAll('nav a')) { if (a.hash === `#${current}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  ({ words: () => wordsView(arg), progress: progressView, settings: settingsView, session }[view] ?? today)();
}
addEventListener('hashchange', route);
if (location.hash === '#session') history.replaceState(null, '', '#today');
route();
// A phone keeps the app open overnight, so refresh Today when it comes back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && ['', '#today'].includes(location.hash)) route(); });

navigator.serviceWorker?.register('sw.js').catch((e) => console.error('Offline use is not available:', e));
