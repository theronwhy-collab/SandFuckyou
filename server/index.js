'use strict';
/* Accounts for the game: sign up, log in, who am I.
   Storage is Upstash Redis (REST) when its two env vars are set, otherwise a plain in-memory map for local testing.
   No npm packages needed: Node 18+ only. */
const http = require('http');
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

const PORT = process.env.PORT || 8787;
const ORIGIN = process.env.ALLOW_ORIGIN || '*';
const ADMIN_NAME = process.env.ADMIN_NAME || 'Theron';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const DAY = 86400;

const mem = new Map();
async function redis(...cmd) {
  if (!REDIS_URL) return memory(cmd);
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + REDIS_TOKEN },
    body: JSON.stringify(cmd),
  });
  const body = await res.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}
function memory([op, key, val, ...rest]) {
  const now = Date.now();
  const hit = mem.get(key);
  const live = hit && (!hit.until || hit.until > now) ? hit : null;
  if (op === 'GET') return live ? live.val : null;
  if (op === 'SET') {
    const nx = rest.includes('NX');
    if (nx && live) return null;
    const i = rest.indexOf('EX');
    mem.set(key, { val, until: i >= 0 ? now + rest[i + 1] * 1000 : 0 });
    return 'OK';
  }
  if (op === 'DEL') return mem.delete(key) ? 1 : 0;
  throw new Error('unsupported ' + op);
}

const userKey = (name) => 'user:' + name.toLowerCase();
const hash = async (pass, salt) => (await scrypt(pass, salt, 32)).toString('hex');
const same = (a, b) => {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

const tries = new Map();
function limited(ip) {
  const now = Date.now();
  const list = (tries.get(ip) || []).filter((t) => now - t < 60000);
  list.push(now);
  tries.set(ip, list);
  if (tries.size > 5000) tries.clear();
  return list.length > 10;
}

async function issue(name, admin) {
  const token = crypto.randomBytes(24).toString('hex');
  await redis('SET', 'token:' + token, JSON.stringify({ name, admin }), 'EX', 30 * DAY);
  return { name, admin, token };
}

async function signup(user, pass) {
  if (user.toLowerCase() === ADMIN_NAME.toLowerCase()) return [409, { error: 'Name taken' }];
  const salt = crypto.randomBytes(16).toString('hex');
  const record = JSON.stringify({ name: user, salt, hash: await hash(pass, salt) });
  if ((await redis('SET', userKey(user), record, 'NX')) !== 'OK') return [409, { error: 'Name taken' }];
  return [200, await issue(user, false)];
}

async function login(user, pass) {
  if (user.toLowerCase() === ADMIN_NAME.toLowerCase()) {
    if (!ADMIN_PASSWORD || !same(pass, ADMIN_PASSWORD)) return [401, { error: 'Wrong password' }];
    return [200, await issue(ADMIN_NAME, true)];
  }
  const raw = await redis('GET', userKey(user));
  if (!raw) return [404, { error: 'No such user' }];
  const record = JSON.parse(raw);
  if (!same(await hash(pass, record.salt), record.hash)) return [401, { error: 'Wrong password' }];
  return [200, await issue(record.name, false)];
}

async function me(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const raw = token && (await redis('GET', 'token:' + token));
  return raw ? [200, JSON.parse(raw)] : [401, { error: 'Not signed in' }];
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => {
      data += c;
      if (data.length > 2048) { reject(new Error('too big')); req.destroy(); }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const send = (code, body) => {
    res.writeHead(code, {
      'content-type': 'application/json',
      'access-control-allow-origin': ORIGIN,
      'access-control-allow-headers': 'content-type, authorization',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === 'OPTIONS') return send(204, {});
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/health') return send(200, { ok: true });
    if (path === '/api/me' && req.method === 'GET') return send(...(await me(req)));
    if ((path === '/api/signup' || path === '/api/login') && req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return send(429, { error: 'Slow down' });
      let input;
      try { input = JSON.parse(await readBody(req)); } catch { return send(400, { error: 'Bad request' }); }
      const user = String(input.user || '').trim().replace(/\s+/g, ' ');
      const pass = String(input.pass || '');
      if (!/^[\w -]{2,16}$/.test(user)) return send(400, { error: 'Letters and numbers only' });
      if (pass.length < 1 || pass.length > 64) return send(400, { error: 'Password?' });
      if (path === '/api/signup' && pass.length < 4) return send(400, { error: 'Password: 4+ characters' });
      return send(...(await (path === '/api/signup' ? signup : login)(user, pass)));
    }
    send(404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    send(500, { error: 'Server error' });
  }
});
server.listen(PORT, () => console.log('accounts server on :' + PORT + (REDIS_URL ? ' (Upstash)' : ' (memory)')));
