import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES_MANIFEST } from './featuresManifest.js';
import { defaultFeatures } from '../db/settingsSchema.js';
const REQUIRED_FIELDS = [
    'id', 'title', 'description', 'category', 'version', 'touchpoints',
    'depends_on', 'reversible', 'tests', 'upstream_offer', 'rationale',
];
const isFeaturesSchemaKey = (flag) => typeof flag === 'string' && flag in defaultFeatures;
// featuresManifest.ts is the catalog releases.json names features from, so a
// typo in either would otherwise only surface at install time.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const releasesManifest = JSON.parse(readFileSync(path.join(repoRoot, 'releases.json'), 'utf8'));
describe('FEATURES_MANIFEST', () => {
    it('lists the confirmation buzz off by default, needing Cover buttons', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'logo-click-buzz');
        assert.ok(entry, 'logo-click-buzz has no featuresManifest entry');
        assert.equal(entry.flag, 'logoClickBuzz');
        assert.equal(entry.default, false);
        assert.equal(entry.version, '3.10.0');
        assert.deepEqual(entry.depends_on, ['cover-buttons']);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('lists the sensor source as always on, needing Biometrics, with files that exist', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'sensor-source');
        assert.ok(entry, 'sensor-source has no featuresManifest entry');
        assert.equal(entry.flag, null);
        assert.equal(entry.default, true);
        assert.equal(entry.version, '3.13.0');
        assert.deepEqual(entry.depends_on, ['biometrics-v2']);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('lists the longer flash commit off by default in 3.11.0', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'long-flash-commit');
        assert.ok(entry, 'long-flash-commit has no featuresManifest entry');
        assert.equal(entry.flag, 'longFlashCommit');
        assert.equal(entry.default, false);
        assert.equal(entry.version, '3.11.0');
    });
    it('lists raw sensor data in memory off by default in 3.13.0, needing summaries', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'raw-in-memory');
        assert.ok(entry, 'raw-in-memory has no featuresManifest entry');
        assert.equal(entry.flag, 'rawInMemory');
        assert.equal(entry.default, false);
        assert.equal(entry.version, '3.13.0');
        assert.deepEqual(entry.depends_on, ['sensor-summaries']);
        for (const file of ['server/src/routes/settings/settings.ts', 'server/src/routes/rawInMemory/rawInMemory.ts',
            'app/src/api/rawInMemory.ts', 'app/src/pages/SettingsPage/SettingsPage.tsx'])
            assert.ok(entry.touchpoints.includes(file), file);
        for (const file of ['server/src/routes/settings/settingsValidation.test.ts',
            'app/src/pages/SettingsPage/FeaturesSection/FeaturesSection.test.tsx'])
            assert.ok(entry.tests.includes(file), file);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('lists the cover check as always on and its automatic restart off by default, needing it', () => {
        const check = FEATURES_MANIFEST.find((candidate) => candidate.id === 'cover-health');
        const auto = FEATURES_MANIFEST.find((candidate) => candidate.id === 'cover-auto-restore');
        assert.ok(check && auto, 'cover entries are missing');
        assert.equal(check.flag, null);
        assert.equal(auto.flag, 'coverAutoRestore');
        assert.equal(auto.default, false);
        assert.deepEqual(auto.depends_on, ['cover-health']);
        for (const entry of [check, auto]) {
            assert.equal(entry.version, '3.11.0');
            for (const file of [...entry.touchpoints, ...entry.tests]) {
                assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
            }
        }
    });
    it('lists suggestions from hand changes behind their own flag, needing Rhythms', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'rhythm-suggestions');
        assert.ok(entry, 'rhythm-suggestions has no featuresManifest entry');
        assert.equal(entry.title, 'Suggestions from your changes');
        assert.equal(entry.flag, 'rhythmSuggestions');
        assert.equal(entry.default, true);
        assert.equal(entry.version, '3.7.0');
        assert.deepEqual(entry.depends_on, ['rhythms']);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('has every required field, non-empty where it is a string', () => {
        for (const entry of FEATURES_MANIFEST) {
            for (const field of REQUIRED_FIELDS) {
                const value = entry[field];
                assert.notEqual(value, undefined, `${entry.id}.${field} is missing`);
                if (typeof value === 'string') {
                    assert.notEqual(value.trim(), '', `${entry.id}.${field} is empty`);
                }
            }
        }
    });
    it('has unique ids', () => {
        const ids = FEATURES_MANIFEST.map((entry) => entry.id);
        assert.deepEqual(ids, [...new Set(ids)]);
    });
    it('has every depends_on reference a real entry in the same manifest', () => {
        const ids = new Set(FEATURES_MANIFEST.map((entry) => entry.id));
        for (const entry of FEATURES_MANIFEST) {
            for (const dep of entry.depends_on) {
                assert.ok(ids.has(dep), `${entry.id} depends_on unknown id "${dep}"`);
            }
        }
    });
    // biometrics and base-control document their own external mechanisms in
    // flag as prose (a separate lowdb store, hardware-file presence), not a
    // FeaturesSchema key, so they are exempt from the default-matches-live-
    // default check below by design, not by oversight.
    it('has a default matching the live schema default, for every entry whose flag is a real FeaturesSchema key', () => {
        for (const entry of FEATURES_MANIFEST) {
            if (!isFeaturesSchemaKey(entry.flag))
                continue;
            assert.equal(entry.default, defaultFeatures[entry.flag], `${entry.id}'s manifest default does not match settingsSchema.ts's defaultFeatures.${entry.flag}`);
        }
    });
    // The rule in CONTRIBUTING.md: an optional feature ships behind a Settings >
    // Features toggle and has a manifest entry. nightstandTheme is the one key
    // nothing reads; it stays in the schema only so stored settings validate.
    it('has an entry for every settings feature flag', () => {
        const flags = new Set(FEATURES_MANIFEST.map((entry) => entry.flag));
        for (const key of Object.keys(defaultFeatures)) {
            if (key === 'nightstandTheme')
                continue;
            assert.ok(flags.has(key), `settings.features.${key} has no featuresManifest entry`);
        }
    });
    it('lists schedule pause as always on', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'schedule-pause');
        assert.ok(entry, 'schedule-pause has no featuresManifest entry');
        assert.equal(entry.flag, null);
        assert.equal(entry.default, true);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('lists boot update recovery as always-on safety with files that exist', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'update-recovery');
        assert.ok(entry, 'update-recovery has no featuresManifest entry');
        assert.equal(entry.category, 'safety');
        assert.equal(entry.version, '3.6.0');
        assert.equal(entry.flag, null);
        assert.equal(entry.default, true);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('describes the interrupted update outcome shown after recovery', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'update-recovery');
        assert.ok(entry);
        assert.match(entry.description, /records the outcome/);
        assert.match(entry.description, /server or Biometrics restart failures/);
        assert.doesNotMatch(entry.description, /records no new result/);
    });
    it('points update, biometrics, alarm tap, tap gesture and cover button entries at files that exist', () => {
        for (const id of ['agent', 'biometrics', 'tap-alarm', 'tap-gestures', 'cover-buttons', 'journal-in-memory']) {
            const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === id);
            assert.ok(entry, `${id} has no featuresManifest entry`);
            for (const file of [...entry.touchpoints, ...entry.tests]) {
                assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
            }
        }
    });
    it('lists rhythms as an optional feature whose files exist', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'rhythms');
        assert.ok(entry, 'rhythms has no featuresManifest entry');
        assert.equal(entry.flag, 'rhythms');
        assert.equal(entry.default, true);
        assert.equal(entry.reversible, true);
        assert.ok(entry.tests.includes('server/src/jobs/rhythms/equivalence.test.ts'), 'the equivalence gate is listed');
        assert.ok(entry.touchpoints.includes('app/src/pages/SchedulePage/ScheduleTab.tsx'), 'the app screens are listed');
        assert.ok(entry.tests.includes('app/src/pages/ControlTempPage/BedRhythms.test.tsx'), 'the app tests are listed');
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('points biometrics-v2 at files that exist', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'biometrics-v2');
        assert.ok(entry, 'biometrics-v2 has no featuresManifest entry');
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    it('lists capacitance presence on other Pods as off by default, needing new sleep tracking, with files that exist', () => {
        const entry = FEATURES_MANIFEST.find((candidate) => candidate.id === 'unchecked-cap-presence');
        assert.ok(entry, 'unchecked-cap-presence has no featuresManifest entry');
        assert.equal(entry.flag, 'uncheckedCapPresence');
        assert.equal(entry.default, false);
        assert.deepEqual(entry.depends_on, ['biometrics-v2']);
        for (const file of [...entry.touchpoints, ...entry.tests]) {
            assert.ok(existsSync(path.join(repoRoot, file)), `${file} does not exist`);
        }
    });
    // No bundle releases exist yet, so this passes vacuously today. It is the
    // guard that arms the moment the first one lands.
    it('has every feature id named by a bundle release', () => {
        const ids = new Set(FEATURES_MANIFEST.map((entry) => entry.id));
        for (const release of releasesManifest.releases) {
            if (release.kind !== 'bundle')
                continue;
            for (const feature of release.features) {
                assert.ok(ids.has(feature), `releases.json bundle v${release.version} names unknown feature "${feature}"`);
            }
        }
    });
});
//# sourceMappingURL=featuresManifest.test.js.map