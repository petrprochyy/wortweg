import { DefaultScheduler, Rating } from './vendor/ts-fsrs.js';

export const AGAIN = Rating.Again, HARD = Rating.Hard, GOOD = Rating.Good;

// allowModelOverride: false keeps the 1 and 10 minute steps, so new and missed words return in the same session.
const scheduler = await DefaultScheduler({
  desiredRetention: 0.9, learningSteps: ['1m', '10m'], relearningSteps: ['10m'],
  enableFuzz: true, allowModelOverride: false,
});

const DAY = 864e5;
const WRITING_SECONDS = 120; // writing task and article drill together
export const DEFAULTS = { newPerDay: 10, weeklyGoal: 5, minutes: 15 };

export const dayKey = (d) => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
const endOfDay = (now) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

// ---------- Scheduling ----------

export const newProgress = (id, now) => ({ id, card: scheduler.newCard({ now }), goodDays: 0, lastGoodDay: '', drillSeen: 0, drillWrong: 0 });

export function review(progress, grade, now) {
  const { card } = scheduler.review({ card: progress.card, grade, now });
  const p = { ...progress, card };
  if (grade !== AGAIN && p.lastGoodDay !== dayKey(now)) { p.goodDays++; p.lastGoodDay = dayKey(now); }
  return p;
}

// Remembered on two different days. From then on the word is typed instead of tapped.
export const isLearned = (progress) => progress?.goodDays >= 2;
const returnsToday = (progress, now) => progress.card.dueAt - now < 30 * 60e3;
// After five showings a word waits until next time, so a hard word can never loop forever.
export const showAgain = (progress, now, shown) => shown < 5 && returnsToday(progress, now);

const recallChance = ({ card }, now) => card.lastReviewAt && card.stability
  ? scheduler.model.forgettingCurve(card, Math.max(0, now - card.lastReviewAt) / DAY) : 0;

// Real seconds per review and per new word, once there is a week of practice to measure.
export function pace(log) {
  const timed = log.filter((e) => e.ms);
  if (new Set(timed.map((e) => dayKey(e.t))).size < 7) return { review: 8, new: 45 };
  const avg = (kind) => {
    const xs = timed.filter((e) => e.kind === kind).slice(-300);
    const ms = xs.reduce((s, e) => s + Math.min(e.ms, 60e3), 0);
    return ms / 1000 / new Set(xs.map((e) => e.id + dayKey(e.t))).size;
  };
  return { review: Math.max(3, avg('review') || 8), new: Math.max(10, avg('new') || 45) };
}

// Time wins: due words fill the session first, new words only get the time that is left.
export function planSession(words, progress, log, settings, now) {
  const sec = pace(log);
  const budget = settings.minutes * 60 - WRITING_SECONDS;
  const today = log.filter((e) => dayKey(e.t) === dayKey(now));
  const introduced = new Set(today.filter((e) => e.kind === 'new').map((e) => e.id)).size;
  const reviewed = new Set(today.filter((e) => e.kind === 'review').map((e) => e.id)).size;
  const left = Math.max(0, budget - introduced * sec.new - reviewed * sec.review);

  const allDue = words.filter((w) => progress.has(w.id) && progress.get(w.id).card.dueAt < endOfDay(now))
    .sort((a, b) => recallChance(progress.get(a.id), now) - recallChance(progress.get(b.id), now));
  const due = allDue.slice(0, Math.floor(left / sec.review));
  const room = Math.floor((left - due.length * sec.review) / sec.new);
  const fresh = words.filter((w) => !progress.has(w.id)).sort((a, b) => b.own - a.own)
    .slice(0, Math.max(0, Math.min(settings.newPerDay - introduced, room)));
  const seconds = due.length * sec.review + fresh.length * sec.new + WRITING_SECONDS;
  return { due, fresh, waiting: allDue.length - due.length, minutes: Math.round(seconds / 60) };
}

export const drillWords = (words, progress, n = 10) => words
  .filter((w) => w.type === 'noun' && !w.pluralOnly && progress.has(w.id))
  .map((w) => { const p = progress.get(w.id); return [(p.drillWrong + 1) / (p.drillSeen + 2), p.drillSeen, Math.random(), w]; })
  .sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]).slice(0, n).map((x) => x[3]);

// ---------- Checking typed answers ----------

const tidy = (s) => s.normalize('NFC').trim().replace(/\s+/g, ' ');
const spell = (s) => s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
const plain = (s) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');

