import { fold } from '../public/js/words.js';

const RULES = {
  countries: { classes: ['Q6256', 'Q3624078'] },
  cities: { classes: ['Q486972', 'Q515'] },
  animals: { classes: ['Q729'], taxon: true },
  plants: { classes: ['Q756', 'Q764', 'Q3314483', 'Q11004', 'Q506', 'Q10884', 'Q11009'], taxon: true },
  boys: { classes: ['Q12308941', 'Q3409032'] },
  girls: { classes: ['Q11879590', 'Q3409032'] },
  jobs: { classes: ['Q28640', 'Q12737077'] },
  food: { classes: ['Q2095', 'Q746549', 'Q40050', 'Q3314483', 'Q11004', 'Q11009'] },
  clothes: { classes: ['Q11460'] },
  vehicles: { classes: ['Q42889'] },
  colors: { classes: ['Q1075'] },
  objects: { classes: ['Q8205328', 'Q7946', 'Q8063', 'Q11344', 'Q8502', 'Q4022', 'Q23397', 'Q165', 'Q34379', 'Q14745', 'Q39546'] },
  famous: { classes: ['Q5', 'Q95074', 'Q215380'], minLinks: 3 },
  movies: { classes: ['Q11424', 'Q5398426', 'Q15416'] },
  singers: { classes: ['Q215380'], occupations: ['Q177220', 'Q639669'] },
  sports: { classes: ['Q12973014', 'Q847017'], occupations: ['Q2066131'] },
  brands: { classes: ['Q431289', 'Q783794', 'Q4830453'] }
};

const GERESH = /[׳'’`´]/g;

function searchText(text) {
  return String(text || '')
    .replace(/[֑-ׇ]/g, '')
    .replace(/[‎‏‪-‮]/g, '')
    .replace(GERESH, '׳')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildQuery(ids, rule) {
  const vals = ids.map(i => 'wd:' + i).join(' ');
  const groups = [];
  if (rule.classes) groups.push('{ VALUES ?cls { ' + rule.classes.map(i => 'wd:' + i).join(' ') + ' } ?item wdt:P31/wdt:P279* ?cls }');
  if (rule.taxon) groups.push('{ VALUES ?tax { ' + rule.classes.map(i => 'wd:' + i).join(' ') + ' } ?item wdt:P171* ?tax }');
  if (rule.occupations) groups.push('{ VALUES ?occ { ' + rule.occupations.map(i => 'wd:' + i).join(' ') + ' } ?item wdt:P106/wdt:P279* ?occ }');
  const links = rule.minLinks ? ' ?item wikibase:sitelinks ?sl . FILTER(?sl >= ' + rule.minLinks + ')' : '';
  return 'SELECT ?item WHERE { VALUES ?item { ' + vals + ' } ' + groups.join(' UNION ') + links + ' } LIMIT 1';
}

export function createVerifier(opts) {
  const o = Object.assign(
    {
      wikidataApi: 'https://www.wikidata.org/w/api.php',
      sparql: 'https://query.wikidata.org/sparql',
      userAgent: 'eretz-ir-game/2.0 (https://github.com/almogshemesh15/eretz-ir)',
      timeout: 3500,
      concurrency: 4,
      perMinute: 90,
      negativeTtl: 12 * 3600 * 1000,
      cacheMax: 4000,
      fetchImpl: null
    },
    opts || {}
  );
  const doFetch = o.fetchImpl || ((...a) => fetch(...a));
  const cache = new Map();
  const inflight = new Map();
  const queue = [];
  let running = 0;
  let windowStart = Date.now();
  let windowCount = 0;
  const stats = { checks: 0, found: 0, notFound: 0, errors: 0, cached: 0, limited: 0 };

  async function getJson(url) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeout);
    try {
      const res = await doFetch(url, { signal: ctl.signal, headers: { 'User-Agent': o.userAgent, Accept: 'application/json' } });
      if (!res.ok) throw new Error('http ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookup(key, text) {
    const rule = RULES[key];
    const q = searchText(text);
    const fq = fold(q);
    if (!rule || !fq || fq.length < 2 || !/[א-ת]/.test(q)) return { ok: null };
    const sUrl = o.wikidataApi + '?action=wbsearchentities&format=json&language=he&uselang=he&type=item&limit=30&search=' + encodeURIComponent(q);
    const sRes = await getJson(sUrl);
    const found = Array.isArray(sRes && sRes.search) ? sRes.search : [];
    const exact = found.filter(x => x && /^Q\d+$/.test(x.id) && (fold(x.label || '') === fq || fold((x.match && x.match.text) || '') === fq));
    if (!exact.length) return { ok: false };
    const ids = exact.slice(0, 20).map(x => x.id);
    const query = buildQuery(ids, rule);
    const rRes = await getJson(o.sparql + '?format=json&query=' + encodeURIComponent(query));
    const rows = (rRes && rRes.results && rRes.results.bindings) || [];
    if (!rows.length) return { ok: false };
    const qid = String(rows[0].item.value).split('/').pop();
    const hit = exact.find(x => x.id === qid) || exact[0];
    return { ok: true, qid, label: hit.label || q, description: hit.description || '' };
  }

  function schedule(task) {
    return new Promise((resolve, reject) => {
      queue.push({ task, resolve, reject });
      pump();
    });
  }

  function pump() {
    while (running < o.concurrency && queue.length) {
      const job = queue.shift();
      running += 1;
      job
        .task()
        .then(job.resolve, job.reject)
        .finally(() => {
          running -= 1;
          pump();
        });
    }
  }

  function remember(ck, value) {
    if (cache.size >= o.cacheMax) cache.delete(cache.keys().next().value);
    cache.set(ck, Object.assign({ at: Date.now() }, value));
  }

  async function check(key, text) {
    const rule = RULES[key];
    const fq = fold(text);
    if (!rule || !fq) return { ok: null };
    const ck = key + '|' + fq;
    const hit = cache.get(ck);
    if (hit && (hit.ok === true || Date.now() - hit.at < o.negativeTtl)) {
      stats.cached += 1;
      return hit;
    }
    if (inflight.has(ck)) return inflight.get(ck);
    const now = Date.now();
    if (now - windowStart > 60000) {
      windowStart = now;
      windowCount = 0;
    }
    if (windowCount >= o.perMinute) {
      stats.limited += 1;
      return { ok: null };
    }
    windowCount += 1;
    const p = schedule(() => lookup(key, text))
      .then(r => {
        stats.checks += 1;
        if (r.ok === true) {
          stats.found += 1;
          remember(ck, r);
        } else if (r.ok === false) {
          stats.notFound += 1;
          remember(ck, r);
        }
        return r;
      })
      .catch(() => {
        stats.errors += 1;
        return { ok: null };
      })
      .finally(() => inflight.delete(ck));
    inflight.set(ck, p);
    return p;
  }

  return {
    check,
    stats: () => Object.assign({}, stats, { cache: cache.size }),
    clearCache: () => cache.clear(),
    rules: () => Object.keys(RULES)
  };
}
