// Integration tests: a real server on a throw-away database, in test sign-in mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// "openData" in the registry opens every state's data to every account (17 Nov 2026); otherwise another state's data is locked
const OPEN = !!JSON.parse(fs.readFileSync(new URL('../guides/guides.json', import.meta.url), 'utf8')).openData;
const OTHER = OPEN ? [200, 'open'] : [403, 'locked'];

const PORT = 4300 + Math.floor(Math.random() * 600);
const BASE = `http://127.0.0.1:${PORT}`;
const DB = path.join(os.tmpdir(), `rankround-test-${process.pid}.db`);
let server;

test.before(async () => {
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], {
    env: { ...process.env, PORT: String(PORT), DB_PATH: DB, AUTH_PROVIDER: 'mock', MOCK_OTP: '1234', ADMIN_PASSWORD: 'test-pw', NODE_ENV: 'test', TRUST_PROXY: '', FULL_ACCESS_PHONES: '+91 90000 00113',
      REVIEW_USERNAME: 'reviewer', REVIEW_PASSWORD: 'review-pw-1' },
    stdio: 'ignore'
  });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + '/api/config')).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
});
test.after(async () => {
  // Windows keeps the database locked until the server process has fully exited.
  if (server && server.exitCode === null) await new Promise(r => { server.once('exit', r); server.kill(); });
  for (const f of [DB, DB + '-wal', DB + '-shm']) fs.rmSync(f, { force: true });
});

/** fetch with a tiny cookie jar per "browser". */
function browser() {
  const jar = new Map();
  return async (p, { method = 'GET', body, headers = {}, redirect = 'manual' } = {}) => {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (body !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(body); }
    const r = await fetch(BASE + p, { method, body, headers: h, redirect });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); }
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, headers: r.headers, text, json };
  };
}
const signUp = { mode: 'signup', channel: 'phone', name: 'Test Student', air: '15920', state: 'Odisha' };
const PW = 'good-password-1';

test('guides: index data, pages, redirects and assets', async () => {
  const b = browser();
  const g = await b('/api/guides');
  assert.equal(g.status, 200);
  assert.ok(g.json.guides.length >= 20 && g.json.compare.rows.length);
  assert.ok(g.json.roadmap.stages.length >= 5, 'the counselling roadmap is served');
  assert.ok(g.json.documents.length >= 28 && g.json.updates.length >= 20, 'documents and updates are served');
  const pdf = await b('/counselling/assets/' + g.json.documents[0].file);
  assert.equal(pdf.status, 200);
  assert.match(pdf.headers.get('content-type'), /application\/pdf/);
  // one place per state: a guide opens on its roadmap page; ?original shows the client's own layout
  const go = await b('/counselling/kerala-checklist');
  assert.equal(go.status, 302);
  assert.equal(go.headers.get('location'), '/roadmap/kerala/registration/kerala-checklist');
  assert.equal((await b('/counselling/kerala-seats')).status, 200, 'a seat tool with no sections still opens as it is');
  const page = await b('/counselling/kerala-checklist?original');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.match(page.text, /data-guide="kerala-checklist"/);
  assert.equal((await b('/counselling')).status, 200, 'index is served by the app');
  assert.equal((await b('/counselling/')).status, 200);
  const unknown = await b('/counselling/nowhere');
  assert.equal(unknown.status, 302);
  assert.equal(unknown.headers.get('location'), '/counselling');
  const old = await b('/counselling.html');
  assert.equal(old.status, 301);
  const img = await b('/counselling/assets/mcc-schedule-p1.jpg');
  assert.equal(img.status, 200);
  assert.match(img.headers.get('content-type'), /image\/jpeg/);
});

test('app scripts and styles are revalidated on every load', async () => {
  const b = browser();
  for (const p of ['/js/app.js', '/js/lib.js', '/css/app.css', '/js/guide.js', '/css/guide.css']) {
    const r = await b(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('cache-control'), 'no-cache', p);
  }
});

test('config lists the guides and says phone sign-in is ready', async () => {
  const c = (await browser()('/api/config')).json;
  assert.ok(c.guides.some(g => g.slug === 'odisha' && g.region === 'Odisha'));
  assert.equal(c.auth.phoneReady, true);
});

test('sign-up keeps the details first, then signs in and clears them from the unverified list', async () => {
  const student = browser(), admin = browser();
  assert.equal((await admin('/api/admin/login', { method: 'POST', body: { password: 'test-pw' } })).status, 200);
  const att = await student('/api/auth/attempt', { method: 'POST', body: { ...signUp, phone: '9000000101', stage: 'send' } });
  assert.equal(att.status, 200);
  let list = (await admin('/api/admin/attempts')).json.attempts;
  assert.ok(list.some(a => a.contact === '+919000000101' && a.name === 'Test Student' && a.air === 15920 && a.state === 'Odisha'));
  assert.equal((await student('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000101' } })).status, 200);
  const v = await student('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000101', code: '1234', password: PW } });
  assert.equal(v.status, 200);
  assert.equal(v.json.user.state, 'Odisha');
  list = (await admin('/api/admin/attempts')).json.attempts;
  assert.equal(list.some(a => a.contact === '+919000000101'), false, 'a verified student leaves the list');
});

test('a failed code request is kept with its reason, and exports to CSV', async () => {
  const student = browser(), admin = browser();
  await admin('/api/admin/login', { method: 'POST', body: { password: 'test-pw' } });
  await student('/api/auth/attempt', { method: 'POST', body: { ...signUp, name: 'Stuck Student', phone: '9000000102', stage: 'send' } });
  await student('/api/auth/attempt', { method: 'POST', body: { ...signUp, name: 'Stuck Student', phone: '9000000102', stage: 'failed', error: 'captcha-check-failed' } });
  const list = (await admin('/api/admin/attempts')).json.attempts.filter(a => a.contact === '+919000000102');
  assert.equal(list.length, 1, 'one row per student');
  assert.equal(list[0].error, 'captcha-check-failed');
  const csv = await admin('/api/admin/attempts?format=csv');
  assert.match(csv.text, /Stuck Student,\+919000000102,Odisha,1592/);
  assert.equal((await admin('/api/admin/attempts/' + list[0].id, { method: 'DELETE' })).status, 200);
  assert.equal((await admin('/api/admin/attempts')).json.attempts.some(a => a.contact === '+919000000102'), false);
});