export function checkTyped(word, typed, article = '') {
  const t = tidy(typed), target = tidy(word.de);
  const articleOk = word.type !== 'noun' || article === word.article;
  const wordOk = spell(t) === spell(target);
  const note = wordOk && word.type === 'noun' && t[0] !== t[0].toUpperCase() ? 'German nouns always start with a capital letter.' : '';
  const hints = [];
  if (!articleOk) hints.push(`The article is not ${article}. ${articleRule(word)}`.trim());
  if (!wordOk) hints.push(plain(t) === plain(target) ? 'Almost. Check the dots: ä, ö or ü.' : `The word starts with “${target[0]}” and has ${target.length} letters.`);
  return { ok: articleOk && wordOk, note, hint: hints.join(' ') };
}

const RULES = [
  [/(ung|heit|keit|schaft|tion|tät)$/, 'die', 'almost always die'],
  [/(chen|lein)$/, 'das', 'almost always das'],
  [/in$/, 'die', 'die when they name a woman'],
  [/e$/, 'die', 'usually die'],
];
// Only returns a rule when it gives the right article for this word.
export function articleRule(word) {
  const r = RULES.find(([re]) => re.test(word.de));
  return r && r[1] === word.article ? `Nouns ending in -${word.de.match(r[0])[0]} are ${r[2]}.` : '';
}

// ---------- Points and goals ----------

export const POINTS = { [AGAIN]: 5, [HARD]: 8, [GOOD]: 10, drill: 2, sentence: 20 };
export const totalPoints = (log) => log.reduce((s, e) => s + (e.points || 0), 0);
export const level = (points) => {
  const n = Math.floor(Math.sqrt(points / 100)) + 1;
  return { n, from: (n - 1) ** 2 * 100, to: n ** 2 * 100 };
};
export const practiceDays = (log) => new Set(log.filter((e) => e.kind === 'done').map((e) => dayKey(e.t)));
export function week(now) {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7);
  return [...Array(7)].map((_, i) => dayKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

// ---------- Your own words and backups ----------

export function wordProblem(w, words) {
  if (!w.de || !w.en) return 'Fill in both the German word and the English meaning.';
  if (w.type === 'noun' && !['der', 'die', 'das'].includes(w.article)) return 'Choose der, die or das for this noun.';
  if (w.type === 'noun' && /^(der|die|das) /i.test(w.de)) return 'Leave the article out of the German field. Choose it with the buttons.';
  if (words.some((x) => x.id !== w.id && x.type === w.type && x.de.toLowerCase() === w.de.toLowerCase())) return `“${w.de}” is already in your words.`;
  return '';
}

export const makeBackup = (data, now) => JSON.stringify({ app: 'wortweg', version: 1, savedAt: now, ...data });

export function readBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error('This file is not a Wortweg backup.'); }
  const str = (...xs) => xs.every((x) => typeof x === 'string');
  const num = (...xs) => xs.every(Number.isFinite);
  const date = (x) => { const d = new Date(x); if (!x || isNaN(d)) throw new Error('This backup is damaged: it has an unreadable date.'); return d; };
  if (b?.app !== 'wortweg' || b.version !== 1 || ![b.words, b.progress, b.log].every(Array.isArray)) throw new Error('This file is not a Wortweg backup.');
  const good = b.words.every((w) => w && str(w.id, w.type, w.article, w.de, w.plural, w.en, w.ex, w.exEn, w.note) && w.own === true)
    && b.progress.every((p) => p && p.card && str(p.id, p.lastGoodDay, p.card.scheduleStatus) && num(p.goodDays, p.drillSeen, p.drillWrong, p.card.stability, p.card.stabilityFast, p.card.difficulty))
    && b.log.every((e) => e && str(e.kind) && (e.points === undefined || num(e.points)) && (e.text === undefined || str(e.text)));
  if (!good) throw new Error('This backup is damaged and was not restored.');
  const s = b.settings ?? {};
  const within = (v, lo, hi, d) => Number.isInteger(v) && v >= lo && v <= hi ? v : d;
  return {
    words: b.words,
    progress: b.progress.map((p) => ({ ...p, card: { ...p.card, dueAt: date(p.card.dueAt), lastReviewAt: p.card.lastReviewAt && date(p.card.lastReviewAt) } })),
    log: b.log.map(({ n, ...e }) => ({ ...e, t: date(e.t).getTime() })),
    settings: { newPerDay: within(s.newPerDay, 0, 30, 10), weeklyGoal: within(s.weeklyGoal, 1, 7, 5), minutes: within(s.minutes, 5, 60, 15) },
  };
}
