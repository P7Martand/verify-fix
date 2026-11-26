import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateDecision } from './gate.mjs';

const f = (value, source, extra = {}) => ({ value, source, ...extra });
const base = () => ({
  fields: {
    env: f('https://staging.cloud.prophecy.io', 'ticket'), login: f('user@example.test', 'you'),
    team: f('own', 'ticket'), provider: f('snowflake', 'ticket'), fabric: f('sf_fabric', 'ticket'),
    project: f('100771', 'you'), pipeline: f('vf_pipe', 'you'), version: f('4.2.14', 'ticket'),
    browser: f('chrome', 'default'), mode: f(null, 'default'), testplan: f(null, 'default'),
  },
  host: 'local',
});
const allExist = () => ({ provider: 'exists', env: 'exists', login: 'exists', team: 'exists', fabric: 'exists', project: 'exists', pipeline: 'exists' });

test('all from you/ticket and all exist -> proceed, no question', () => {
  const d = gateDecision(base(), allExist(), 'local');
  assert.equal(d.action, 'proceed');
  assert.deepEqual(d.reasons, []);
});
test('browser/mode/testplan defaults never ask', () => {
  assert.equal(gateDecision(base(), allExist(), 'local').action, 'proceed');
});
test('missing on a you field -> stop (local)', () => {
  const e = { ...allExist(), project: 'missing' };
  const d = gateDecision(base(), e, 'local');
  assert.equal(d.action, 'stop');
  assert.match(d.reasons.join('\n'), /project/i);
});
test('missing on a ticket field -> stop (local)', () => {
  const d = gateDecision(base(), { ...allExist(), fabric: 'missing' }, 'local');
  assert.equal(d.action, 'stop');
});
test('missing on you/ticket field -> block (jenkins)', () => {
  const d = gateDecision(base(), { ...allExist(), fabric: 'missing' }, 'jenkins');
  assert.equal(d.action, 'block');
});
test('login missing -> stop with sign-in instruction', () => {
  const d = gateDecision(base(), { ...allExist(), login: 'missing' }, 'local');
  assert.equal(d.action, 'stop');
  assert.match(d.reasons.join('\n'), /sign in to https:\/\/staging\.cloud\.prophecy\.io in Chrome, then say continue/);
});
test('default-sourced field -> ask (local)', () => {
  const r = base(); r.fields.fabric = f('sf_default', 'default');
  const d = gateDecision(r, allExist(), 'local');
  assert.equal(d.action, 'ask');
  assert.match(d.reasons.join('\n'), /fabric/i);
});
test('default-sourced field -> proceed with reasons (jenkins)', () => {
  const r = base(); r.fields.fabric = f('sf_default', 'default');
  const d = gateDecision(r, allExist(), 'jenkins');
  assert.equal(d.action, 'proceed');
  assert.match(d.reasons.join('\n'), /fabric/i);
});
test('will_create -> ask (local), proceed with reasons (jenkins)', () => {
  const e = { ...allExist(), pipeline: 'will_create' };
  assert.equal(gateDecision(base(), e, 'local').action, 'ask');
  const j = gateDecision(base(), e, 'jenkins');
  assert.equal(j.action, 'proceed');
  assert.match(j.reasons.join('\n'), /pipeline/i);
});
test('will_create on a null-valued default pipeline -> ask', () => {
  const r = base(); r.fields.pipeline = f(null, 'default');
  assert.equal(gateDecision(r, { ...allExist(), pipeline: 'will_create' }, 'local').action, 'ask');
});
test('null-valued default field without existence is not a question', () => {
  const r = base(); r.fields.pipeline = f(null, 'default'); r.fields.version = f(null, 'default');
  const e = allExist(); delete e.pipeline;
  assert.equal(gateDecision(r, e, 'local').action, 'proceed');
});
test('missing beats ask', () => {
  const r = base(); r.fields.fabric = f('sf_default', 'default');
  const d = gateDecision(r, { ...allExist(), project: 'missing' }, 'local');
  assert.equal(d.action, 'stop');
});
test('missing on a default field -> ask local, block jenkins', () => {
  const r = base(); r.fields.fabric = f('sf_default', 'default');
  const e = { ...allExist(), fabric: 'missing' };
  assert.equal(gateDecision(r, e, 'local').action, 'ask');
  assert.equal(gateDecision(r, e, 'jenkins').action, 'block');
});
test('conflict adds a reason and forces at least ask (local)', () => {
  const r = base(); r.fields.project = f('100771', 'you', { conflict: { source: 'ticket', value: '99999' } });
  const d = gateDecision(r, allExist(), 'local');
  assert.equal(d.action, 'ask');
  assert.match(d.reasons.join('\n'), /99999/);
});
test('conflict on jenkins -> proceed with reason', () => {
  const r = base(); r.fields.project = f('100771', 'you', { conflict: { source: 'ticket', value: '99999' } });
  const d = gateDecision(r, allExist(), 'jenkins');
  assert.equal(d.action, 'proceed');
  assert.match(d.reasons.join('\n'), /99999/);
});
test('conflict does not downgrade a stop', () => {
  const r = base(); r.fields.project = f('100771', 'you', { conflict: { source: 'ticket', value: '99999' } });
  assert.equal(gateDecision(r, { ...allExist(), project: 'missing' }, 'local').action, 'stop');
});
test('unchecked checkable field -> ask (local)', () => {
  const e = allExist(); e.fabric = 'unchecked';
  const d = gateDecision(base(), e, 'local');
  assert.equal(d.action, 'ask');
  assert.match(d.reasons.join('\n'), /fabric.*unchecked/i);
});
test('absent existence entry counts as unchecked', () => {
  const e = allExist(); delete e.project;
  assert.equal(gateDecision(base(), e, 'local').action, 'ask');
});
test('unchecked -> proceed with reason (jenkins)', () => {
  const e = allExist(); e.fabric = 'unchecked';
  const d = gateDecision(base(), e, 'jenkins');
  assert.equal(d.action, 'proceed');
  assert.match(d.reasons.join('\n'), /fabric/i);
});
test('existence of mode/testplan is ignored (browser/version are checked since L7)', () => {
  const e = { ...allExist(), mode: 'will_create', testplan: 'missing' };
  assert.equal(gateDecision(base(), e, 'local').action, 'proceed');
});
test('version default counts toward ask', () => {
  const r = base(); r.fields.version = f('4.2.14', 'default');
  assert.equal(gateDecision(r, allExist(), 'local').action, 'ask');
});
test('connection treated like fabric: missing -> stop with fabric source', () => {
  const d = gateDecision(base(), { ...allExist(), connection: 'missing' }, 'local');
  assert.equal(d.action, 'stop');
  assert.match(d.reasons.join('\n'), /connection/i);
});
test('connection exists -> proceed', () => {
  assert.equal(gateDecision(base(), { ...allExist(), connection: 'exists' }, 'local').action, 'proceed');
});
for (const bad of ['Missing', 'does_not_exist', true, null, 1, {}, 'EXISTS']) {
  test(`invalid existence value ${JSON.stringify(bad)} throws`, () => {
    assert.throws(() => gateDecision(base(), { ...allExist(), fabric: bad }, 'local'), /invalid existence value for fabric/);
  });
}
test('invalid existence value on an exempt key also throws', () => {
  assert.throws(() => gateDecision(base(), { ...allExist(), browser: 'Missing' }, 'local'), /invalid existence value for browser/);
});
test('unknown source throws', () => {
  const r = base(); r.fields.fabric = f('x', 'memory');
  assert.throws(() => gateDecision(r, allExist(), 'local'), /invalid source for fabric/);
});
test('provider missing from ticket -> stop local / block jenkins', () => {
  const e = { ...allExist(), provider: 'missing' };
  assert.equal(gateDecision(base(), e, 'local').action, 'stop');
  assert.equal(gateDecision(base(), e, 'jenkins').action, 'block');
});
test('provider unchecked -> ask local, proceed jenkins', () => {
  const e = { ...allExist(), provider: 'unchecked' };
  assert.equal(gateDecision(base(), e, 'local').action, 'ask');
  assert.equal(gateDecision(base(), e, 'jenkins').action, 'proceed');
});
test('provider unknown -> ask local, block jenkins, reason', () => {
  const r = base(); r.fields.provider = f('unknown', 'ticket');
  const l = gateDecision(r, allExist(), 'local');
  assert.equal(l.action, 'ask');
  assert.match(l.reasons.join('\n'), /provider unknown/);
  const j = gateDecision(r, allExist(), 'jenkins');
  assert.equal(j.action, 'block');
  assert.match(j.reasons.join('\n'), /provider unknown/);
});
test('provider unknown does not downgrade a stop', () => {
  const r = base(); r.fields.provider = f('unknown', 'ticket');
  assert.equal(gateDecision(r, { ...allExist(), project: 'missing' }, 'local').action, 'stop');
});
test('rejects unknown host', () => {
  assert.throws(() => gateDecision(base(), allExist(), 'cloud'), /host/);
});

