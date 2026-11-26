import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { detectProvider, verdictQualifier, canonicalProvider } from './provider.mjs';

const t = (ticketText, extra = {}) => detectProvider({ ticketText, ...extra });

for (const [text, want] of [
  ['Run on Prophecy In Memory fabric', 'prophecy_in_memory'],
  ['runs on the In Memory fabric', 'prophecy_in_memory'],
  ['Prophecy In-Memory warehouse', 'prophecy_in_memory'],
  ['the In-Memory SQL engine', 'prophecy_in_memory'],
  ['ProphecyInMemory project', 'prophecy_in_memory'],
  ['fails on DuckDB', 'prophecy_in_memory'],
  ['Prophecy managed SQL warehouse', 'prophecy_in_memory'],
  ['SF connection broken', 'snowflake'],
  ['on snowflake', 'snowflake'],
  ['DBX pipeline', 'databricks'],
  ['Databricks run', 'databricks'],
  ['unity catalog tables', 'databricks'],
  ['BQ job', 'bigquery'],
  ['BigQuery dataset', 'bigquery'],
]) test(`alias: ${text}`, () => {
  const r = t(text);
  assert.equal(r.provider, want);
  assert.equal(r.source, 'ticket');
});

test('SF and BQ and DBX are whole upper-case tokens only', () => {
  assert.equal(t('bank transfer of sf data, bq_table, dbx lower').provider, 'unknown');
  assert.equal(t('transfer failed').provider, 'unknown');
  assert.equal(t('bq_table rename').provider, 'unknown');
});

test('Prophecy Managed (Spark) is not a SQL provider', () => {
  assert.equal(t('Prophecy Managed (Spark) fabric').provider, 'unknown');
});

test('bare in-memory is not a provider', () => {
  assert.equal(t('Spark caches the dataframe in memory before the join on Databricks').provider, 'databricks');
  assert.equal(t('kept in-memory for speed').provider, 'unknown');
  assert.equal(t('uses in-memory warehouse').provider, 'unknown');
});

test('ticket-text Prophecy Managed needs a qualifier', () => {
  assert.equal(t('Prophecy Managed fabric').provider, 'unknown');
  assert.equal(t('Prophecy managed SQL').provider, 'prophecy_in_memory');
  assert.equal(t('Prophecy Managed warehouse').provider, 'prophecy_in_memory');
  assert.equal(t('Prophecy Managed on Databricks').provider, 'databricks');
});

test('user/projectMeta values are case-folded and normalised', () => {
  for (const [v, want] of [['sf', 'snowflake'], ['dbx', 'databricks'], ['bq', 'bigquery'], ['Snowflake', 'snowflake'],
    ['DATABRICKS', 'databricks'], ['duckdb', 'prophecy_in_memory'], ['prophecy in memory', 'prophecy_in_memory'],
    ['ProphecyInMemory', 'prophecy_in_memory'], ['prophecy_in_memory', 'prophecy_in_memory']]) {
    assert.equal(detectProvider({ user: { provider: v } }).provider, want, `user ${v}`);
    assert.equal(detectProvider({ projectMeta: { providerType: v } }).provider, want, `pm ${v}`);
  }
});

test('unrecognised projectMeta.providerType -> unknown, no fallthrough', () => {
  const r = t('on snowflake', { projectMeta: { providerType: 'Oracle' } });
  assert.equal(r.provider, 'unknown');
  assert.equal(r.basis, 'unrecognised project provider: Oracle');
});

test('connectors are not providers', () => {
  assert.equal(t('read from S3 and SFTP').provider, 'unknown');
  assert.equal(t('S3 source into snowflake target').provider, 'snowflake');
});

test('projectMeta beats ticket text; user beats both', () => {
  const pm = { providerType: 'Databricks' };
  const r = t('on snowflake', { projectMeta: pm });
  assert.equal(r.provider, 'databricks');
  assert.equal(r.source, 'projectMeta');
  const u = t('on snowflake', { projectMeta: pm, user: { provider: 'bigquery' } });
  assert.equal(u.provider, 'bigquery');
  assert.equal(u.source, 'user');
});

