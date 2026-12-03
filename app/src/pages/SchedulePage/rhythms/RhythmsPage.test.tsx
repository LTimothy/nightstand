import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { useAppStore } from '@state/appStore';
import type { SuggestionRow, SuggestionsResponse } from '@api/rhythmsSchema';
import { getSettings, updateSettings } from '../../../mocks/mockData';
import {
  createDemoRhythms, getMockRhythms, getMockRhythmsResponse, listMockSleeps, resetMockRhythms,
} from '../../../mocks/rhythmsMock';
import { useScheduleStore } from '../scheduleStore';
import ScheduleTab from '../ScheduleTab';

vi.mock('@mui/x-charts/LineChart', () => ({
  LineChart: () => <div data-testid="chart"/>,
  lineElementClasses: { root: 'line' },
  areaElementClasses: { root: 'area' },
}));

const NOW = new Date('2026-09-28T19:00:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  useAppStore.setState({ side: 'left', isUpdating: false });
  useScheduleStore.setState(useScheduleStore.getInitialState(), true);
  resetMockRhythms(createDemoRhythms(NOW), true);
});
afterEach(() => {
  vi.useRealTimers();
  resetMockRhythms();
});

it('shows the week, the next two weeks and the rhythms for the chosen side', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  expect(await screen.findByRole('heading', { name: 'Week' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Coming up' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Rhythms' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sun to Thu: Workday' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Fri and Sat: Weekend' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Wed, Sep 30: No sleep scheduled, changed' })).toBeInTheDocument();
  expect(screen.getAllByRole('button', { name: /^(Today|Tomorrow|Yesterday|\w{3}), / })).toHaveLength(3);
  await user.click(screen.getByRole('button', { name: 'Show 11 more dates' }));
  expect(screen.getAllByRole('button', { name: /^(Today|Tomorrow|Yesterday|\w{3}), / })).toHaveLength(14);
  await user.click(screen.getByRole('radio', { name: /^Sam/ }));
  const nightShift = await screen.findByRole('button', { name: 'Edit Night shift' });
  expect(nightShift).toHaveTextContent('8:00 AM to 3:30 PM · Smart Schedule');
});

async function pickSaturday(user: ReturnType<typeof renderWithProviders>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Fri and Sat: Weekend' }));
  const picker = await screen.findByRole('dialog', { name: 'Fri and Sat' });
  await user.click(within(picker).getByRole('button', { name: 'Friday' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Saturday' })).getByRole('button', { name: /^Workday/ }));
}

it('saves a weekday pick', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByRole('button', { name: 'Every day but Fri: Workday' })).toBeInTheDocument();
  expect(getMockRhythms()?.left.week.saturday).toBe('workday');
});

it('names both days when a change would overlap', async () => {
  server.use(http.post('*/rhythms', () => HttpResponse.json(
    { error: 'Two sleeps would overlap', overlaps: [{ side: 'left', first: '2026-10-03', second: '2026-10-04' }] }, { status: 400 })));
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByRole('alert')).toHaveTextContent('The sleeps starting Saturday and Sunday would overlap.');
  expect(screen.getByRole('button', { name: 'Fri and Sat: Weekend' })).toBeInTheDocument();
});

it('changes one date and returns it to the Week', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: /^Tomorrow, Sep 29: Workday/ }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Tomorrow, Sep 29' })).getByRole('button', { name: /^No sleep scheduled/ }));
  await user.click(await screen.findByRole('button', { name: 'Tomorrow, Sep 29: No sleep scheduled, changed' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Tomorrow, Sep 29' }))
    .getByRole('button', { name: /^Back to Week: Workday/ }));
  expect(await screen.findByRole('button', { name: /^Tomorrow, Sep 29: Workday/ })).toBeInTheDocument();
});

it('opens a rhythm in the editor and comes back', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'Edit Weekend' }));
  expect(await screen.findByLabelText('Name')).toHaveValue('Weekend');
  expect(screen.queryByRole('heading', { name: 'Week' })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Rhythms' }));
  expect(await screen.findByRole('heading', { name: 'Week' })).toBeInTheDocument();
});

