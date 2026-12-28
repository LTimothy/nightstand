import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import moment from 'moment-timezone';
import schedule from 'node-schedule';
import { scheduleZone, TIME_ZONES } from '../db/timeZones.js';
import { weeklyRule } from './weeklyRule.js';
const LA = 'America/Los_Angeles';
const fires = (rule, from, count = 3) => {
    const out = [];
    for (let base = new Date(from); out.length < count;) {
        base = new Date(rule.nextInvocationDate(base).getTime());
        out.push(base.toISOString());
    }
    return out;
};
const first = (dayOfWeek, time, zone, from) => fires(weeklyRule(dayOfWeek, time, zone), from, 1)[0];
const plain = (dayOfWeek, time, zone) => {
    const [hour, minute] = time.split(':').map(Number);
    return Object.assign(new schedule.RecurrenceRule(), { dayOfWeek, hour, minute, tz: scheduleZone(zone) });
};
describe('weeklyRule on the spring clock change', () => {
    afterEach(() => {
        Object.keys(schedule.scheduledJobs).forEach(name => schedule.cancelJob(name));
        mock.timers.reset();
    });
    it('runs a skipped time just before the change, then weekly as usual', () => {
        assert.deepEqual(fires(weeklyRule(0, '02:30', LA), '2027-03-07T12:00:00Z'), ['2027-03-14T09:59:45.000Z', '2027-03-21T09:30:00.000Z', '2027-03-28T09:30:00.000Z']);
    });
    it('keeps schedule order with distinct instants around the gap', () => {
        const times = ['01:59', '02:00', '02:10', '02:50', '02:59', '03:00', '03:01'];
        assert.deepEqual(times.map(time => first(0, time, LA, '2027-03-13T12:00:00Z')), [
            '2027-03-14T09:59:00.000Z', '2027-03-14T09:59:30.000Z', '2027-03-14T09:59:35.000Z', '2027-03-14T09:59:55.000Z',
            '2027-03-14T09:59:59.500Z', '2027-03-14T10:00:00.000Z', '2027-03-14T10:01:00.000Z',
        ]);
    });
    it('leaves times that exist unchanged', () => {
        assert.deepEqual(fires(weeklyRule(6, '02:30', LA), '2027-03-07T12:00:00Z', 2), ['2027-03-13T10:30:00.000Z', '2027-03-20T09:30:00.000Z']);
        assert.equal(first(0, '02:30', 'UTC', '2027-03-07T12:00:00Z'), '2027-03-14T02:30:00.000Z');
        assert.equal(first(0, '02:30', 'America/Vancouver', '2027-03-07T12:00:00Z'), '2027-03-14T09:30:00.000Z');
    });
    it('leaves the fall back change as node-schedule has it', () => {
        const expected = ['2027-11-07T08:30:00.000Z', '2027-11-07T09:30:00.000Z', '2027-11-14T09:30:00.000Z'];
        assert.deepEqual(fires(weeklyRule(0, '01:30', LA), '2027-10-31T12:00:00Z'), expected);
        assert.deepEqual(fires(plain(0, '01:30', LA), '2027-10-31T12:00:00Z'), expected);
    });
    it('does not run the shifted time again once it has passed', () => {
        assert.equal(first(0, '02:30', LA, '2027-03-14T09:59:44.999Z'), '2027-03-14T09:59:45.000Z');
        assert.equal(first(0, '02:30', LA, '2027-03-14T09:59:45.000Z'), '2027-03-21T09:30:00.000Z');
        assert.equal(first(0, '02:30', LA, '2027-03-14T10:00:00.000Z'), '2027-03-21T09:30:00.000Z');
    });
    it('handles other zones', () => {
        assert.equal(first(0, '01:30', 'Europe/London', '2027-03-21T12:00:00Z'), '2027-03-28T00:59:45.000Z');
        assert.equal(first(0, '02:15', 'Australia/Sydney', '2027-09-26T12:00:00Z'), '2027-10-02T15:59:37.500Z');
    });
    it('runs one minute into every 2027 gap of every listed zone', () => {
        let gaps = 0;
        for (const zone of TIME_ZONES) {
            const data = moment.tz.zone(zone);
            if (!data)
                assert.fail(zone);
            data.untils.forEach((until, i) => {
                if (until < Date.parse('2027-01-01') || until >= Date.parse('2028-01-01'))
                    return;
                if (-data.offsets[i + 1] <= -data.offsets[i])
                    return;
                const wall = moment.utc(until - data.offsets[i] * 60_000).add(1, 'minute');
                const from = new Date(until - 3 * 86_400_000).toISOString();
                const time = wall.format('HH:mm');
                assert.equal(Date.parse(first(wall.day(), time, zone, from)), until - 29_500, `${zone} ${time}`);
                assert.ok(Date.parse(fires(plain(wall.day(), time, zone), from, 1)[0]) - until > 6 * 86_400_000, `${zone} plain`);
                gaps++;
            });
        }
        assert.ok(gaps >= 10);
    });
    it('runs jobs that share the gap in schedule order, once each', () => {
        mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2027-03-07T12:00:00Z') });
        const ran = [];
        for (const time of ['03:00', '02:50', '02:10', '01:59', '03:01']) {
            schedule.scheduleJob(`gap-${time}`, weeklyRule(0, time, LA), () => { ran.push(time); });
        }
        for (let now = Date.now(); now < Date.parse('2027-03-15T00:00:00Z'); now += 30_000)
            mock.timers.tick(30_000);
        assert.deepEqual(ran, ['01:59', '02:10', '02:50', '03:00', '03:01']);
    });
});
//# sourceMappingURL=weeklyRule.test.js.map