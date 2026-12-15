import fs from 'node:fs';
import path from 'node:path';

const emptyDb = () => ({ users: {}, meta: {} });

export class FileBackend {
  constructor(file) {
    this.file = file;
  }

  async read() {
    try {
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (e) {
      return null;
    }
  }

  async write(text) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, this.file);
  }
}

export class GithubBackend {
  constructor({ token, repo, branch, file, api }) {
    this.token = token;
    this.repo = repo;
    this.branch = branch || 'main';
    this.file = file || 'db.json';
    this.api = api || 'https://api.github.com';
    this.sha = null;
  }

  headers() {
    return {
      Authorization: 'Bearer ' + this.token,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'eretz-ir-server',
      'Content-Type': 'application/json'
    };
  }

  url(suffix) {
    return this.api + '/repos/' + this.repo + suffix;
  }

  async meta() {
    const res = await fetch(this.url('/contents/' + encodeURIComponent(this.file) + '?ref=' + encodeURIComponent(this.branch)), { headers: this.headers() });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('github read ' + res.status + ' ' + (await res.text()).slice(0, 200));
    return res.json();
  }

  async read() {
    const m = await this.meta();
    if (!m) {
      this.sha = null;
      return null;
    }
    this.sha = m.sha;
    let b64 = m.content;
    if (!b64 || m.encoding === 'none') {
      const res = await fetch(this.url('/git/blobs/' + m.sha), { headers: this.headers() });
      if (!res.ok) throw new Error('github blob ' + res.status);
      b64 = (await res.json()).content;
    }
    return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  }

  async write(text) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const body = {
        message: 'data ' + new Date().toISOString(),
        content: Buffer.from(text, 'utf8').toString('base64'),
        branch: this.branch
      };
      if (this.sha) body.sha = this.sha;
      const res = await fetch(this.url('/contents/' + encodeURIComponent(this.file)), {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify(body)
      });
      if (res.ok) {
        this.sha = (await res.json()).content.sha;
        return;
      }
      if (res.status === 409 || res.status === 422) {
        const m = await this.meta();
        this.sha = m ? m.sha : null;
        continue;
      }
      throw new Error('github write ' + res.status + ' ' + (await res.text()).slice(0, 200));
    }
    throw new Error('github write conflict');
  }
}

export class Store {
  constructor(backend, delay) {
    this.backend = backend;
    this.delay = delay || 8000;
    this.data = emptyDb();
    this.dirty = false;
    this.timer = null;
    this.saving = null;
    this.lastError = null;
    this.lastSaved = 0;
  }

  async init() {
    const d = await this.backend.read();
    if (d) {
      this.data = d;
      if (!this.data.users) this.data.users = {};
      if (!this.data.meta) this.data.meta = {};
    } else {
      this.data = emptyDb();
      this.dirty = true;
      await this.flush();
    }
  }

  touch() {
    this.dirty = true;
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flush().catch(() => {});
    }, this.delay);
  }

  async flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.saving) await this.saving.catch(() => {});
    if (!this.dirty) return;
    this.dirty = false;
    const text = JSON.stringify(this.data);
    this.saving = this.backend.write(text);
    try {
      await this.saving;
      this.lastError = null;
      this.lastSaved = Date.now();
    } catch (e) {
      this.dirty = true;
      this.lastError = String(e.message || e);
      console.error('save failed:', this.lastError);
      this.touch();
    } finally {
      this.saving = null;
    }
  }
}