it('creates a rhythm from New rhythm', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'New rhythm' }));
  await user.click(await screen.findByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('button', { name: 'Edit Rhythm 3' })).toBeInTheDocument();
  expect(getMockRhythms()?.left.rhythms['rhythm-3']?.name).toBe('Rhythm 3');
});

it('shows the pause above the Week and marks the paused dates', async () => {
  const settings = structuredClone(getSettings());
  settings.left.scheduleOverrides.pause = { active: true, expiresAt: '' };
  server.use(http.get('*/settings', () => HttpResponse.json(settings)));
  renderWithProviders(<ScheduleTab/>);
  expect(await screen.findByText('Schedule paused until you resume')).toBeInTheDocument();
  expect(screen.getByText('Changes you save apply after the pause.')).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: /^Tomorrow, Sep 29: .*, paused$/ })).toBeInTheDocument();
});

it('ignores the other side\'s sleeps, as the server sends for a side that is away', async () => {
  server.use(http.get('*/rhythms/sleeps', ({ request }) => {
    const url = new URL(request.url);
    return HttpResponse.json(listMockSleeps('right', new Date(url.searchParams.get('from')!), new Date(url.searchParams.get('to')!)));
  }));
  renderWithProviders(<ScheduleTab/>);
  expect(await screen.findByRole('button', { name: 'Tomorrow, Sep 29: Workday · 10:30 PM to 6:45 AM' }))
    .toBeInTheDocument();
  expect(screen.queryByText('Now')).not.toBeInTheDocument();
});

it('closes the undo bar when a picker opens', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByText('Saturday now uses Workday')).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: 'Every day but Fri: Workday' }));
  await screen.findByRole('dialog', { name: 'Every day but Fri' });
  await waitFor(() => expect(screen.queryByText('Saturday now uses Workday')).not.toBeInTheDocument());
});

it('saves several dates in one write and undoes them together', async () => {
  const posts: unknown[] = [];
  server.use(http.post('*/rhythms', async ({ request }) => {
    posts.push(await request.clone().json());
  }));
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'Change dates' }));
  const sheet = await screen.findByRole('dialog', { name: 'Change dates' });
  await user.click(within(sheet).getByRole('button', { name: 'Mon, Sep 28' }));
  await user.click(within(sheet).getByRole('button', { name: 'Tue, Sep 29' }));
  await user.click(within(sheet).getByRole('button', { name: 'Choose a rhythm' }));
  await user.click(within(await screen.findByRole('dialog', { name: '2 dates' })).getByRole('button', { name: /^Weekend/ }));
  expect(await screen.findByText('2 dates now use Weekend')).toBeInTheDocument();
  expect(posts).toHaveLength(1);
  expect(getMockRhythms()?.left.changes).toEqual([
    { date: '2026-09-28', rhythmId: 'weekend' }, { date: '2026-09-29', rhythmId: 'weekend' }, { date: '2026-09-30', rhythmId: null },
  ]);
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(getMockRhythms()?.left.changes).toEqual([{ date: '2026-09-30', rhythmId: null }]));
  expect(posts).toHaveLength(2);
});

async function deleteWeekend(user: ReturnType<typeof renderWithProviders>['user']) {
  await user.click(await screen.findByRole('button', { name: 'Edit Weekend' }));
  await user.click(await screen.findByRole('button', { name: 'Delete rhythm' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Delete Weekend?' })).getByRole('button', { name: 'Move and delete' }));
  expect(await screen.findByText('Weekend deleted. Fri and Sat now use Workday')).toBeInTheDocument();
}

it('deletes a rhythm and brings it back with Undo', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await deleteWeekend(user);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Rhythms' })).toHaveFocus());
  expect(getMockRhythms()?.left.rhythms.weekend).toBeUndefined();
  expect(getMockRhythms()?.left.week.saturday).toBe('workday');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByRole('button', { name: 'Edit Weekend' })).toBeInTheDocument();
  expect(getMockRhythms()?.left.week.saturday).toBe('weekend');
});

// WebKit can run the next frame before React commits the list, so focus must not wait on a frame.
it('focuses the Rhythms heading once the list is back, even if a frame runs before it', async () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  const { user } = renderWithProviders(<ScheduleTab/>);
  await deleteWeekend(user);
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Rhythms' })).toHaveFocus());
  vi.unstubAllGlobals();
});

