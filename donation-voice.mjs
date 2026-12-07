import {createHash, randomUUID} from 'node:crypto';

const MIN_SPOONS = 10;
const WINDOW_MS = 60_000;
const MAX_EVENTS = 100;
const clean = value => typeof value === 'string' ? value.trim().slice(0, 300) : '';
const eventTime = value => typeof value === 'number' ? value : Date.parse(value);

export class DonationVoice {
  constructor(now = Date.now) {
    this.now = now;
    this.rooms = new Map();
    this.epoch = randomUUID();
    this.sequence = 0;
  }

  donation(room, {id, data}, bannedWords = []) {
    const user = data.user?.id;
    const amount = data.amount;
    if (!user || user === room || !Number.isSafeInteger(amount) || amount < MIN_SPOONS) return;

    const now = this.now();
    const state = this.rooms.get(room) ?? {events: [], pending: [], seen: new Map()};
    this.rooms.set(room, state);
    const key = 'donation:' + (id || createHash('sha256').update(JSON.stringify(data)).digest('hex'));
    if (!this.mark(state, key, now)) return;

    const nickname = clean(data.user.nickname).slice(0, 50) || '청취자';
    const message = clean(data.message);
    const allowed = message && !bannedWords.some(word => data.message.includes(word));
    this.enqueue(state, user, {kind: 'donation', text: allowed ? `${nickname}님, ${message}` : ''}, now);
    if (allowed) return;

    state.pending = state.pending.filter(entry => now - entry.at < WINDOW_MS).slice(1 - MAX_EVENTS);
    state.pending.push({user, at: now, time: eventTime(data.time)});
  }

  chat(room, {id, user, message, sentTime}) {
    const state = this.rooms.get(room);
    if (!state?.pending.length) return;
    const text = clean(message);
    if (!text || text.startsWith('!')) return;

    const now = this.now();
    const time = eventTime(sentTime);
    const index = state.pending.findIndex(entry =>
      entry.user === user?.id && now - entry.at < WINDOW_MS &&
      !(Number.isFinite(time) && Number.isFinite(entry.time) && time < entry.time));
    if (index < 0 || !this.mark(state, 'chat:' + id, now)) return;

    state.pending.splice(index, 1);
    const nickname = clean(user.nickname).slice(0, 50) || '청취자';
    this.enqueue(state, user.id, {kind: 'chat', text: `${nickname}님, ${text}`}, now);
  }

  mark(state, key, now) {
    if (state.seen.has(key) && now - state.seen.get(key) < WINDOW_MS) return false;
    state.seen.delete(key);
    state.seen.set(key, now);
    if (state.seen.size > MAX_EVENTS * 2) state.seen.delete(state.seen.keys().next().value);
    return true;
  }

  enqueue(state, user, payload, at) {
    state.events.push({sequence: ++this.sequence, user, payload, at});
    if (state.events.length > MAX_EVENTS) state.events.shift();
  }

  read(room, after) {
    const [epoch, raw] = (after || '').split(':');
    const sequence = Number(raw);
    const cursor = `${this.epoch}:${this.sequence}`;
    if (epoch !== this.epoch || !Number.isSafeInteger(sequence) || sequence < 0 || sequence > this.sequence) {
      return {cursor, events: []};
    }
    const now = this.now();
    const events = this.rooms.get(room)?.events ?? [];
    return {cursor, events: events.filter(event => event.sequence > sequence && now - event.at < WINDOW_MS).map(event => event.payload)};
  }

  clear(room) {
    const state = this.rooms.get(room);
    if (state) {
      state.events = [];
      state.pending = [];
    }
  }

  forget(room, user) {
    const state = this.rooms.get(room);
    if (!state) return;
    state.events = state.events.filter(event => event.user !== user);
    state.pending = state.pending.filter(entry => entry.user !== user);
  }

  prune() {
    const now = this.now();
    for (const [room, state] of this.rooms) {
      state.events = state.events.filter(event => now - event.at < WINDOW_MS);
      state.pending = state.pending.filter(entry => now - entry.at < WINDOW_MS);
      for (const [key, at] of state.seen) if (now - at >= WINDOW_MS) state.seen.delete(key);
      if (!state.events.length && !state.pending.length && !state.seen.size) this.rooms.delete(room);
    }
  }
}
