import http from 'node:http';
import { createHmac, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const scrypt = promisify(scryptCallback);
const root = fileURLToPath(new URL('.', import.meta.url));
const dataDir = process.env.DATA_DIR || join(root, 'data');
const dbFile = join(dataDir, 'app.json');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.wasm': 'application/wasm' };
const sessionSecret = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
let db = { users: {}, records: {} };
let writeQueue = Promise.resolve();

try { db = JSON.parse(await readFile(dbFile, 'utf8')); } catch { /* A new installation starts with an empty database. */ }
function send(res, status, body, headers = {}) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(body)); }
async function body(req) { let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 1_000_000) throw new Error('request too large'); } return JSON.parse(raw || '{}'); }
function persist() { writeQueue = writeQueue.then(async () => { await mkdir(dataDir, { recursive: true }); const temp = `${dbFile}.tmp`; const { writeFile, rename } = await import('node:fs/promises'); await writeFile(temp, JSON.stringify(db), { mode: 0o600 }); await rename(temp, dbFile); }); return writeQueue; }
function sign(value) { return createHmac('sha256', sessionSecret).update(value).digest('hex'); }
function getUser(req) { const cookie = req.headers.cookie?.split(';').map(v => v.trim()).find(v => v.startsWith('xiaoyu_session='))?.slice('xiaoyu_session='.length); if (!cookie) return null; const [payload, signature] = cookie.split('.'); if (!payload || !signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(sign(payload)))) return null; try { const session = JSON.parse(Buffer.from(payload, 'base64url').toString()); return session.exp > Date.now() ? session.user : null; } catch { return null; } }
function validEmail(email) { return typeof email === 'string' && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function validDate(value) { if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false; const d = new Date(`${value}T12:00:00Z`); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2099; }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { ok: true });
    if (req.method === 'POST' && ['/api/register', '/api/login'].includes(url.pathname)) {
      const input = await body(req); const email = String(input.email || '').trim().toLowerCase(); const password = String(input.password || '');
      if (!validEmail(email) || password.length < 10 || password.length > 200) return send(res, 400, { error: '请输入有效邮箱，密码至少10位' });
      if (url.pathname.endsWith('register') && db.users[email]) return send(res, 409, { error: '这个邮箱已经注册' });
      const user = db.users[email];
      if (url.pathname.endsWith('login')) {
        const candidate = user ? Buffer.from(await scrypt(password, user.salt, 64)).toString('hex') : '';
        const matches = user && timingSafeEqual(Buffer.from(user.hash), Buffer.from(candidate));
        if (!matches) return send(res, 401, { error: '邮箱或密码不正确' });
      }
      if (url.pathname.endsWith('register')) { const salt = randomBytes(16).toString('hex'); db.users[email] = { salt, hash: Buffer.from(await scrypt(password, salt, 64)).toString('hex') }; await persist(); }
      const payload = Buffer.from(JSON.stringify({ user: email, exp: Date.now() + 30 * 86400000 })).toString('base64url'); const token = `${payload}.${sign(payload)}`;
      return send(res, 200, { email }, { 'Set-Cookie': `xiaoyu_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${process.env.NODE_ENV === 'production' ? '; Secure' : ''}` });
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') return send(res, 200, { ok: true }, { 'Set-Cookie': 'xiaoyu_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
    if (url.pathname.startsWith('/api/')) {
      const user = getUser(req); if (!user) return send(res, 401, { error: '请先登录' });
      db.records[user] ||= {};
      if (req.method === 'GET' && url.pathname === '/api/records') return send(res, 200, { records: db.records[user] });
      if (req.method === 'PUT' && url.pathname.startsWith('/api/records/')) {
        const date = decodeURIComponent(url.pathname.slice('/api/records/'.length)); if (!validDate(date)) return send(res, 400, { error: '日期无效' });
        const input = await body(req); if (!Array.isArray(input.meals) || input.meals.length !== 3 || input.meals.some(meal => typeof meal !== 'string' || [...meal].length > 120)) return send(res, 400, { error: '三餐内容格式不正确' });
        if (!input.meals.some(meal => meal.trim())) return send(res, 400, { error: '至少填写一餐' }); db.records[user][date] = input.meals.map(meal => meal.trim()); await persist(); return send(res, 200, { ok: true });
      }
      if (req.method === 'DELETE' && url.pathname.startsWith('/api/records/')) { const date = decodeURIComponent(url.pathname.slice('/api/records/'.length)); if (!validDate(date)) return send(res, 400, { error: '日期无效' }); delete db.records[user][date]; await persist(); return send(res, 200, { ok: true }); }
      return send(res, 404, { error: '接口不存在' });
    }
    const file = url.pathname === '/' ? 'index.html' : normalize(decodeURIComponent(url.pathname).replace(/^\/+/, ''));
    if (file.startsWith('..')) { res.writeHead(403).end(); return; }
    try { const data = await readFile(join(root, 'dist', file)); res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); }
    catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found'); }
  } catch (error) { console.error('Request failed:', error.message); send(res, 400, { error: '请求处理失败' }); }
});
server.listen(Number(process.env.PORT || 8080), '0.0.0.0', () => console.log(`小鱼网页运行于端口 ${server.address().port}`));
