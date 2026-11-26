import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfig, renderTable } from './resolve-config.mjs';
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaults = { env: 'https://staging.cloud.prophecy.io', team: 'own', browser: { local: 'chrome', jenkins: 'headless' } };

test('user beats ticket beats default', () => {
  const r = resolveConfig({
    user: { project: 'https://staging.cloud.prophecy.io/metadata/ide/100771' },
    ticket: { project: 'https://staging.cloud.prophecy.io/metadata/ide/99999', provider: 'snowflake' },
    defaults, host: 'local',
  });
  assert.equal(r.fields.project.source, 'you');
  assert.match(r.fields.project.conflict.value, /99999$/);
  assert.equal(r.fields.provider.source, 'ticket');
  assert.equal(r.fields.env.source, 'you');
});

test('host mismatch flagged', () => {
  const r = resolveConfig({
    user: { project: 'https://uitesting.prophecy.io/metadata/ide/1' },
    ticket: { env: 'https://staging.cloud.prophecy.io' },
    defaults, host: 'local',
  });
  assert.equal(r.fields.env.value, 'https://uitesting.prophecy.io');
  assert.equal(r.fields.env.source, 'you');
  assert.equal(r.fields.env.conflict.source, 'ticket');
});

test('jenkins browser is headless, local is chrome', () => {
  assert.equal(resolveConfig({ user: {}, ticket: {}, defaults, host: 'jenkins' }).fields.browser.value, 'headless');
  assert.equal(resolveConfig({ user: {}, ticket: {}, defaults, host: 'local' }).fields.browser.value, 'chrome');
});

test('renderTable prints one row per field with source and existence', () => {
  const r = resolveConfig({ user: {}, ticket: {}, defaults, host: 'local' });
  const t = renderTable(r, { project: 'will_create', fabric: 'exists' });
  assert.match(t, /^Project\s+\S+\s+WILL CREATE\s+default$/m);
  assert.match(t, /^Fabric\s+\S+\s+exists\s+default$/m);
  assert.equal(t.split('\n').length, 9);
});

test('conflict suffix and defaults absent', () => {
  const r = resolveConfig({ user: { team: 'a' }, ticket: { team: 'b' }, defaults: {}, host: 'local' });
  assert.match(renderTable(r, {}), /^Team\s+a\s+unchecked\s+you \(≠ ticket: b\)$/m);
  assert.equal(r.fields.version.value, null);
});

test('parseDefaults reads shipped defaults.yaml', async () => {
  const { parseDefaults } = await import('./resolve-config.mjs');
  const { readFileSync } = await import('node:fs');
  const d = parseDefaults(readFileSync(new URL('../defaults.yaml', import.meta.url), 'utf8'));
  assert.equal(d.env, 'https://staging.cloud.prophecy.io');
  assert.equal(d.browser.jenkins, 'headless');
  assert.equal(d.fabric.snowflake, null);
  assert.equal(d.models.report, 'haiku');
});

test('MISSING and unchecked labels; unknown existence throws', () => {
  const r = resolveConfig({ user: {}, ticket: {}, defaults, host: 'local' });
  const t = renderTable(r, { fabric: 'missing' });
  assert.match(t, /^Fabric\s+—\s+MISSING\s+default$/m);
  assert.match(t, /^Team\s+own\s+unchecked\s+default$/m);
  assert.throws(() => renderTable(r, { fabric: 'bogus' }), /unknown existence/);
});

test('ticket-derived env carries ticket source; no conflict against default', () => {
  const r = resolveConfig({ user: {}, ticket: { project: 'https://uitesting.prophecy.io/x/5' }, defaults, host: 'local' });
  assert.equal(r.fields.env.value, 'https://uitesting.prophecy.io');
  assert.equal(r.fields.env.source, 'ticket');
  assert.equal(r.fields.env.conflict, undefined);
});

test('fabric default looked up by provider', () => {
  const d = { ...defaults, fabric: { snowflake: 'sf_default', bigquery: null } };
  assert.equal(resolveConfig({ user: {}, ticket: { provider: 'snowflake' }, defaults: d, host: 'local' }).fields.fabric.value, 'sf_default');
  assert.equal(resolveConfig({ user: {}, ticket: { provider: 'bigquery' }, defaults: d, host: 'local' }).fields.fabric.value, null);
});

test('CLI prints resolved + table; bad flags exit 2', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rc-'));
  const u = join(dir, 'u.json'); const t = join(dir, 't.json');
  writeFileSync(u, JSON.stringify({ team: 'qa' })); writeFileSync(t, JSON.stringify({ provider: 'snowflake' }));
  const mod = new URL('./resolve-config.mjs', import.meta.url).pathname;
  const ok = spawnSync('node', [mod, '--user', u, '--ticket', t, '--host', 'jenkins']);
  assert.equal(ok.status, 0);
  const out = JSON.parse(ok.stdout);
  assert.equal(out.resolved.fields.browser.value, 'headless');
  assert.match(out.table, /^Team\s+qa\s+unchecked\s+you$/m);
  const bad = spawnSync('node', [mod, '--user']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr.toString(), /usage/);
});

// L5: values preflight picks (default fabric, personal team name) reach the table
test('picked fills a null default, keeps source default, renders "(picked)"', () => {
  const r = resolveConfig({ user: {}, ticket: { provider: 'snowflake' }, defaults, picked: { fabric: { value: 'sf_fab', rule: 'personal team' }, team: 'alice_team' } });
  assert.deepEqual(r.fields.fabric, { value: 'sf_fab', source: 'default', picked: true, pick_rule: 'personal team' });
  assert.deepEqual(r.fields.team, { value: 'alice_team', source: 'default', picked: true, pick_rule: null });
  const t = renderTable(r, { fabric: 'exists' });
  assert.match(t, /^Fabric\s+sf_fab \(picked\)\s+exists\s+default$/m);
  assert.match(t, /^Team\s+alice_team \(picked\)\s+unchecked\s+default$/m);
});
test('picked never overrides a value from you or the ticket', () => {
  const r = resolveConfig({ user: { team: 'qa_team' }, ticket: { fabric: 'tf' }, defaults, picked: { team: 'alice_team', fabric: 'other' } });
  assert.deepEqual(r.fields.team, { value: 'qa_team', source: 'you' });
  assert.deepEqual(r.fields.fabric, { value: 'tf', source: 'ticket' });
});
test('CLI --picked accepts a file', () => {
  const d = mkdtempSync(join(tmpdir(), 'rc-'));
  writeFileSync(join(d, 'u.json'), '{}');
  writeFileSync(join(d, 't.json'), '{"provider":"bigquery"}');
  writeFileSync(join(d, 'p.json'), '{"fabric":{"value":"bq_fab","rule":"personal team"}}');
  const cli = join(dirname(fileURLToPath(import.meta.url)), 'resolve-config.mjs');
  const r = spawnSync('node', [cli, '--user', join(d, 'u.json'), '--ticket', join(d, 't.json'), '--picked', join(d, 'p.json')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(JSON.parse(r.stdout).table, /Fabric\s+bq_fab \(picked\)/);
});
