import { expect, it, vi } from 'vitest';
import { AxiosError, type AxiosResponse } from 'axios';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SuggestionRow, SuggestionsResponse } from '@api/rhythmsSchema';
import { createDemoRhythms } from '../../../mocks/rhythmsMock';
import SuggestionsSection from './SuggestionsSection';

const left = createDemoRhythms(new Date('2026-09-28T19:00:00Z')).left;
const data: SuggestionsResponse = {
  enabled: true,
  nights: {
    workday: { counted: 3, needed: 5, changed: 0, earlier: false, reason: 'few-nights' },
    weekend: { counted: 14, needed: 5, changed: 0, earlier: false, reason: 'no-change' },
  },
  suggestions: [],
  dismissed: [],
  log: [{
    date: '2026-09-27', rhythmId: 'weekend', tonight: false, excluded: false,
    plan: [{ offsetMin: 0, temperatureF: 80 }], endMin: 555, changes: [],
  }],
};
const query = (over: Partial<Parameters<typeof SuggestionsSection>[0]['suggestions']> = {}) =>
  ({ data, error: null, isError: false, refetch: vi.fn(), ...over }) as Parameters<typeof SuggestionsSection>[0]['suggestions'];
const show = (props: Partial<Parameters<typeof SuggestionsSection>[0]> = {}) => render(<SuggestionsSection
  sideData={ left }
  suggestions={ query() }
  away={ false }
  onShowNotes={ () => {} }
  onReview={ () => {} }
  adjustOn={ false }
  adjustLocked={ false }
  busy={ false }
  format="fahrenheit"
  timeZone="America/Los_Angeles"
  onAdjust={ () => {} }
  onReviewChange={ () => {} }
  onUndoChange={ () => {} }
  { ...props }/>);

it('explains the rule and gives one line per rhythm', () => {
  show();
  expect(screen.getByRole('region', { name: 'Suggestions' })).toBeInTheDocument();
  expect(screen.getByText('Workday: 3 of 5 nights so far')).toBeInTheDocument();
  expect(screen.getByText('Weekend: no changes in 14 nights')).toBeInTheDocument();
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
});

it('leaves out a rhythm it has no counts for', () => {
  show({ suggestions: query({ data: { ...data, nights: { workday: data.nights.workday } } }) });
  expect(screen.queryByText(/^Weekend:/)).not.toBeInTheDocument();
});

it('says when the side is away', () => {
  show({ away: true });
  expect(screen.getByText('Away. Counting resumes when this side is back.')).toBeInTheDocument();
});

it('opens the notes only when there are nights to show', async () => {
  const onShowNotes = vi.fn();
  const { unmount } = show({ onShowNotes });
  await userEvent.click(screen.getByRole('button', { name: 'Show the nights' }));
  expect(onShowNotes).toHaveBeenCalledOnce();
  unmount();
  show({ suggestions: query({ data: { ...data, log: [] } }) });
  expect(screen.queryByRole('button', { name: 'Show the nights' })).not.toBeInTheDocument();
});