test('attempts need the full sign-up details', async () => {
  const r = await browser()('/api/auth/attempt', { method: 'POST', body: { channel: 'phone', phone: '9000000103', name: 'No State', air: '5' } });
  assert.equal(r.status, 400);
});

test('admin endpoints need the admin session', async () => {
  const b = browser();
  for (const p of ['/api/admin/attempts', '/api/admin/health']) assert.equal((await b(p)).status, 401, p);
});

test('admin health reports the sign-in provider', async () => {
  const admin = browser();
  await admin('/api/admin/login', { method: 'POST', body: { password: 'test-pw' } });
  const h = (await admin('/api/admin/health')).json;
  assert.equal(h.provider, 'mock');
  assert.equal(h.firebase, null);
});

test('sign-out works for a body-less POST, as browsers send it', async () => {
  const b = browser();
  await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000104' } });
  await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000104', code: '1234', password: PW } });
  assert.ok((await b('/api/me')).json.user);
  const out = await b('/api/auth/logout', { method: 'POST', headers: { 'content-length': '0' } });
  assert.equal(out.status, 200);
  assert.equal((await b('/api/me')).json.user, null);
});

test('Gujarat closing-rank data is built in, with quotas, for Gujarat students only (All India data for everyone)', async () => {
  const b = browser();
  await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, state: 'Gujarat', phone: '9000000105' } });
  await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000105', code: '1234', password: PW } });
  const sets = (await b('/api/config')).json.datasets;
  assert.deepEqual(sets.map(d => `${d.state} ${d.kind} ${d.year}`).sort(), ['All India aiq 2026', 'All India aiq 2026', 'Gujarat state 2024', 'Gujarat state 2025', 'Gujarat state 2026', 'Odisha aiq 2025']);
  const d = (await b('/api/datasets/' + sets.find(x => x.kind === 'state' && x.year === 2025).id)).json;
  const col = n => d.columns.indexOf(n);
  assert.ok(d.rows.length > 1800);
  assert.ok(d.rows.every(r => r[col('seats')] === 0 && r[col('cmr_open')] === r[col('cmr_close')]), 'only the last admitted rank, no seat count');
  assert.ok(new Set(d.rows.map(r => r[col('quota')])).has('Government (GQ)'));
  // a Gujarat seat shortlists with its quota as part of the key
  const row = Object.fromEntries(d.columns.map((c, i) => [c, d.rows[0][i]]));
  const sl = await b('/api/shortlist', { method: 'POST', body: { kind: 'state', row, dataset: d.dataset.label } });
  assert.equal(sl.status, 200);
  assert.ok(sl.json.items[0].key.endsWith(' | ' + row.quota));
  // an Odisha student sees Odisha's state counselling data, never Gujarat's (other states are locked)
  const o = browser();
  await o('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000106' } });
  await o('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000106', code: '1234', password: PW } });
  const mine = (await o('/api/config')).json.datasets;
  assert.ok(mine.filter(x => x.kind === 'state').every(x => x.state === 'Odisha'));
  assert.ok(mine.some(x => x.kind === 'aiq' && x.state === 'All India'), 'and the national All India data');
  assert.equal((await o('/api/datasets/' + sets.find(x => x.kind === 'state').id)).status, 404, "Gujarat's rows stay locked");
});

test('cross-site form posts are still refused', async () => {
  const r = await fetch(BASE + '/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  assert.equal(r.status, 415);
});

test('sign-up sets a password; sign-in then needs only the password', async () => {
  const a = browser();
  await a('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000110' } });
  const short = await a('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000110', code: '1234', password: 'short' } });
  assert.equal(short.status, 400, 'passwords under 8 characters are refused');
  assert.equal((await a('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000110', code: '1234', password: PW } })).status, 200);
  const b = browser();
  const wrong = await b('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000110', password: 'not-the-one' } });
  assert.equal(wrong.status, 401);
  assert.match(wrong.json.error, /Wrong mobile number or password/);
  const nobody = await b('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000119', password: PW } });
  assert.equal(nobody.status, 401, 'an unknown number gets the same answer');
  assert.equal(nobody.json.error, wrong.json.error);
  const ok = await b('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '90000 00110', password: PW } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.name, 'Test Student');
  assert.equal(ok.json.isNew, false);
});

test('forgot password: a code to the phone, then a new password', async () => {
  const a = browser();
  await a('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000111' } });
  await a('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000111', code: '1234', password: PW } });
  const b = browser();
  assert.equal((await b('/api/auth/otp/request', { method: 'POST', body: { mode: 'reset', channel: 'phone', phone: '9000000111' } })).status, 200, 'no profile needed to reset');
  const none = await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000111', code: '1234' } });
  assert.equal(none.status, 400, 'a reset needs the new password');
  assert.equal((await b('/api/auth/otp/request', { method: 'POST', body: { mode: 'reset', channel: 'phone', phone: '9000000111' } })).status, 429, 'the resend limit still applies');
});

test('forgot password sets the new password and keeps the profile', async () => {
  const a = browser();
  await a('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000112' } });
  await a('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000112', code: '1234', password: PW } });
  const b = browser();
  await b('/api/auth/otp/request', { method: 'POST', body: { mode: 'reset', channel: 'phone', phone: '9000000112' } });
  const r = await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000112', code: '1234', password: 'brand-new-pass' } });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.air, 15920);
  const c = browser();
  assert.equal((await c('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000112', password: PW } })).status, 401, 'the old password stops working');
  assert.equal((await c('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000112', password: 'brand-new-pass' } })).status, 200);
});

test('"Keep me logged in" decides how long the sign-in lasts', async () => {
  const a = browser();
  await a('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000113' } });
  await a('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000113', code: '1234', password: PW } });
  const keep = await fetch(BASE + '/api/auth/password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ channel: 'phone', phone: '9000000113', password: PW, remember: true }) });
  assert.match(keep.headers.getSetCookie().find(c => c.startsWith('rr_sid=')), /Max-Age=2592000/, '30 days');
  const brief = await fetch(BASE + '/api/auth/password', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ channel: 'phone', phone: '9000000113', password: PW, remember: false }) });
  assert.doesNotMatch(brief.headers.getSetCookie().find(c => c.startsWith('rr_sid=')), /Max-Age/, 'ends when the browser closes');
});