const HERE = dirname(fileURLToPath(import.meta.url));
const run = (...a) => spawnSync('node', [join(HERE, 'gate.mjs'), ...a], { encoding: 'utf8' });
test('CLI prints decision JSON', () => {
  const d = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(d, 'r.json'), JSON.stringify(base()));
  writeFileSync(join(d, 'e.json'), JSON.stringify({ ...allExist(), pipeline: 'will_create' }));
  const r = run('--resolved', join(d, 'r.json'), '--existence', join(d, 'e.json'), '--host', 'local');
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).action, 'ask');
});
test('CLI accepts resolve-config output as --resolved', () => {
  const d = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(d, 'r.json'), JSON.stringify({ resolved: base(), table: 'x' }));
  writeFileSync(join(d, 'e.json'), JSON.stringify(allExist()));
  const r = run('--resolved', join(d, 'r.json'), '--existence', join(d, 'e.json'), '--host', 'jenkins');
  assert.equal(JSON.parse(r.stdout).action, 'proceed');
});
test('CLI bad flag -> usage, exit 2', () => {
  const r = run('--bogus', 'x');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: gate\.mjs/);
});
test('CLI missing --resolved -> usage, exit 2', () => {
  const r = run('--host', 'local');
  assert.equal(r.status, 2);
});
test('CLI invalid existence value -> message, exit 2, no stack', () => {
  const d = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(d, 'r.json'), JSON.stringify(base()));
  writeFileSync(join(d, 'e.json'), JSON.stringify({ ...allExist(), fabric: 'Missing' }));
  const r = run('--resolved', join(d, 'r.json'), '--existence', join(d, 'e.json'));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /invalid existence value for fabric/);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});