it('keeps the heading while loading and offers to try again after a failure', async () => {
  const { unmount } = show({ suggestions: query({ data: undefined }) });
  expect(screen.getByRole('heading', { name: 'Suggestions' })).toBeInTheDocument();
  expect(screen.queryByText(/^Nightstand writes down/)).not.toBeInTheDocument();
  unmount();
  const refetch = vi.fn();
  show({ suggestions: query({ data: undefined, isError: true, error: new Error('down'), refetch }) });
  expect(screen.getByText('Could not load suggestions.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalledOnce();
});

it('shows nothing for an older Pod without suggestions, or with them off', () => {
  const missing = new AxiosError('Not found', '404', undefined, undefined, { status: 404 } as AxiosResponse);
  const { container, unmount } = show({ suggestions: query({ data: undefined, isError: true, error: missing }) });
  expect(container).toBeEmptyDOMElement();
  unmount();
  const off = show({ suggestions: query({ data: { ...data, enabled: false } }) });
  expect(off.container).toBeEmptyDOMElement();
});

const nearRow: SuggestionRow = {
  kind: 'step', key: 'step:down', direction: 'down', supporting: 6, firstNight: '2026-09-14', lastNight: '2026-09-27',
  supportingDates: ['2026-09-27'], time: '23:45', temperatureF: 79, plannedF: 80,
};

it('leaves out a rhythm that has a card, and puts a near miss with Review in place of its reason', async () => {
  const onReview = vi.fn();
  show({
    onReview,
    suggestions: query({ data: {
      ...data,
      nights: { ...data.nights, weekend: { counted: 14, needed: 5, changed: 8, earlier: false, reason: 'inconsistent' } },
      suggestions: [
        { rhythmId: 'workday', near: false, rows: [{ ...nearRow, supporting: 9 }] },
        { rhythmId: 'weekend', near: true, rows: [nearRow] },
      ],
    } }),
  });
  expect(screen.queryByText(/^Workday:/)).not.toBeInTheDocument();
  expect(screen.getByText('Weekend: cooler around 11:45 PM on 6 of 14 nights')).toBeInTheDocument();
  expect(screen.queryByText(/but not the same one/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Review suggestion for Weekend' }));
  expect(onReview).toHaveBeenCalledWith('weekend');
});

it('says how long a rhythm\'s suggestions stay hidden', () => {
  show({ suggestions: query({ data: {
    ...data,
    dismissed: [{ id: 'a1b2c3d4e5f6', rhythmId: 'weekend', key: null, time: null, scope: 'later', nightsLeft: 9 }],
  } }) });
  expect(screen.getByText('Weekend: hidden for 9 more nights')).toBeInTheDocument();
});

const ev = { firstNight: '2026-11-19', lastNight: '2026-12-02', supportingDates: ['2026-12-02'] };
const added = {
  id: 'a1b2c3d4e5f6', rhythmId: 'weekend', before: null, counted: 14, appliedAt: '2026-12-03T17:00:00Z', undoneAt: null,
  row: {
    kind: 'step', key: 'step:down', direction: 'down', supporting: 9, ...ev, time: '02:00', temperatureF: 68, plannedF: 70,
  } as SuggestionRow,
};

it('offers Adjust automatically for this side, off by default', async () => {
  const onAdjust = vi.fn();
  show({ onAdjust });
  const toggle = screen.getByRole('switch', { name: 'Adjust automatically' });
  expect(toggle).not.toBeChecked();
  expect(screen.getByText('Adds small suggestions to your rhythms for you. You can undo each one.')).toBeInTheDocument();
  await userEvent.click(toggle);
  expect(onAdjust).toHaveBeenCalledWith(true);
});

it('shows the switch on, and off again goes straight through', async () => {
  const onAdjust = vi.fn();
  show({ adjustOn: true, onAdjust });
  await userEvent.click(screen.getByRole('switch', { name: 'Adjust automatically' }));
  expect(onAdjust).toHaveBeenCalledWith(false);
});

it('locks the switch without Biometrics and New sleep tracking', () => {
  show({ adjustLocked: true });
  expect(screen.getByRole('switch', { name: 'Adjust automatically' })).toBeDisabled();
  expect(screen.getByText('Needs Biometrics and New sleep tracking.')).toBeInTheDocument();
});

it('lists each added change with Review and Undo, newest first', async () => {
  const onReviewChange = vi.fn();
  const onUndoChange = vi.fn();
  show({ onReviewChange, onUndoChange, suggestions: query({ data: { ...data, applied: [added] } }) });
  expect(screen.getByRole('heading', { name: 'Changes' })).toBeInTheDocument();
  expect(screen.getByText('Weekend: 68°F at 2:00 AM, was 70°F. Added Thu, Dec 3, from 9 of 14 nights.')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Review change to Weekend, Thu, Dec 3' }));
  expect(onReviewChange).toHaveBeenCalledWith('a1b2c3d4e5f6');
  await userEvent.click(screen.getByRole('button', { name: 'Undo change to Weekend, Thu, Dec 3' }));
  expect(onUndoChange).toHaveBeenCalledWith('a1b2c3d4e5f6');
});

it('keeps an undone change as a plain line', () => {
  show({ suggestions: query({ data: { ...data, applied: [{ ...added, undoneAt: '2026-12-04T17:00:00Z' }] } }) });
  expect(screen.getByText('Weekend: 68°F at 2:00 AM, was 70°F. Added Thu, Dec 3, undone Fri, Dec 4.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /change to Weekend/ })).not.toBeInTheDocument();
});

it('does not undo twice while a request is running', async () => {
  const onUndoChange = vi.fn();
  show({ busy: true, onUndoChange, suggestions: query({ data: { ...data, applied: [added] } }) });
  await userEvent.click(screen.getByRole('button', { name: 'Undo change to Weekend, Thu, Dec 3' }));
  expect(onUndoChange).not.toHaveBeenCalled();
});

it('has no Changes list without changes, from an older server, or for a deleted rhythm', () => {
  const { unmount } = show();
  expect(screen.queryByRole('heading', { name: 'Changes' })).not.toBeInTheDocument();
  unmount();
  show({ suggestions: query({ data: { ...data, applied: [{ ...added, rhythmId: 'gone' }] } }) });
  expect(screen.queryByRole('heading', { name: 'Changes' })).not.toBeInTheDocument();
});