it('says so when a deleted rhythm cannot come back', async () => {
  const weekend = structuredClone(getMockRhythms()!.left.rhythms.weekend);
  const { user, queryClient } = renderWithProviders(<ScheduleTab/>);
  await deleteWeekend(user);
  // Another device adds a rhythm that takes the deleted one's id.
  getMockRhythms()!.left.rhythms.weekend = { ...weekend, name: 'Late' };
  await queryClient.refetchQueries({ queryKey: ['useRhythms'] });
  await screen.findByRole('button', { name: 'Edit Late' });
  const posts: unknown[] = [];
  server.use(http.post('*/rhythms', async ({ request }) => {
    posts.push(await request.clone().json());
  }));
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText('Could not restore Weekend, because another rhythm took its place.')).toBeInTheDocument();
  expect(posts).toEqual([]);
  expect(getMockRhythms()?.left.week.saturday).toBe('workday');
});

it.each(['Edit Weekend', 'New rhythm'])('puts the undo bar away when %s opens the editor', async opener => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByText('Saturday now uses Workday')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: opener }));
  await user.click(await screen.findByRole('button', { name: 'Rhythms' }));
  await screen.findByRole('heading', { name: 'Week' });
  expect(screen.queryByText('Saturday now uses Workday')).not.toBeInTheDocument();
});

it('uses a new rhythm on some days, with an undo', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'New rhythm' }));
  const save = await screen.findByRole('button', { name: 'Save' });
  save.focus();
  fireEvent.click(save);
  // Browsers blur a focused button when it becomes disabled.
  save.blur();
  const use = await screen.findByRole('button', { name: 'Use Rhythm 3 on some days' });
  await waitFor(() => expect(use).toHaveFocus());
  await user.click(use);
  const sheet = await screen.findByRole('dialog', { name: 'Use Rhythm 3 on' });
  await user.click(within(sheet).getByRole('button', { name: 'Monday' }));
  await user.click(within(sheet).getByRole('button', { name: 'Use on Monday' }));
  expect(await screen.findByText('Monday now uses Rhythm 3')).toBeInTheDocument();
  expect(getMockRhythms()?.left.week.monday).toBe('rhythm-3');
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(getMockRhythms()?.left.week.monday).toBe('workday'));
});

it('keeps an open draft when the data refetches', async () => {
  const { user, queryClient } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'Edit Weekend' }));
  fireEvent.change(await screen.findByLabelText('Turn on at'), { target: { value: '23:15' } });
  await queryClient.refetchQueries();
  expect(screen.getByLabelText('Turn on at')).toHaveValue('23:15');
  expect(useScheduleStore.getState().nightBaseline?.power.on).toBe('23:30');
  expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
});

it('keeps an open draft when a refetch fails', async () => {
  const { user, queryClient } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'Edit Weekend' }));
  fireEvent.change(await screen.findByLabelText('Turn on at'), { target: { value: '23:15' } });
  server.use(http.get('*/rhythms', () => HttpResponse.json({ error: 'down' }, { status: 500 })));
  await queryClient.refetchQueries({ queryKey: ['useRhythms'] });
  await waitFor(() => expect(queryClient.getQueryState(['useRhythms'])?.status).toBe('error'));
  expect(screen.queryByText('Could not load Rhythms.')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Turn on at')).toHaveValue('23:15');
  expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument();
});

it('does not carry a page error into the editor', async () => {
  server.use(http.post('*/rhythms', () => HttpResponse.json({ error: 'down' }, { status: 500 })));
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save Rhythms.');
  await user.click(screen.getByRole('button', { name: 'Edit Weekend' }));
  expect(await screen.findByLabelText('Name')).toHaveValue('Weekend');
  expect(document.getElementById('rhythm-save-error')).toBeNull();
  expect(screen.queryByText(/Could not save Rhythms/)).not.toBeInTheDocument();
});