test('CLI invalid host inside resolved file -> exit 2, no stack', () => {
  const d = mkdtempSync(join(tmpdir(), 'gate-'));
  writeFileSync(join(d, 'r.json'), JSON.stringify({ ...base(), host: 'cloud' }));
  const r = run('--resolved', join(d, 'r.json'));
  assert.equal(r.status, 2);
  assert.doesNotMatch(r.stderr, /\n\s+at /);
});
test('CLI bad host -> exit 2', () => {
  const r = run('--resolved', 'a', '--existence', 'b', '--host', 'cloud');
  assert.equal(r.status, 2);
});

// L5: a picked default asks like any other default, with its own reason
test('picked default -> ask "fabric: <value> was picked by default"', () => {
  const r = base();
  r.fields.fabric = f('sf_fab', 'default', { picked: true, pick_rule: null });
  const d = gateDecision(r, allExist(), 'local');
  assert.equal(d.action, 'ask');
  assert.deepEqual(d.reasons, ['fabric: sf_fab was picked by default']);
  r.fields.fabric.pick_rule = 'personal team';
  assert.deepEqual(gateDecision(r, allExist(), 'local').reasons, ['fabric: sf_fab was picked by default (personal team)']);
  assert.equal(gateDecision(r, allExist(), 'jenkins').action, 'proceed');
});
// L7: version + browser existence
test('version missing -> stop locally / block on Jenkins: fix not deployed', () => {
  const ex = { ...allExist(), version: 'missing', browser: 'exists' };
  assert.deepEqual(gateDecision(base(), ex, 'local'), { action: 'stop', reasons: ['fix not deployed: version 4.2.14 is not on the env'] });
  assert.equal(gateDecision(base(), ex, 'jenkins').action, 'block');
});
test('version + browser exists -> proceed; absent keys keep the old behaviour', () => {
  assert.equal(gateDecision(base(), { ...allExist(), version: 'exists', browser: 'exists' }, 'local').action, 'proceed');
  assert.equal(gateDecision(base(), allExist(), 'local').action, 'proceed');
});
test('version unchecked -> ask; browser missing -> ask locally (connect Chrome), block on Jenkins', () => {
  assert.deepEqual(gateDecision(base(), { ...allExist(), version: 'unchecked' }, 'local').reasons, ['version 4.2.14 is unchecked (existence not verified)']);
  const d = gateDecision(base(), { ...allExist(), browser: 'missing' }, 'local');
  assert.equal(d.action, 'ask');
  assert.deepEqual(d.reasons, ['browser chrome is not connected: connect Chrome, or run headless']);
  assert.equal(gateDecision(base(), { ...allExist(), browser: 'missing' }, 'jenkins').action, 'block');
});