test('MCC 2026 Rounds 1 and 2 are built in as national All India datasets, with quotas and college states', async () => {
  const visitor = (await browser()('/api/config')).json;
  const mcc = visitor.datasets.filter(d => d.kind === 'aiq' && d.year === 2026);
  assert.deepEqual(mcc.map(d => d.label), ['All India counselling 2026 · Round 2 allotments (MCC)', 'All India counselling 2026 · Round 1 allotments (MCC)'], 'one dataset per round for the whole country, Round 2 first');
  assert.ok(mcc.every(d => d.state === 'All India'));
  assert.deepEqual(mcc.map(d => d.seats), [29292, 28584], 'every allotment is counted');
  const r1 = mcc.slice(1);
  assert.deepEqual(visitor.stateData, ['Bihar', 'Chhattisgarh', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan',
    'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal'], 'state-counselling data is listed separately: 2025 data and the 2026 Round 1 cut-offs');
  const b = browser();
  await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, state: 'Maharashtra', phone: '9000000120' } });
  await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000120', code: '1234', password: PW } });
  const sets = (await b('/api/config')).json.datasets;
  assert.deepEqual(sets.map(d => `${d.state} ${d.kind} ${d.year}`), ['All India aiq 2026', 'All India aiq 2026', 'Maharashtra state 2026', 'Odisha aiq 2025'], "a Maharashtra candidate sees all All India data, and Maharashtra's own");
  const d = (await b('/api/datasets/' + r1[0].id)).json;
  const rows = d.rows.map(a => Object.fromEntries(d.columns.map((c, i) => [c, a[i]])));
  assert.equal(new Set(rows.map(r => r.state)).size, 35, 'each seat carries its college state');
  for (const p of [/^MD /, /^MS /, /^DNB (?!Diploma)/, /^DNB Diploma /]) assert.ok(rows.some(r => p.test(r.branch)), `programme ${p}`);
  const quotas = new Set(rows.map(r => r.quota));
  for (const q of ['All India', 'Self-Financed Merit Seat', 'DNB Quota']) assert.ok(quotas.has(q), q);
  assert.ok(rows.every(r => r.open_rank <= r.close_rank && r.seats >= 1 && ['Government', 'Private'].includes(r.type)));
  // a seat with a quota shortlists with it as part of the key
  const row = rows.find(r => r.quota === 'Self-Financed Merit Seat');
  const sl = await b('/api/shortlist', { method: 'POST', body: { kind: 'aiq', row, dataset: d.dataset.label } });
  assert.ok(sl.json.items[0].key.endsWith(` | ${row.type} | Self-Financed Merit Seat | ${row.state}`));
});

test('roadmap pages: guides and stages for everyone, data by account and state', async () => {
  const v = browser();
  const od = (await v('/api/regions/odisha')).json;
  assert.equal(od.region, 'Odisha');
  assert.deepEqual(od.stages, ['Registration', 'Merit List', 'Round 1', 'Round 2', 'Round 3', 'Stray Vacancy']);
  assert.equal(od.progress.stage, 'Round 2');
  assert.equal(od.access, 'signin');
  assert.deepEqual(od.data.map(d => d.id).sort(), ['allotment-round-1', 'allotment-round-1-final', 'allotment-round-1-upgraded', 'allotment-round-2', 'allotment-round-2-final', 'merit-list-2026', 'merit-list-round-2', 'seat-matrix-round-1', 'seat-matrix-round-2']);
  const guide = od.guides.find(g => g.slug === 'odisha');
  assert.ok(guide.sections.some(s => s.id === 'key-dates'), 'guide sections are listed');
  const sec = (await v('/api/sections/odisha/key-dates')).json;
  assert.match(sec.html, /Provisional merit list/);
  assert.doesNotMatch(sec.html, /<(script|style|svg|button)\b|\b(class|style|onclick)=/, 'cleaned to plain content');
  assert.equal((await v('/api/sections/odisha/no-such-section')).status, 404);
  assert.equal((await v('/api/regions/atlantis')).status, 404);
  // data: signed out → 401; another state → 403; own state and All India → the data
  assert.equal((await v('/api/regions/odisha/data/merit-list-2026')).status, 401);
  assert.equal((await v('/api/regions/all-india/data/allotment-round-1')).status, 401);
  const k = browser();
  await k('/api/auth/otp/request', { method: 'POST', body: { ...signUp, state: 'Kerala', phone: '9000000130' } });
  await k('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000130', code: '1234', password: PW } });
  assert.equal((await k('/api/regions/odisha')).json.access, OTHER[1]);
  assert.equal((await k('/api/regions/odisha')).json.openData, OPEN);
  assert.equal((await k('/api/regions/odisha/data/merit-list-2026')).status, OTHER[0]);
  const all = await k('/api/regions/all-india/data/allotment-round-1');
  assert.equal(all.status, 200);
  assert.equal(all.json.rows.length, 28584);
  assert.deepEqual(all.json.type, ['Government', 'Private'], 'All India allotments carry Govt / private');
  const aiqSeats = (await k('/api/regions/all-india/data/seat-matrix-round-1')).json.rows;
  const by = prog => aiqSeats.filter(r => r.programme === prog).reduce((n, r) => n + r.seats, 0);
  assert.deepEqual([by('MD/MS') + by('DNB') + by('Diploma'), by('DNB') + aiqSeats.filter(r => r.quota === 'DNB Quota' && r.programme === 'Diploma').reduce((n, r) => n + r.seats, 0)], [17445, 9201],
    'All India seat matrix: DNB 9,201 + deemed 7,537 + central quota 707');
  assert.ok(aiqSeats.every(r => r.state && ['Government', 'Private'].includes(r.type)));
  const o = browser();
  await o('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000131' } });
  await o('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000131', code: '1234', password: PW } });
  const merit = (await o('/api/regions/odisha/data/merit-list-2026')).json;
  // the revised list of 30 Oct (No. 63, after grievances), with its separate DNB list
  assert.deepEqual(merit.lists.map(l => `${l.label} ${l.rows.length}`), ['Direct 1215', 'In-service 316', 'DNB (in-service) 125', 'PMN Diploma 187', 'Rejected 31']);
  assert.ok(merit.lists.every(l => l.label === 'Rejected' || l.rows.every((r, i) => r.ranks.UR === i + 1)), 'UR ranks run 1, 2, 3 … in list order');
  const seats = (await o('/api/regions/odisha/data/seat-matrix-round-1')).json.rows;
  const sum = (stream, quota) => seats.filter(r => r.programme === 'MD/MS' && r.stream === stream && r.quota === quota).reduce((n, r) => n + r.seats, 0);
  assert.deepEqual([sum('Direct', 'State quota'), sum('In-service', 'State quota'), sum('Direct', 'Management quota'), sum('In-service', 'Management quota')], [193, 193, 39, 38],
    "the printed totals of Odisha's revised seat matrix");
  assert.deepEqual(['DNB', 'Diploma'].map(p => seats.filter(r => r.programme === p).reduce((n, r) => n + r.seats, 0)), [18, 43], 'Odisha DNB (No. 60) and diploma (No. 59) seats');
  // the two standalone pages moved behind sign-in, into the roadmap pages
  const moved = await v('/counselling/odisha-merit-list');
  assert.equal(moved.status, 301);
  assert.equal(moved.headers.get('location'), '/roadmap/odisha/merit-list');
  assert.equal((await v('/counselling/dnb-seats')).headers.get('location'), '/roadmap/all-india/round-1/choice-filling');
  assert.equal((await v('/counselling/odisha-seats')).headers.get('location'), '/roadmap/odisha/round-1/choice-filling', "Odisha's old seat explorer: the revised matrix");
  assert.equal((await v('/counselling/assets/mcc-round1-2026.json')).status, 404, 'the result file is no longer public');
  assert.equal((await v('/roadmap/odisha/round-1')).status, 200);
});