it('keeps Undo after a failed undo, so it can be tried again', async () => {
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByText('Saturday now uses Workday')).toBeInTheDocument();
  server.use(http.post('*/rhythms', () => HttpResponse.json({}, { status: 500 }), { once: true }));
  await user.click(screen.getByRole('button', { name: 'Undo' }));
  expect(await screen.findByText(/Your changes were not saved\. Try again\./)).toBeInTheDocument();
  expect(getMockRhythms()?.left.week.saturday).toBe('workday');
  const undo = screen.getByRole('button', { name: 'Undo' });
  await waitFor(() => expect(undo).toBeEnabled());
  await user.click(undo);
  await waitFor(() => expect(getMockRhythms()?.left.week.saturday).toBe('weekend'));
  await waitFor(() => expect(screen.queryByText('Saturday now uses Workday')).not.toBeInTheDocument());
});

it('reads Rhythms again after a save the Pod refused with a conflict', async () => {
  let reads = 0;
  server.use(
    http.get('*/rhythms', () => {
      reads += 1;
    }),
    http.post('*/rhythms', () => HttpResponse.json({ error: 'Rhythms are not set up on this Pod', state: 'absent' }, { status: 409 })),
  );
  const { user } = renderWithProviders(<ScheduleTab/>);
  await screen.findByRole('button', { name: 'Fri and Sat: Weekend' });
  const before = reads;
  await pickSaturday(user);
  expect(await screen.findByRole('alert')).toHaveTextContent('Rhythms are not set up on this Pod.');
  await waitFor(() => expect(reads).toBeGreaterThan(before));
});

const withSuggestions = (body: SuggestionsResponse) => {
  updateSettings({ features: { ...getSettings().features, rhythmSuggestions: true } });
  server.use(http.get('*/rhythms/suggestions', () => HttpResponse.json(body)));
};
const noSuggestions = () => updateSettings({ features: { ...getSettings().features, rhythmSuggestions: false } });

it('counts nights for suggestions after the rhythms and opens the notes', async () => {
  withSuggestions({
    enabled: true,
    nights: { workday: { counted: 3, needed: 5, changed: 0, earlier: false, reason: 'few-nights' } },
    suggestions: [],
    dismissed: [],
    log: [{
      date: '2026-09-27', rhythmId: 'workday', tonight: false, excluded: false,
      plan: [{ offsetMin: 0, temperatureF: 83 }], endMin: 495, changes: [],
    }],
  });
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    expect(await screen.findByText('Workday: 3 of 5 nights so far')).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent);
    expect(headings.indexOf('Suggestions')).toBe(headings.indexOf('Rhythms') + 1);
    expect(headings.indexOf('Add one-time alarm')).toBe(headings.indexOf('Suggestions') + 1);
    await user.click(screen.getByRole('button', { name: 'Show the nights' }));
    expect(await screen.findByRole('dialog', { name: 'Notes' })).toBeInTheDocument();
    expect(screen.getByText('Sun, Sep 27')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Show the nights' })).toHaveFocus());
  } finally {
    noSuggestions();
  }
});

it('draws no chart when the suggestions response says they are off', async () => {
  withSuggestions({ enabled: false, nights: {}, suggestions: [], dismissed: [], log: [{
    date: '2026-09-27', rhythmId: 'workday', tonight: false, excluded: false, samePlan: true, start: '2026-09-27T22:30:00.000Z',
    plan: [{ offsetMin: 0, temperatureF: 83 }], endMin: 495, changes: [],
    sets: [{ at: '2026-09-27T22:30:00.000Z', temperatureF: 80 }, { at: '2026-09-28T06:45:00.000Z', temperatureF: null }],
  }] } as SuggestionsResponse);
  let read = false;
  const seen = ({ request }: { request: Request }) => { if (request.url.includes('/rhythms/suggestions')) read = true; };
  server.events.on('response:mocked', seen);
  try {
    renderWithProviders(<ScheduleTab/>);
    await screen.findByRole('button', { name: 'Edit Workday' });
    await waitFor(() => expect(read).toBe(true));
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(document.querySelector('[data-schedule]')).toBeNull();
  } finally {
    server.events.removeListener('response:mocked', seen);
    noSuggestions();
  }
});

