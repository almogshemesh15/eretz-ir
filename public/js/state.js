import { store } from './util.js';

export const app = {
  conn: null,
  user: null,
  shop: null,
  freeAvatars: [],
  friends: null,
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
  owner: { stats: null, rooms: [], users: [], usersTotal: 0, usersAll: 0, query: '', filter: 'all', sort: 'seen', sel: '', detail: null, d: {}, log: null, refocus: '', words: null, wordsList: null, wordsCheck: null, wordKey: 'famous', wordsAsked: false, wordsListAsked: '', draftAdd: '', draftCheck: '', draftFilter: '' },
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