test('Chhattisgarh, Tamil Nadu, Uttar Pradesh and Uttarakhand: merit list, seat matrix and allotment as printed', async () => {
  const sum = rows => rows.reduce((n, r) => n + r.seats, 0);
  const STATES = [
    ['Chhattisgarh', 'chhattisgarh', [['MD/MS', 874]], 453, 278],
    ['Tamil Nadu', 'tamil-nadu', [['Government quota', 7969], ['Management quota', 3644], ['DNB and 2-year diploma (service)', 71]], 2430, 1409 + 468 + 11 + 12],
    ['Uttar Pradesh', 'uttar-pradesh', [['MD/MS and diploma', 6084], ['DNB (post-MBBS DNB and diploma)', 96]], 4125, 2904],
    ['Uttarakhand', 'uttarakhand', [['MD/MS (regular)', 1021], ['NRI quota', 13]], 488, 315]
  ];
  for (const [state, key, lists, seats, allotted] of STATES) {
    const b = browser(), phone = '90000002' + String(STATES.findIndex(s => s[0] === state)).padStart(2, '0');
    await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, state, phone } });
    await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone, code: '1234', password: PW } });
    const merit = (await b(`/api/regions/${key}/data/merit-list-2026`)).json;
    for (const [label, n] of lists) assert.equal(merit.lists.find(l => l.label === label)?.rows.length, n, `${state}: ${label}`);
    assert.equal(sum((await b(`/api/regions/${key}/data/seat-matrix-round-1`)).json.rows), seats, `${state}: seats`);
    const a = (await b(`/api/regions/${key}/data/allotment-round-1`)).json;
    assert.equal(a.format, 'state');
    assert.equal(a.rows.length, allotted, `${state}: allotted`);
    assert.equal((await b('/api/regions/odisha/data/merit-list-2026')).status, OTHER[0], "another state's data: locked, or open with openData");
  }
  const cfg = (await browser()('/api/config')).json;
  assert.deepEqual(cfg.meritByName, ['Tamil Nadu'], 'Tamil Nadu prints no NEET-PG ranks: its CMR is found by name');
});

test('Odisha allotments; Kerala, Maharashtra, Karnataka, Madhya Pradesh, Gujarat, Rajasthan and West Bengal data: as printed', async () => {
  const sum = rows => rows.reduce((n, r) => n + r.seats, 0);
  const STATES = [
    // state, key, merit lists, seats, allotted
    ['Odisha', 'odisha', null, 463 + 18 + 43, 374],
    ['Kerala', 'kerala', [['State merit list', 5665], ['Second list (not qualified)', 20]], 1173 + 17, 1082],
    ['Maharashtra', 'maharashtra', [['State merit list', 7242], ['In-service (20% quota)', 65]], 2759, 2112],
    ['Karnataka', 'karnataka', null, 4892, 3268],
    ['Madhya Pradesh', 'madhya-pradesh', [['State common merit list', 4777]], 728 + 1413 + 2 + 26, 1110],
    ['Gujarat', 'gujarat', [['General merit list', 6095], ['In-service merit lists', 12], ['NRI merit list', 39], ['PwD merit list', 13]], 2675 + 13, 2329],
    ['Rajasthan', 'rajasthan', [['State merit list', 3165]], 990 + 1444 + 139, 1366],
    ['West Bengal', 'west-bengal', null, 1459, 918]
  ];
  // one account (sign-up codes are rate-limited per address), its state switched in the profile
  const b = browser(), phone = '9000000300';
  await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone } });
  await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone, code: '1234', password: PW } });
  for (const [state, key, lists, seats, allotted] of STATES) {
    assert.equal((await b('/api/me', { method: 'PATCH', body: { state } })).json.user.state, state);
    if (lists) {
      const merit = (await b(`/api/regions/${key}/data/merit-list-2026`)).json;
      for (const [label, n] of lists) assert.equal(merit.lists.find(l => l.label === label)?.rows.length, n, `${state}: ${label}`);
    }
    assert.equal(sum((await b(`/api/regions/${key}/data/seat-matrix-round-1`)).json.rows), seats, `${state}: seats`);
    if (allotted) {
      const a = (await b(`/api/regions/${key}/data/allotment-round-1`)).json;
      assert.equal(a.format, 'state');
      assert.equal(a.rows.length, allotted, `${state}: allotted`);
      if (key === 'odisha') {
        // every MD/MS seat of the revised matrix is either allotted or listed as vacant
        const md = a.rows.filter(r => r.programme === 'MD/MS').length + sum(a.vacant.filter(v => v.programme === 'MD/MS'));
        assert.equal(md, 463, 'Odisha: allotted + vacant = the MD/MS seat matrix');
        // the revised upgraded allotment of 8 Nov: each candidate's seat after the upgrade
        const u = (await b('/api/regions/odisha/data/allotment-round-1-upgraded')).json;
        const moves = {}; for (const r of u.rows) moves[r.move] = (moves[r.move] || 0) + 1;
        assert.deepEqual([u.rows.length, moves], [372, { 'Kept Round 1 seat (admitted)': 180, 'Re-allotted the same seat': 177, Upgraded: 8, 'Fresh allotment': 7 }]);
        assert.ok(u.rows.filter(r => r.move === 'Upgraded').every(r => r.was), 'an upgrade shows the seat it replaced');
        assert.ok(u.rows.every(r => !('name' in r)), 'no candidate names');
      }
      // no college and course allotted more seats than the seat matrix has (Maharashtra and Madhya Pradesh match it name for name)
      if (key === 'maharashtra' || key === 'madhya-pradesh' || key === 'west-bengal') {
        const cap = new Map(), got = new Map(), k = r => `${r.college}|${r.course}`;
        for (const r of (await b(`/api/regions/${key}/data/seat-matrix-round-1`)).json.rows) cap.set(k(r), (cap.get(k(r)) || 0) + r.seats);
        for (const r of a.rows) got.set(k(r), (got.get(k(r)) || 0) + 1);
        assert.deepEqual([...got].filter(([x, n]) => n > (cap.get(x) || 0)), [], `${state}: allotments within the seat matrix`);
      }
      if (key === 'karnataka') assert.ok(a.rows.every(r => r.fee > 0), 'Karnataka: every allotment carries its course fee');
    }
    assert.equal((await b(`/api/regions/${key === 'odisha' ? 'kerala' : 'odisha'}/data/seat-matrix-round-1`)).status, OTHER[0], "another state's data: locked, or open with openData");
  }
});