it('draws the chart on the rhythm cards while suggestions are on, and nothing while off', async () => {
  withSuggestions({
    enabled: true,
    nights: { workday: { counted: 1, needed: 5, changed: 0, earlier: false, reason: 'few-nights' } },
    suggestions: [],
    dismissed: [],
    log: [{
      date: '2026-09-27', rhythmId: 'workday', tonight: false, excluded: false, samePlan: true, start: '2026-09-27T22:30:00.000Z',
      plan: [{ offsetMin: 0, temperatureF: 83 }], endMin: 495, changes: [],
      sets: [{ at: '2026-09-27T22:30:00.000Z', temperatureF: 80 }, { at: '2026-09-28T06:45:00.000Z', temperatureF: null }],
    }],
  });
  try {
    const { unmount } = renderWithProviders(<ScheduleTab/>);
    const workday = await screen.findByRole('button', { name: 'Edit Workday' });
    await waitFor(() => expect(workday.querySelector('[data-schedule]')).not.toBeNull());
    unmount();
  } finally {
    noSuggestions();
  }
  renderWithProviders(<ScheduleTab/>);
  await screen.findByRole('button', { name: 'Edit Workday' });
  expect(document.querySelector('[data-schedule]')).toBeNull();
});

const spyOnSuggestions = () => {
  const reads = { count: 0 };
  server.use(http.get('*/rhythms/suggestions', () => { reads.count += 1; return HttpResponse.json({
    enabled: true, nights: {}, suggestions: [], dismissed: [], log: [],
  }); }));
  return reads;
};

it('shows nothing of suggestions and asks for nothing while the feature is off', async () => {
  const reads = spyOnSuggestions();
  renderWithProviders(<ScheduleTab/>);
  expect(await screen.findByRole('heading', { name: 'Rhythms' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Fri and Sat: Weekend' })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Suggestions' })).not.toBeInTheDocument();
  expect(reads.count).toBe(0);
});

it('asks for suggestions once while the feature is on', async () => {
  updateSettings({ features: { ...getSettings().features, rhythmSuggestions: true } });
  const reads = spyOnSuggestions();
  try {
    renderWithProviders(<ScheduleTab/>);
    expect(await screen.findByRole('heading', { name: 'Suggestions' })).toBeInTheDocument();
    expect(reads.count).toBe(1);
  } finally {
    noSuggestions();
  }
});

const weekendRow: SuggestionRow = {
  kind: 'step', key: 'step:down', direction: 'down', supporting: 9, firstNight: '2026-09-14', lastNight: '2026-09-27',
  supportingDates: ['2026-09-26', '2026-09-27'], time: '00:30', temperatureF: 78, plannedF: 80,
  thenBack: { time: '01:30', temperatureF: 80, supporting: 8 },
};
const withCard = () => withSuggestions({
  enabled: true,
  nights: {
    weekend: { counted: 14, needed: 5, changed: 9, earlier: false, reason: 'suggested' },
    workday: { counted: 3, needed: 5, changed: 0, earlier: false, reason: 'few-nights' },
  },
  suggestions: [{ rhythmId: 'weekend', near: false, rows: [weekendRow] }],
  dismissed: [],
  log: [{
    date: '2026-09-27', rhythmId: 'weekend', tonight: false, excluded: false,
    plan: [{ offsetMin: 0, temperatureF: 80 }], endMin: 555, changes: [],
  }],
});

it('puts a suggestion card above the week', async () => {
  withCard();
  try {
    renderWithProviders(<ScheduleTab/>);
    const review = await screen.findByRole('button', { name: 'Review suggestion for Weekend' });
    expect(screen.getByText('Weekend: −2 at 12:30 AM, back to −1 at 1:30 AM')).toBeInTheDocument();
    expect(review.compareDocumentPosition(screen.getByRole('heading', { name: 'Week' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/^Weekend: /, { selector: 'li *' })).not.toBeInTheDocument();
  } finally {
    noSuggestions();
  }
});

it('says so and closes the sheet when leaving a night out ends the suggestion', async () => {
  withCard();
  server.use(http.post('*/rhythms/suggestions/exclude', () => {
    withSuggestions({ enabled: true, nights: {}, suggestions: [], dismissed: [], log: [] });
    return new HttpResponse(null, { status: 204 });
  }));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review suggestion for Weekend' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Show the \d+ nights/ }));
    await user.click(await screen.findByRole('button', { name: /^Leave out, / }));
    // The notes sheet stays open over the closed suggestion sheet.
    await user.click(await screen.findByRole('button', { name: 'Close' }, { timeout: 3000 }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const note = screen.getByText('No suggestion for Weekend without that night.').closest('[role="status"]') as HTMLElement;
    await user.click(within(note).getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('No suggestion for Weekend without that night.')).not.toBeInTheDocument();
  } finally {
    noSuggestions();
  }
});

it('adds the checked rows, the return included, in one save, and undoes it', async () => {
  withCard();
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review suggestion for Weekend' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Add to Weekend' }));
    await waitFor(() => expect(getMockRhythms()?.left.rhythms.weekend.night.temperatures)
      .toEqual({ '00:30': 78, '01:30': 80, '02:00': 77, '08:00': 85 }));
    expect(await screen.findByText('Weekend now sets −2 at 12:30 AM and −1 at 1:30 AM')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Suggestions' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(getMockRhythms()?.left.rhythms.weekend.night.temperatures).toEqual({ '02:00': 77, '08:00': 85 }));
  } finally {
    noSuggestions();
  }
});

