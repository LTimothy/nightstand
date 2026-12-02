import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { learnSuggestions, parseLine, type Line } from './learn.js';
import { nightOf, rhythmOf } from './rhythmsTestData.js';

// The first 3.7.0 builds' reader, kept as text and transpiled here, so it never builds into dist.
const FIXTURE = new URL('../../../../fixtures/compat/notes-3.7.0-pre/notesReader.ts.txt', import.meta.url);
const folder = mkdtempSync(path.join(tmpdir(), 'nightstand-notes-reader-'));
type OlderReader = { parseLine: (text: string) => object | null; isJsonObject: (text: string) => boolean };
let older: OlderReader;

before(async () => {
  const source = readFileSync(FIXTURE, 'utf8').replaceAll("from 'zod'", `from '${import.meta.resolve('zod')}'`);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  const file = path.join(folder, 'notesReader.mjs');
  writeFileSync(file, outputText);
  older = await import(pathToFileURL(file).href) as OlderReader;
});
after(() => rmSync(folder, { recursive: true, force: true }));

const set = {
  v: 1, kind: 'set', at: '2026-10-11T03:00:00.000Z', side: 'right', rhythmId: 'off-days', planKey: '3f9a1c2b7e44', date: '2026-10-10',
  targetF: 79, reason: 'step',
};

describe('the notes file under the first 3.7.0 builds', () => {
  it('skips a set line this build reads', () => {
    assert.ok(parseLine(JSON.stringify(set)), 'this build reads set');
    assert.equal(older.parseLine(JSON.stringify(set)), null, 'the older reader skips set');
  });

  it('keeps the line it cannot read when it prunes, so going back and forth loses nothing', () => {
    // Its keepFor keeps a line it cannot parse when the line is a JSON object.
    assert.equal(older.isJsonObject(JSON.stringify(set)), true);
  });
});

const AUTO = { v: 1, kind: 'auto', id: 'a1b2c3d4e5f6', at: '2026-11-30T15:00:00.000Z', side: 'left', rhythmId: 'off-days',
  planKey: '0123456789ab', planKeyAfter: 'ba9876543210', applied: true, before: null, counted: 6,
  row: { kind: 'step', key: 'step:down', direction: 'down', supporting: 5, firstNight: '2026-11-20', lastNight: '2026-11-28',
    supportingDates: ['2026-11-20'], time: '23:30', temperatureF: 79, plannedF: 82 } };

// Six nights of the off-days rhythm on the left, each turned down to 79 an hour and a half in.
const FIRST = Date.parse('2026-11-20T22:00:00.000Z');
const HOUR = 3_600_000;
const sleep = (night: number) => ({
  side: 'left' as const, rhythmId: 'off-days', mode: 'manual' as const, planKey: AUTO.planKey,
  date: new Date(FIRST + night * 24 * HOUR).toISOString().slice(0, 10),
  sleepStart: new Date(FIRST + night * 24 * HOUR).toISOString(), sleepEnd: new Date(FIRST + night * 24 * HOUR + 8 * HOUR).toISOString(),
});
const lines: Line[] = Array.from({ length: 6 }, (_, night) => [
  { v: 1 as const, kind: 'night' as const, at: sleep(night).sleepStart, ...sleep(night) },
  { v: 1 as const, kind: 'change' as const, ...sleep(night), at: new Date(FIRST + night * 24 * HOUR + 1.5 * HOUR).toISOString(),
    offsetMin: 90, plannedF: 82, holdF: null, fromF: 82, targetF: 79, phase: null, held: false, source: 'api' as const },
]).flat();
const rhythms = [{ rhythm: rhythmOf('off-days', nightOf({ on: '22:00', off: '06:00', onTemperature: 82 })), planKey: AUTO.planKey }];
const NOW = new Date(FIRST + 5 * 24 * HOUR + 9 * HOUR);

describe('automatic adds in the notes file', () => {
  it('reads an automatic add and its undo', () => {
    assert.equal(parseLine(JSON.stringify(AUTO))?.kind, 'auto');
    const undo = { v: 1, kind: 'auto-undo', id: AUTO.id, at: AUTO.at, side: 'left', rhythmId: 'off-days' };
    assert.equal(parseLine(JSON.stringify(undo))?.kind, 'auto-undo');
  });

  it('learns the same with automatic adds in the notes', () => {
    assert.ok(learnSuggestions(lines, rhythms, NOW).suggestions.length > 0, 'the fixture suggests');
    assert.deepEqual(learnSuggestions([...lines, parseLine(JSON.stringify(AUTO))!], rhythms, NOW), learnSuggestions(lines, rhythms, NOW));
  });
});