test('review access: the admin, and accounts in FULL_ACCESS_PHONES, open every state’s data', async () => {
  // (a candidate's own-state-only access is tested above)
  // the admin, signed in at /admin, with no candidate account
  const a = browser();
  assert.equal((await a('/api/regions/kerala/data/allotment-round-1')).status, 401);
  await a('/api/admin/login', { method: 'POST', body: { password: 'test-pw' } });
  const info = (await a('/api/regions/madhya-pradesh')).json;
  assert.deepEqual([info.access, info.review], ['open', 'admin']);
  for (const key of ['kerala', 'madhya-pradesh', 'maharashtra', 'karnataka', 'tamil-nadu'])
    assert.equal((await a(`/api/regions/${key}/data/allotment-round-1`)).status, 200, `admin: ${key}`);
  // a review account: the Odisha account of the "Keep me logged in" test, whose number is in FULL_ACCESS_PHONES
  // (written there as +91 90000 00113); signed in by password, as sign-up codes are rate-limited per address
  const r = browser();
  assert.equal((await r('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000113', password: PW } })).status, 200);
  const rinfo = (await r('/api/regions/uttar-pradesh')).json;
  assert.deepEqual([rinfo.access, rinfo.review], ['open', 'account']);
  assert.equal((await r('/api/regions/uttar-pradesh/data/merit-list-2026')).status, 200);
});

test('the seat matrix of India: NMC’s 6 Nov matrix, for signed-in candidates; a health check for uptime pings', async () => {
  const v = browser();
  assert.equal((await v('/api/seat-matrix')).status, 401);
  assert.equal((await v('/seats')).status, 200, 'the page itself loads (and shows the sign-up gate)');
  const h = await v('/healthz');
  assert.deepEqual([h.status, h.text], [200, 'ok']);
  const r = browser();
  assert.equal((await r('/api/auth/password', { method: 'POST', body: { channel: 'phone', phone: '9000000113', password: PW } })).status, 200);
  const d = (await r('/api/seat-matrix')).json;
  assert.equal(d.rows.length, 10476, 'every row of the NMC matrix');
  assert.equal(d.rows.reduce((n, x) => n + x[2], 0), 68305);
  const states = new Set(d.colleges.map(c => c[2]));
  assert.equal(states.size, 33);
  assert.ok(!states.has('Orissa') && states.has('Odisha'), 'old state spellings merged');
  const seats = t => d.rows.filter(x => d.colleges[x[0]][3] === t).reduce((n, x) => n + x[2], 0);
  assert.deepEqual([seats('Government'), seats('Private'), seats('Deemed')], [34473, 24732, 9100]);
  // the seat map: one file per state, its outline, district lines and every town with a college (nearly every college placed)
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  let placed = 0;
  for (const st of states) {
    const m = await v(`/data/seat-maps/${slug(st)}.json`);
    assert.equal(m.status, 200, `${st}: map`);
    assert.ok(m.json.outline.startsWith('M') && m.json.towns.length, `${st}: outline and towns`);
    for (const c of d.colleges.filter(c => c[2] === st)) if (m.json.colleges[c[0]] !== undefined) placed++;
  }
  assert.ok(placed / d.colleges.length > 0.97, `colleges placed on the map: ${placed} of ${d.colleges.length}`);
});

test('sign-up asks for the NEET-PG rank; the state CMR is separate, saved later and cleared', async () => {
  const b = browser();
  const noRank = await b('/api/auth/attempt', { method: 'POST', body: { channel: 'phone', phone: '9000000140', name: 'No Rank', state: 'Odisha' } });
  assert.equal(noRank.status, 400);
  assert.match(noRank.json.error, /NEET-PG rank/);
  await b('/api/auth/otp/request', { method: 'POST', body: { ...signUp, phone: '9000000140' } });
  const v = await b('/api/auth/otp/verify', { method: 'POST', body: { channel: 'phone', phone: '9000000140', code: '1234', password: PW } });
  assert.equal(v.json.user.air, 15920);
  assert.equal(v.json.user.cmr, null, 'no state CMR until it is known');
  const set = await b('/api/me', { method: 'PATCH', body: { cmr: 57 } });
  assert.equal(set.status, 200);
  assert.deepEqual([set.json.user.air, set.json.user.cmr], [15920, 57]);
  const clear = await b('/api/me', { method: 'PATCH', body: { cmr: null } });
  assert.deepEqual([clear.json.user.air, clear.json.user.cmr], [15920, null]);
  assert.equal((await b('/api/me', { method: 'PATCH', body: { air: '' } })).status, 200, 'an empty field leaves the rank as it was');
  assert.equal((await b('/api/me', { method: 'PATCH', body: { air: 'abc' } })).status, 400);
});