it('stacks the notes on the review and returns focus to the button that opened them', async () => {
  withCard();
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review suggestion for Weekend' }));
    const showNights = within(await screen.findByRole('dialog')).getByRole('button', { name: 'Show the 14 nights' });
    await user.click(showNights);
    const notes = await screen.findByRole('dialog', { name: 'Notes for Weekend' });
    await user.click(within(notes).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(showNights).toHaveFocus());
  } finally {
    noSuggestions();
  }
});

it('keeps the sheet open with the reason inside it when the save is refused', async () => {
  withCard();
  server.use(http.post('*/rhythms', () => HttpResponse.json({ error: 'Invalid rhythms', details: ['left: something'] }, { status: 400 })));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review suggestion for Weekend' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Add to Weekend' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Could not save Rhythms.');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  } finally {
    noSuggestions();
  }
});

it("stops suggesting with Don't suggest this, and the undo restores exactly what was hidden", async () => {
  withCard();
  const posted: Array<[string, unknown]> = [];
  server.use(
    http.post('*/rhythms/suggestions/dismiss', async ({ request }) => {
      posted.push(['dismiss', await request.json()]);
      return HttpResponse.json({ ids: ['a1b2c3d4e5f6'] });
    }),
    http.post('*/rhythms/suggestions/restore', async ({ request }) => {
      posted.push(['restore', await request.json()]);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review suggestion for Weekend' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /^Hide for/ })).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: "Don't suggest this" }));
    expect(await screen.findByText('Weekend: suggestion hidden')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(posted).toEqual([
      ['dismiss', { scope: 'plan', side: 'left', rhythmId: 'weekend', rows: [{ key: 'step:down', time: '00:30' }] }],
      ['restore', { side: 'left', ids: ['a1b2c3d4e5f6'] }],
    ]));
  } finally {
    noSuggestions();
  }
});

const added = {
  id: 'a1b2c3d4e5f6', rhythmId: 'weekend', before: null, counted: 14, appliedAt: '2026-09-28T18:00:00Z', undoneAt: null,
  row: { kind: 'step', key: 'step:down', direction: 'down', supporting: 9, firstNight: '2026-09-14', lastNight: '2026-09-27',
    supportingDates: ['2026-09-27'], time: '02:00', temperatureF: 77, plannedF: 79 } as SuggestionRow,
};
// Locked until Services loads, so wait for it to unlock.
const adjustSwitch = async () => {
  const toggle = await screen.findByRole('switch', { name: 'Adjust automatically' });
  await waitFor(() => expect(toggle).toBeEnabled());
  return toggle;
};
const withAuto = (applied = [added]) => {
  updateSettings({ features: { ...getSettings().features, biometricsV2: true } });
  withSuggestions({ enabled: true, nights: {}, suggestions: [], dismissed: [], log: [], applied });
};

it('asks before turning Adjust automatically on, and saves it for this side only', async () => {
  withAuto([]);
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await adjustSwitch());
    const dialog = await screen.findByRole('dialog', { name: 'Adjust automatically, left side' });
    expect(getSettings().left.adjustAutomatically).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(getSettings().left.adjustAutomatically).toBe(true);
    expect(getSettings().right.adjustAutomatically).toBe(false);
    expect(await screen.findByRole('switch', { name: 'Adjust automatically' })).toBeChecked();
  } finally { noSuggestions(); updateSettings({ left: { ...getSettings().left, adjustAutomatically: false } }); }
});