// M7: a null-valued key whose existence is unchecked or will_create is a reason (dry run: fabric/project/pipeline).
test('null value + unchecked is a reason: ask locally, listed on Jenkins', () => {
  const r = base();
  for (const k of ['fabric', 'project', 'pipeline']) r.fields[k] = f(null, 'default');
  const ex = { ...allExist(), fabric: 'unchecked', project: 'unchecked', pipeline: 'will_create' };
  const d = gateDecision(r, ex, 'local');
  assert.equal(d.action, 'ask');
  assert.ok(d.reasons.includes('fabric not set and unchecked'), d.reasons.join('|'));
  assert.ok(d.reasons.includes('project not set and unchecked'), d.reasons.join('|'));
  assert.ok(d.reasons.includes('pipeline not set will be created'), d.reasons.join('|'));
  const j = gateDecision(r, ex, 'jenkins');
  assert.equal(j.action, 'proceed');
  assert.ok(j.reasons.includes('fabric not set and unchecked'));
});
test('null value with no existence entry or exists adds no new reason', () => {
  const r = base(); r.fields.fabric = f(null, 'default');
  const ex = allExist(); delete ex.fabric;
  assert.ok(!gateDecision(r, ex, 'local').reasons.some((x) => /fabric/.test(x)));
});

// I6: a missing / empty provider is exactly like `unknown`
test('I6: provider null, empty or absent -> local ask / jenkins block, reason provider unknown', () => {
  const base = (prov) => {
    const fields = { env: { value: 'https://e.example.test', source: 'you' }, login: { value: 'user@example.test', source: 'you' } };
    if (prov !== 'absent') fields.provider = { value: prov, source: 'default' };
    return { fields };
  };
  const ex = { env: 'exists', login: 'exists' };
  for (const p of [null, '', 'absent']) {
    const l = gateDecision(base(p), ex, 'local');
    assert.equal(l.action, 'ask', String(p));
    assert.ok(l.reasons.includes('provider unknown'), JSON.stringify(l));
    const j = gateDecision(base(p), ex, 'jenkins');
    assert.equal(j.action, 'block', String(p));
    assert.ok(j.reasons.includes('provider unknown'));
  }
});