test('the review account: one username and password that opens every state, and is not a lead', async () => {
  const r = browser();
  assert.equal((await r('/api/config')).json.auth.review, true);
  assert.equal((await r('/api/auth/review', { method: 'POST', body: { username: 'reviewer', password: 'wrong' } })).status, 401);
  const ok = await r('/api/auth/review', { method: 'POST', body: { username: ' Reviewer ', password: 'review-pw-1' } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.review, true);
  const cfg = (await r('/api/config')).json;
  const states = new Set(cfg.datasets.filter(d => d.kind === 'state').map(d => d.state));
  assert.ok(states.has('Punjab') && states.has('Gujarat') && states.has('Odisha') && states.size >= 13, "every state's cut-offs");
  const gj = cfg.datasets.find(d => d.state === 'Gujarat' && d.year === 2025);
  assert.equal((await r('/api/datasets/' + gj.id)).status, 200, "another state's rows open");
  const info = (await r('/api/regions/punjab')).json;
  assert.deepEqual([info.access, info.review], ['open', 'account']);
  assert.equal((await r('/api/me', { method: 'PATCH', body: { name: 'Review account', air: '1000', state: 'Kerala' } })).json.user.state, 'Kerala', 'switches state');
  const a = browser();
  await a('/api/admin/login', { method: 'POST', body: { password: 'test-pw' } });
  const leads = (await a('/api/admin/leads')).json;
  assert.ok(!JSON.stringify(leads).includes('review.rankround.com'), 'not listed as a lead');
});

test('2026 Round 1 cut-offs for every state with an allotment; Punjab, Andhra Pradesh and MCC Round 2 data; rank journey; stipend and bond', async () => {
  const b = browser();
  assert.equal((await b('/api/journey')).status, 401);
  assert.equal((await b('/api/auth/review', { method: 'POST', body: { username: 'reviewer', password: 'review-pw-1' } })).status, 200);
  const sets = (await b('/api/config')).json.datasets.filter(d => d.kind === 'state' && d.year === 2026);
  assert.equal(sets.length, 18, 'Bihar joined on 23 Nov, Telangana and Haryana on 29 Nov, Puducherry on 4 Dec');
  const tgc = sets.find(d => d.state === 'Telangana');
  assert.equal(tgc.seats, 1811, 'Telangana: government and management quota Phase 1 together');
  const pb = sets.find(d => d.state === 'Punjab');
  assert.deepEqual([pb.rows, pb.seats], [382, 579], 'Punjab: every ranked Round 1 seat (no NRI or ultrasonography seats)');
  const d = (await b('/api/datasets/' + pb.id)).json, col = n => d.columns.indexOf(n);
  assert.ok(d.rows.every(r => r[col('cmr_open')] <= r[col('cmr_close')] && r[col('seats')] >= 1 && r[col('rounds')] === 'R-1'));
  for (const s of sets) assert.ok(s.seats > 0 && s.label.endsWith('2026 · Round 1 allotments'), s.label);
  // Punjab and Andhra Pradesh, as printed
  const sum = rows => rows.reduce((n, r) => n + r.seats, 0);
  assert.equal((await b('/api/regions/punjab/data/merit-list-2026')).json.lists[0].rows.length, 1449);
  const pa = (await b('/api/regions/punjab/data/allotment-round-1')).json;
  assert.equal(pa.rows.length, 596);
  assert.equal(pa.rows.filter(r => r.rl === 'NRI').length, 6);
  const ap = (await b('/api/regions/andhra-pradesh/data/merit-list-2026')).json;
  assert.deepEqual(ap.lists.map(l => l.rows.length), [4167, 364, 2468]);
  assert.equal(sum((await b('/api/regions/andhra-pradesh/data/seat-matrix-round-1')).json.rows), 1947);
  const r2 = (await b('/api/regions/all-india/data/seat-matrix-round-2')).json.rows;
  assert.equal(sum(r2), 15387, 'the clear vacancies, newly added seats counted once');
  assert.equal(sum(r2.filter(r => r.source === 'Newly added')), 3468);
  // 1 Dec: MCC Round 3 seat matrix, every list as printed (clear 10,382; newly added 11, of which 2 are not in the clear list; virtual 21,095)
  const r3 = (await b('/api/regions/all-india/data/seat-matrix-round-3')).json.rows, by3 = s => sum(r3.filter(r => r.source === s));
  assert.deepEqual([by3('Clear vacancy') + by3('Newly added') - 2, by3('Newly added'), by3('Virtual vacancy')], [10382, 11, 21095]);
  // rank journey: AIR 42 took a seat in Odisha's Round 1
  const j = (await b('/api/journey')).json;
  assert.equal(j.sets.length, 44, 'with Bihar Round 1 and Chhattisgarh Round 2 (23 Nov), Odisha final Round 1 and Round 2 (28 Nov), Round 2 of Bihar, Jharkhand, West Bengal and Punjab, four Telangana and two Haryana allotments (29 Nov)');
  // 29 Nov: Round 2 allotments, each checked against its Round 1 list
  const moves = async (r, id) => { const o = {}; for (const x of (await b(`/api/regions/${r}/data/${id}`)).json.rows) o[x.move] = (o[x.move] || 0) + 1; return o; };
  assert.deepEqual(await moves('bihar', 'allotment-round-2'), { 'Fresh allotment': 189, Upgraded: 120, 'Kept Round 1 seat': 271 }, 'the revised result of 30 Nov');
  assert.equal(sum((await b('/api/regions/bihar/data/seat-matrix-round-2')).json.rows), 647);
  assert.deepEqual(await moves('jharkhand', 'allotment-round-2'), { 'Fresh allotment': 44, Upgraded: 13 });
  assert.deepEqual(await moves('west-bengal', 'allotment-round-2'), { 'Fresh allotment': 392, Upgraded: 174, 'Kept Round 1 seat (not upgraded)': 300, 'Kept Round 1 seat': 116 });
  assert.deepEqual(await moves('punjab', 'allotment-round-2'), { 'Fresh allotment': 231, Upgraded: 111, 'Kept Round 1 seat': 8 });
  // 1 Dec: Tamil Nadu Round 2, every "allotted from" seat checked against the Round 1 list
  assert.deepEqual(await moves('tamil-nadu', 'allotment-round-2'), { 'Kept Round 1 seat': 691, Upgraded: 262, 'Fresh allotment': 1092 });
  assert.deepEqual(await moves('karnataka', 'allotment-round-2'), { 'Kept Round 1 seat (reported)': 133, 'Same seat as Round 1': 526, Upgraded: 1593, 'Fresh allotment': 1280 });
  assert.deepEqual(await moves('maharashtra', 'allotment-round-2'), { 'Kept Round 1 seat (no new preferences)': 21, 'Kept Round 1 seat (no change)': 461, 'Kept Round 1 seat (retained)': 57, Upgraded: 643, 'Fresh allotment': 736, 'Same seat as Round 1': 77 });
  assert.equal(sum((await b('/api/regions/maharashtra/data/seat-matrix-round-2')).json.rows), 1880);
  assert.deepEqual(await moves('rajasthan', 'allotment-round-2'), { 'Kept Round 1 seat (did not opt for upgrade)': 190, 'Kept Round 1 seat': 446, Upgraded: 331, 'Fresh allotment': 447 });
  assert.deepEqual(await moves('gujarat', 'allotment-round-2'), { 'Kept Round 1 seat': 829, Upgraded: 848, 'Same seat as Round 1': 149, 'Fresh allotment': 664 });
  assert.equal((await moves('gujarat', 'allotment-round-1'))['Seat cancelled after Round 1 (list of 23 Nov)'], 75);
  assert.deepEqual(await moves('kerala', 'allotment-round-2'), { 'Kept first phase seat': 713, Upgraded: 172, 'Fresh allotment': 208 });
  assert.deepEqual(await moves('andhra-pradesh', 'allotment-round-2'), { 'Allotted in Phase II': 1324, 'Allotted in Phase I (kept)': 1105 });
  assert.deepEqual(await moves('himachal-pradesh', 'allotment-round-2'), { Upgraded: 61, 'Fresh allotment': 98, 'Same seat as Round 1': 5 });
  assert.equal((await b('/api/regions/himachal-pradesh/data/merit-list-round-2')).json.lists[0].rows.length, 826);
  assert.deepEqual(await moves('uttarakhand', 'allotment-round-2'), { Upgraded: 35, 'Fresh allotment': 127, 'Kept Round 1 seat': 118 });
  assert.deepEqual((await b('/api/regions/uttarakhand/data/merit-list-round-2')).json.lists.map(l => l.rows.length), [956, 10]);
  // 4 Dec (03.12 folder): Odisha admitted after Round 2, Round 3 / Round 2 seat lists, Puducherry
  assert.deepEqual(await moves('odisha', 'allotment-round-2-final'), { 'Admitted in Round 2': 220, 'Admitted in Round 1': 98, 'Admitted after the Round 1 upgrade': 17 });
  assert.equal(sum((await b('/api/regions/haryana/data/seat-matrix-round-3')).json.rows), 307);
  assert.equal(sum((await b('/api/regions/madhya-pradesh/data/seat-matrix-round-2')).json.rows), 1931);
  assert.equal(sum((await b('/api/regions/rajasthan/data/seat-matrix-round-3')).json.rows), 1591);
  assert.equal((await b('/api/regions/puducherry/data/merit-list-2026')).json.lists[0].rows.length, 1250);
  assert.equal((await b('/api/regions/puducherry/data/allotment-round-1')).json.rows.length, 278);
  assert.equal((await b('/api/regions/puducherry/data/allotment-round-1-admitted')).json.rows.length, 111);
  // 29 Nov: Telangana (KNRUHS), government and management quota, as printed; Phase 2 checked against Phase 1 by roll number
  const tm = (await b('/api/regions/telangana/data/merit-list-2026')).json.lists;
  assert.deepEqual(tm.map(l => l.rows.filter(r => r.ranks.UR).length), [3611, 1612]);
  assert.ok(tm.every(l => l.rows.filter(r => r.ranks.UR).every((r, i, a) => r.ranks.UR === i + 1 && (i === 0 || r.air >= a[i - 1].air))), 'merit numbers in NEET rank order');
  assert.equal(sum((await b('/api/regions/telangana/data/seat-matrix-round-1')).json.rows), 1908 + 977);
  assert.equal(sum((await b('/api/regions/telangana/data/seat-matrix-round-2')).json.rows), 761 + 742);
  assert.equal((await b('/api/regions/telangana/data/allotment-round-1')).json.rows.length, 1350);
  assert.equal((await b('/api/regions/telangana/data/allotment-mq-round-1')).json.rows.length, 461);
  assert.deepEqual(await moves('telangana', 'allotment-round-2'), { 'Kept Phase 1 seat': 1038, Upgraded: 243, 'Fresh allotment': 237 });
  assert.deepEqual(await moves('telangana', 'allotment-mq-round-2'), { 'Kept Phase 1 seat': 295, Upgraded: 78, 'Fresh allotment': 140 });
  assert.ok((await b('/api/regions/telangana/data/allotment-round-2')).json.rows.every(r => !('name' in r) && !('roll' in r)), 'no names or roll numbers in allotments');
  // 29 Nov: Haryana (UHSR Rohtak), as printed; Round 2 upgrades checked against the Round 1 list
  assert.equal(sum((await b('/api/regions/haryana/data/seat-matrix-round-1')).json.rows), 757);
  assert.equal(sum((await b('/api/regions/haryana/data/seat-matrix-round-2')).json.rows), 509);
  assert.equal((await b('/api/regions/haryana/data/allotment-round-1')).json.rows.length, 544);
  assert.deepEqual(await moves('haryana', 'allotment-round-2'), { 'Fresh allotment': 276, Upgraded: 30 });
  assert.ok((await b('/api/regions/haryana')).json.dates.length >= 7, 'Haryana has a guide with dates');
  // 28 Nov: Odisha Round 2, as printed (the merit list is read by OCR and checked against the Round 1 list)
  const om = (await b('/api/regions/odisha/data/merit-list-round-2')).json.lists;
  assert.deepEqual(om.map(l => l.rows.length), [1279, 324, 126, 190]);
  assert.ok(om.every(l => l.rows.every((r, i) => r.ranks.UR === i + 1 && (i === 0 || r.total <= l.rows[i - 1].total))), 'CMR in order, scores never rise');
  assert.ok(om.flatMap(l => l.rows).every(r => r.name ? r.app : !r.app), 'names only from the Round 1 list');
  const oa = (await b('/api/regions/odisha/data/allotment-round-2')).json.rows, omv = {};
  for (const r of oa) omv[r.move] = (omv[r.move] || 0) + 1;
  assert.deepEqual(omv, { 'Fresh allotment': 264, Upgraded: 97 });
  assert.ok(oa.every(r => r.air && r.cand), 'every Round 2 allottee is on the Round 2 merit list');
  const os2 = (await b('/api/regions/odisha/data/seat-matrix-round-2')).json.rows;
  assert.equal(sum(os2.filter(r => r.source === 'Newly added')), 159);
  assert.equal(sum(os2), 431);
  assert.equal((await b('/api/regions/odisha/data/allotment-round-1-final')).json.rows.length, 209);
  assert.ok(['West Bengal', 'Jharkhand'].every(r => j.regions.includes(r)), 'Round 2 lists of West Bengal and Jharkhand show eligibility');
  // 23 Nov: each new list as printed
  const bs = (await b('/api/regions/bihar/data/seat-matrix-round-1')).json.rows, ba = (await b('/api/regions/bihar/data/allotment-round-1')).json.rows;
  assert.equal(sum(bs), 1148, '386 + 5 + 5 + 41 + 63 government, 648 private');
  assert.equal(ba.length, 765);
  const cg = (await b('/api/regions/chhattisgarh/data/allotment-round-2')).json.rows, mv = {};
  for (const r of cg) mv[r.move] = (mv[r.move] || 0) + 1;
  assert.deepEqual(mv, { 'Fresh allotment': 175, Upgraded: 40, 'Kept Round 1 seat': 84 });
  assert.ok(cg.filter(r => r.move === 'Upgraded').every(r => r.was), 'an upgrade names the Round 1 seat');
  assert.equal(sum((await b('/api/regions/chhattisgarh/data/seat-matrix-round-2')).json.rows), 460);
  assert.equal((await b('/api/regions/chhattisgarh/data/merit-list-round-2')).json.lists[0].rows.length, 793);
  assert.equal((await b('/api/regions/jharkhand/data/merit-list-round-2')).json.lists[0].rows.length, 346);
  assert.equal(sum((await b('/api/regions/jharkhand/data/seat-matrix-round-2')).json.rows), 68);
  assert.equal(sum((await b('/api/regions/tamil-nadu/data/seat-matrix-round-2')).json.rows), 731);
  assert.equal(sum((await b('/api/regions/west-bengal/data/seat-matrix-round-2')).json.rows), 1026);
  const wb = (await b('/api/regions/west-bengal/data/merit-list-round-2')).json.lists[0].rows;
  assert.equal(wb.length, 2282);
  assert.ok(wb.every(r => !r.name), 'names read by OCR are not published');
  const bi = (await b('/api/regions/bihar')).json;
  assert.ok(bi.guides[0].links.some(l => l.merit && /bceceboard/.test(l.href)), 'Bihar rank card link');
  const row = j.rows.find(x => x[0] === 42);
  assert.ok(row[1].some(s => j.sets[s[0]].region === 'Odisha'), 'AIR 42: Odisha seat');
  assert.ok(j.rows.every((x, i) => i === 0 || x[0] > j.rows[i - 1][0]), 'one row per rank, in order');
  // 22 Nov: eligibility from the state merit lists (rank and state only, never a name)
  assert.ok(j.rows.filter(x => x[2]?.length > 1).length > 1000, 'many ranks are on two or more state merit lists');
  assert.ok(j.rows.some(x => !x[1].length && x[2]?.length), 'a rank on a merit list with no seat yet is listed');
  assert.ok(!/"name"|"roll"/.test(JSON.stringify(j)), 'no names or roll numbers');
  assert.ok(!j.regions.includes('All India'));
  // 19 Nov: Round 2 merit lists, Round 2 seat matrices, Himachal Pradesh, as printed
  const gj2 = (await b('/api/regions/gujarat/data/merit-list-round-2')).json;
  assert.deepEqual(gj2.lists.map(l => l.rows.length), [6181, 11]);
  const kl2 = (await b('/api/regions/kerala/data/merit-list-round-2')).json;
  assert.deepEqual(kl2.lists.map(l => l.rows.length), [38, 4, 6, 13, 28, 2, 6], 'with the IMSQ list (20 Nov folder)');
  assert.equal(sum((await b('/api/regions/karnataka/data/seat-matrix-round-2')).json.rows), 867);
  assert.equal(sum((await b('/api/regions/rajasthan/data/seat-matrix-round-2')).json.rows), 1927);
  assert.equal(sum((await b('/api/regions/himachal-pradesh/data/seat-matrix-round-1')).json.rows), 234);
  assert.equal((await b('/api/regions/himachal-pradesh/data/allotment-round-1')).json.rows.length, 168);
  assert.equal((await b('/api/regions/himachal-pradesh/data/merit-list-2026')).json.lists[0].rows.length, 795);
  const reg = (await b('/api/regions/gujarat')).json;
  assert.deepEqual(reg.data.filter(x => x.kind === 'merit').map(x => x.round || 'Round 1'), ['Round 1', 'Round 2']);
  assert.ok((await b('/api/regions/punjab')).json.dates.length >= 8, 'Punjab has a guide with dates');
  // 20 Nov: MCC Round 2 result, with each seat's status; the allotment analysis page
  const m2 = (await b('/api/regions/all-india/data/allotment-round-2')).json;
  assert.equal(m2.rows.length, 31082, 'with the 1,790 frozen Round 1 seats (22 Nov)');
  const st = {}; for (const r of m2.rows) { const k = m2.status[r[8]] + (r[9] != null ? ' ' + m2.move[r[9]] : ''); st[k] = (st[k] || 0) + 1; }
  assert.deepEqual(st, { 'Float Retained': 8585, 'Float Upgraded': 9650, 'Fresh allotment': 11057, Freeze: 1790 }, 'Fresh allotment, Freeze and Float');
  assert.ok(m2.rows.every((r, i) => i === 0 || r[0] > m2.rows[i - 1][0]), 'one seat per rank, in order');
  assert.ok(m2.rows.every(r => m2.state[r[2]]), 'every seat has its college state');
  assert.ok(j.sets.some(x => x.region === 'All India' && x.round === 'Round 2'), 'the journey joins Round 2');
  assert.equal((await b('/analysis')).status, 200);
  // stipend and bond, for everyone
  const bonds = (await browser()('/api/guides')).json.bonds;
  assert.equal(bonds.rows.length, 28);
  assert.equal(bonds.rows.find(r => r.state === 'Uttarakhand').penalty, '₹2.5 crore');
  assert.equal(bonds.rows.find(r => r.state === 'Andhra Pradesh').check, 'differs');
  for (const p of ['/journey', '/bonds', '/review']) assert.equal((await b(p)).status, 200, p);
});