it('leaves it off with Not now', async () => {
  withAuto([]);
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await adjustSwitch());
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Not now' }));
    expect(getSettings().left.adjustAutomatically).toBe(false);
  } finally { noSuggestions(); }
});

it('keeps the dialog open until a Turn on save lands, so the switch never turns on behind it', async () => {
  withAuto([]);
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  server.use(http.post('*/settings', async ({ request }) => {
    const body = await request.json() as Parameters<typeof updateSettings>[0];
    await gate;
    return HttpResponse.json(updateSettings(body));
  }));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await adjustSwitch());
    const dialog = await screen.findByRole('dialog', { name: 'Adjust automatically, left side' });
    await user.click(within(dialog).getByRole('button', { name: 'Turn on' }));
    await user.click(within(dialog).getByRole('button', { name: 'Not now' }));
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Adjust automatically, left side' })).toBeInTheDocument();
    release();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByRole('switch', { name: 'Adjust automatically' })).toBeChecked();
  } finally { release(); noSuggestions(); updateSettings({ left: { ...getSettings().left, adjustAutomatically: false } }); }
});

it('turns it off without asking', async () => {
  withAuto([]);
  updateSettings({ left: { ...getSettings().left, adjustAutomatically: true } });
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('switch', { name: 'Adjust automatically', checked: true }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(getSettings().left.adjustAutomatically).toBe(false));
  } finally { noSuggestions(); updateSettings({ left: { ...getSettings().left, adjustAutomatically: false } }); }
});

it('locks the switch while New sleep tracking is off', async () => {
  withAuto([]);
  updateSettings({ features: { ...getSettings().features, biometricsV2: false } });
  try {
    renderWithProviders(<ScheduleTab/>);
    expect(await screen.findByRole('switch', { name: 'Adjust automatically' })).toBeDisabled();
    expect(screen.getByText('Needs Biometrics and New sleep tracking.')).toBeInTheDocument();
  } finally { noSuggestions(); }
});

it('undoes an added change from the Changes list and says what came back', async () => {
  withAuto();
  let body: unknown;
  server.use(http.post('*/rhythms/suggestions/undo', async ({ request }) => {
    body = await request.json();
    return new HttpResponse(null, { status: 204 });
  }));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Undo change to Weekend, Mon, Sep 28' }));
    await waitFor(() => expect(body).toEqual({ side: 'left', id: 'a1b2c3d4e5f6' }));
    expect(await screen.findByText(/^Weekend is back to .+ at 2:00 AM\.$/)).toBeInTheDocument();
  } finally { noSuggestions(); }
});

it('says so when the rhythm changed since the add', async () => {
  withAuto();
  server.use(http.post('*/rhythms/suggestions/undo', () => HttpResponse.json(
    { error: 'This rhythm changed since this was added. Edit it by hand.' }, { status: 409 })));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Undo change to Weekend, Mon, Sep 28' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This rhythm changed since this was added. Edit it by hand.');
    // The message sits at the top of the page, far above the Changes list on a phone.
    await waitFor(() => expect(alert).toHaveFocus());
  } finally { noSuggestions(); }
});

it('moves focus to the Changes heading after an undo, since the buttons go away', async () => {
  withAuto();
  server.use(http.post('*/rhythms/suggestions/undo', () => new HttpResponse(null, { status: 204 })));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Undo change to Weekend, Mon, Sep 28' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Changes' })).toHaveFocus());
  } finally { noSuggestions(); }
});

it('brings a failed turn-off message into view', async () => {
  withAuto([]);
  updateSettings({ left: { ...getSettings().left, adjustAutomatically: true } });
  server.use(http.post('*/settings', () => HttpResponse.json({ error: 'nope' }, { status: 500 })));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('switch', { name: 'Adjust automatically', checked: true }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
  } finally { noSuggestions(); updateSettings({ left: { ...getSettings().left, adjustAutomatically: false } }); }
});