test('user provider unrecognized -> unknown, no fallthrough', () => {
  const r = t('on snowflake', { user: { provider: 'oracle' } });
  assert.equal(r.provider, 'unknown');
  assert.match(r.basis, /oracle/);
});

test('two providers in ticket, no project -> unknown listing both', () => {
  const r = t('works on snowflake but fails on databricks');
  assert.equal(r.provider, 'unknown');
  assert.match(r.basis, /snowflake/);
  assert.match(r.basis, /databricks/);
});

test('nothing found -> unknown, never a default', () => {
  const r = t('button misaligned');
  assert.equal(r.provider, 'unknown');
  assert.equal(r.source, 'none');
  assert.equal(detectProvider({}).provider, 'unknown');
});

test('asana fields outrank ticket text but not projectMeta/user', () => {
  const f = { sqlProvider: 'Snowflake', sparkProvider: 'None / NA' };
  assert.equal(t('mentions databricks', { fields: f }).provider, 'snowflake');
  assert.equal(t('mentions databricks', { fields: f }).source, 'fields');
  assert.equal(t('x', { fields: f, projectMeta: { providerType: 'bigquery' } }).provider, 'bigquery');
  assert.equal(t('x', { fields: f, user: { provider: 'databricks' } }).provider, 'databricks');
});

test('None / NA and empty fields count as nothing', () => {
  const r = t('on bigquery', { fields: { sqlProvider: 'None / NA', sparkProvider: '' } });
  assert.equal(r.provider, 'bigquery');
  assert.equal(r.source, 'ticket');
  assert.equal(t('x', { fields: { sqlProvider: 'N/A', sparkProvider: null } }).provider, 'unknown');
});

test('conflicting fields -> unknown', () => {
  const r = t('', { fields: { sqlProvider: 'Snowflake', sparkProvider: 'Databricks' } });
  assert.equal(r.provider, 'unknown');
  assert.match(r.basis, /snowflake/);
});

test('sparkProvider Prophecy Managed is not in-memory', () => {
  assert.equal(t('x', { fields: { sparkProvider: 'Prophecy Managed' } }).provider, 'unknown');
});

test('prFiles hint only when ticket gives nothing and unambiguous', () => {
  const r = t('misc', { prFiles: ['automate/connectors/snowflake/a.go'] });
  assert.equal(r.provider, 'snowflake');
  assert.equal(r.source, 'prFiles');
  assert.equal(t('misc', { prFiles: ['a/snowflake/x', 'b/bigquery/y'] }).provider, 'unknown');
  assert.equal(t('on databricks', { prFiles: ['a/snowflake/x'] }).provider, 'databricks');
});

test('verdictQualifier', () => {
  assert.equal(verdictQualifier('snowflake', 'snowflake'), '');
  assert.equal(verdictQualifier('snowflake', 'databricks'), 'different provider: databricks');
  assert.equal(verdictQualifier('unknown', 'databricks'), '');
  assert.equal(verdictQualifier('snowflake', ''), 'different provider: unknown');
  // m2: case-insensitive through the normaliser
  assert.equal(verdictQualifier('Snowflake', 'SNOWFLAKE'), '');
  assert.equal(verdictQualifier('DBX', 'databricks'), '');
  assert.equal(verdictQualifier('Databricks', 'BigQuery'), 'different provider: bigquery');
  assert.deepEqual(['Databricks', 'unknown', 'UNKNOWN', '', 'oracle'].map(canonicalProvider), ['databricks', 'unknown', 'unknown', 'unknown', null]);
});

const here = dirname(fileURLToPath(import.meta.url));
const cli = (args) => spawnSync('node', [join(here, 'provider.mjs'), ...args], { encoding: 'utf8' });

test('CLI prints result from file and inline json; bad flag exits 2', () => {
  const d = mkdtempSync(join(tmpdir(), 'prov-'));
  const f = join(d, 'in.json');
  writeFileSync(f, JSON.stringify({ ticketText: 'on BQ' }));
  assert.equal(JSON.parse(cli(['--input', f]).stdout).provider, 'bigquery');
  assert.equal(JSON.parse(cli(['--input', '{"ticketText":"DuckDB"}']).stdout).provider, 'prophecy_in_memory');
  const bad = cli(['--bogus', 'x']);
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/i);
  assert.equal(cli([]).status, 2);
});
