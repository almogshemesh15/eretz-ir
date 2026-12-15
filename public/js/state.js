import { store } from './util.js';

export const app = {
  conn: null,
  user: null,
  shop: null,
  freeAvatars: [],
  config: { version: '', maintenance: false, announcement: '' },
  loadedVersion: '',
  updating: false,
  session: null,
  state: null,
  me: null,
  chat: [],
  unread: 0,
  chatOpen: false,
  answers: {},
  hints: {},
  doubleCat: null,
  shieldCat: null,
  endLocal: null,
  viewKey: null,
  view: null,
  lastSec: null,
  wake: null,
  sendTimer: null,
  inputs: {},
  tab: 'play',
  boardKind: 'xp',
  board: null,
  owner: { stats: null, rooms: [], users: [], query: '', words: null, wordsList: null, wordsCheck: null, wordKey: 'famous', wordsAsked: false, wordsListAsked: '', draftAdd: '', draftCheck: '', draftFilter: '' },
  screen: 'loading',
  go: null,
  prefill: '',
  authMode: 'login',
  skin: ''
};

export const auth = {
  get() {
    return store.get('eretz-auth', null);
  },
  set(token) {
    store.set('eretz-auth', { token });
  },
  clear() {
    store.del('eretz-auth');
  }
};