it('reviews an added change and undoes it from the sheet', async () => {
  withAuto();
  server.use(http.post('*/rhythms/suggestions/undo', () => new HttpResponse(null, { status: 204 })));
  try {
    const { user } = renderWithProviders(<ScheduleTab/>);
    await user.click(await screen.findByRole('button', { name: 'Review change to Weekend, Mon, Sep 28' }));
    const sheet = await screen.findByRole('dialog');
    expect(within(sheet).getByRole('heading', { name: /^Added: cool to .+ at 2:00 AM$/ })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Add to Weekend' })).not.toBeInTheDocument();
    await user.click(within(sheet).getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/^Weekend is back to /)).toBeInTheDocument();
  } finally { noSuggestions(); }
});

it('sends the revision the editor opened with, and a second Save is refused too', async () => {
  const sent: Array<{ revisions?: { left?: string } }> = [];
  let gets = 0;
  server.use(
    // The Pod's copy changes after the first load, as an automatic add would change it.
    http.get('*/rhythms', () => HttpResponse.json({
      ...getMockRhythmsResponse(), revisions: { left: gets++ ? 'cccccccccccc' : 'aaaaaaaaaaaa', right: 'bbbbbbbbbbbb' },
    })),
    http.post('*/rhythms', async ({ request }) => {
      sent.push(await request.json() as typeof sent[number]);
      return HttpResponse.json({ error: 'This schedule changed on the Pod. Go back to see the change, then edit again.' }, { status: 409 });
    }),
  );
  const { user } = renderWithProviders(<ScheduleTab/>);
  await user.click(await screen.findByRole('button', { name: 'Edit Weekend' }));
  fireEvent.change(await screen.findByLabelText('Turn on at'), { target: { value: '23:15' } });
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent[0]?.revisions).toEqual({ left: 'aaaaaaaaaaaa' }));
  expect(await screen.findByRole('alert'))
    .toHaveTextContent('Could not save Rhythms. This schedule changed on the Pod. Go back to see the change, then edit again. '
      + 'Your changes were not saved.');
  await waitFor(() => expect(gets).toBeGreaterThan(1));
  expect(screen.getByLabelText('Turn on at')).toHaveValue('23:15');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1].revisions).toEqual({ left: 'aaaaaaaaaaaa' });
});

it('uses the new revision for the next save outside the editor', async () => {
  let current = 'aaaaaaaaaaaa';
  const statuses: number[] = [];
  const body = () => ({ ...getMockRhythmsResponse(), revisions: { left: current, right: 'bbbbbbbbbbbb' } });
  server.use(
    http.get('*/rhythms', () => HttpResponse.json(body())),
    http.post('*/rhythms', async ({ request }) => {
      const sent = await request.json() as { revisions?: { left?: string } };
      if (sent.revisions?.left !== current) {
        statuses.push(409);
        return HttpResponse.json({ error: 'This schedule changed on the Pod. Go back to see the change, then edit again.' }, { status: 409 });
      }
      current = current === 'aaaaaaaaaaaa' ? 'cccccccccccc' : 'dddddddddddd';
      statuses.push(200);
      return HttpResponse.json(body());
    }),
  );
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  expect(await screen.findByText('Saturday now uses Workday')).toBeInTheDocument();
  await user.click(await screen.findByRole('button', { name: /^Tomorrow, Sep 29: Workday/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Tomorrow, Sep 29' });
  await user.click(within(dialog).getByRole('button', { name: /^No sleep scheduled/ }));
  await waitFor(() => expect(statuses).toEqual([200, 200]));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

function holdRhythmsPost(fail = false) {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  server.use(http.post('*/rhythms', async () => {
    await gate;
    return fail ? HttpResponse.json({ error: 'Could not save' }, { status: 500 }) : undefined;
  }));
  return () => release();
}

it('shows no Undo bar on the other side when a save lands after a side switch', async () => {
  const release = holdRhythmsPost();
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  act(() => useAppStore.getState().setSide('right'));
  release();
  await waitFor(() => expect(getMockRhythms()?.left.week.saturday).toBe('workday'));
  await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false));
  expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

it('shows no save error on the other side when a failed save lands after a side switch', async () => {
  const release = holdRhythmsPost(true);
  const { user } = renderWithProviders(<ScheduleTab/>);
  await pickSaturday(user);
  await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(true));
  act(() => useAppStore.getState().setSide('right'));
  release();
  await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
