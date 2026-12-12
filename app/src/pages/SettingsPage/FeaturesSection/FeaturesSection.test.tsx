import { describe, it, expect, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, screen, waitFor, within } from '@testing-library/react';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { getDeviceStatus, getServices, getSettings } from '../../../mocks/mockData';
import axios from '../../../api/api';
import FeaturesSection from './FeaturesSection';

const BIOMETRICS_ESTIMATES = 'Time in bed and heart rate estimated from the bed\'s sensors. Estimates, not medical measurements.';
const NEW_SLEEP_TRACKING = 'Tells the two sides apart with the capacitance sensors. Changes sleep records and vitals estimates.';
const CAP_PRESENCE = 'Capacitance presence (beta)';
const UNCHECKED_CAP_PRESENCE = 'Schedules, auto-off and the in-bed indicator follow capacitance presence once both sides are learned. '
  + 'Checked on one Pod 3.';
const biometricsOff = () => {
  const services = getServices();
  server.use(http.get('*/api/services', () => HttpResponse.json({ ...services, biometrics: { ...services.biometrics, enabled: false } })));
};
// The mock Pod is a Pod 5, which has no capacitance presence switch.
const onPod4 = () => server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 4' })));
const switchNames = (region: HTMLElement) => within(region).getAllByRole('switch').map(control => control.getAttribute('aria-label'));

describe('FeaturesSection', () => {
  it('groups the switches into Everyday, Sleep tracking, Storage and Rescue cards', async () => {
    onPod4();
    renderWithProviders(<FeaturesSection />);
    // The folded card's count settles once the raw memory status arrives.
    await screen.findByRole('heading', { level: 2, name: 'Not available right now · 3' });
    const everyday = screen.getByRole('region', { name: 'Everyday' });
    const tracking = screen.getByRole('region', { name: 'Sleep tracking' });
    const storage = screen.getByRole('region', { name: 'Storage' });
    expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent))
      .toEqual(['Everyday', 'Sleep tracking', 'Storage', 'Rescue', 'Not available right now · 3']);
    expect(switchNames(everyday)).toEqual(['Rhythms', 'Suggestions from your changes', 'One-time alarm', 'Ring alarms when the side is off']);
    expect(within(everyday).getByRole('button', { name: 'Delete notes' })).toBeVisible();
    expect(switchNames(tracking)).toEqual(['Biometrics', 'Presence auto-off', 'New sleep tracking (beta)',
      'Capacitance presence (beta)', 'Cooling warning']);
    expect(within(tracking).getByRole('combobox', { name: 'Keep raw sensor recordings' })).toBeVisible();
    expect(within(tracking).getByText('About 0.4 GB a day. '
      + 'Oldest removed first if storage runs low.')).toBeVisible();
    expect(switchNames(storage)).toEqual([
      'Low-disk protection', 'Delete detail after 30 days', 'Keep the system log in memory', 'Write flash less often',
    ]);
  });

  it.each([['Presence auto-off'], ['New sleep tracking (beta)'], ['Capacitance presence (beta)'], ['Cooling warning']])(
    'disables %s while Biometrics is off and links to it', async label => {
      onPod4();
      biometricsOff();
      renderWithProviders(<FeaturesSection />);
      const tracking = await screen.findByRole('region', { name: 'Sleep tracking' });
      await waitFor(() => expect(within(tracking).getAllByRole('link', { name: 'Turn on Biometrics first' })).toHaveLength(4));
      const toggle = within(tracking).getByRole('switch', { name: label });
      expect(toggle).toBeDisabled();
      const row = toggle.closest<HTMLElement>('.MuiBox-root')!;
      expect(within(row).getByRole('link', { name: 'Turn on Biometrics first' })).toHaveAttribute('href', '#biometrics');
      expect(document.getElementById('biometrics')).not.toBeNull();
    },
  );

  it.each([['Presence auto-off'], ['New sleep tracking (beta)'], ['Cooling warning']])(
    'enables %s once Biometrics is on', async label => {
      renderWithProviders(<FeaturesSection />);
      const toggle = await screen.findByRole('switch', { name: label });
      await waitFor(() => expect(toggle).toBeEnabled());
      expect(screen.queryByRole('link', { name: 'Turn on Biometrics first' })).not.toBeInTheDocument();
    },
  );

  it('defaults to low-disk protection, keeps age pruning opt-in and saves each separately', async () => {
    const posted: unknown[] = [];
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted.push(await request.json());
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const lowDisk = await screen.findByRole('switch', { name: 'Low-disk protection' });
    const age = screen.getByRole('switch', { name: 'Delete detail after 30 days' });
    expect(lowDisk).toBeChecked();
    expect(age).not.toBeChecked();
    expect(screen.getByText('Below 150 MiB free, deletes the oldest detailed vitals and movement. '
      + 'Keeps 2 nights of detail and every nightly summary.')).toBeVisible();
    expect(screen.getByText('Detailed vitals only. Summaries, scores and movement stay. '
      + 'Cannot be undone.')).toBeVisible();
    await user.click(age);
    await waitFor(() => expect(age).toBeEnabled());
    await user.click(lowDisk);
    expect(posted).toEqual([
      { features: { metricsRetention: true } }, { features: { metricsLowDiskProtection: false } },
    ]);
  });

  it('keeps the system log on flash by default and posts journalInMemory when it is switched on', async () => {
    let posted: unknown;
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Keep the system log in memory' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('From the next Pod restart, keeps the Pod\'s system log in memory and removes its old files '
      + 'from flash, which saves writes. The log then clears on every restart, so it cannot show what led to a crash or a reset. '
      + 'Nightstand\'s own logs stay on flash.')).toBeVisible();
    await user.click(toggle);
    expect(posted).toEqual({ features: { journalInMemory: true } });
  });

  it('commits flash at the stock interval by default and posts longFlashCommit when it is switched on', async () => {
    let posted: unknown;
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Write flash less often' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Saves sensor recordings and logs to flash once a minute instead of every 5 seconds, which saves '
      + 'writes. A power cut can lose up to the last minute of them. '
      + 'Settings, schedules and rhythms are still saved right away.')).toBeVisible();
    await user.click(toggle);
    expect(posted).toEqual({ features: { longFlashCommit: true } });
  });

  it("offers the Pod's target temperatures on a Pod 5 only", async () => {
    let posted: unknown;
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: "Show the Pod's target temperatures" });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(posted).toEqual({ features: { targetTemperatureLabels: true } });
  });

  it('offers the automatic cover service restart on a Pod 5, off by default', async () => {
    let posted: unknown;
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Restart the cover service on its own' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('After 10 minutes with no readings from one side of the cover. '
      + 'At most once an hour, never near an alarm.')).toBeVisible();
    await user.click(toggle);
    expect(posted).toEqual({ features: { coverAutoRestore: true } });
  });

  it('adds a last Rescue card on a Pod 5 with the other boot slot switch, off by default', async () => {
    renderWithProviders(<FeaturesSection />);
    await screen.findByRole('heading', { level: 2, name: 'Not available right now · 2' });
    const rescue = screen.getByRole('region', { name: 'Rescue' });
    expect(screen.getAllByRole('heading', { level: 2 }).map(heading => heading.textContent))
      .toEqual(['Everyday', 'Sleep tracking', 'Storage', 'Rescue', 'Not available right now · 2']);
    expect(switchNames(rescue)).toEqual(['SSH access to the other boot slot']);
    expect(within(rescue).getByRole('switch', { name: 'SSH access to the other boot slot' })).not.toBeChecked();
    expect(within(rescue).getByText('If the hub ever starts its other boot slot, your SSH keys and rewt password work there, '
      + 'its updater is off and it stays off the internet. Turning this off puts that slot back as it was.')).toBeVisible();
  });

  it('lists the switches this Pod does not offer, folded, with the reason', async () => {
    server.use(http.get('*/api/rawInMemory', () => HttpResponse.json(
      { supported: false, reason: 'lowMemory', natsFound: false, lastOff: null })));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('button', { name: 'Not available right now · 2' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(screen.getByText('Capacitance presence (beta)')).toBeVisible();
    expect(screen.getByText('Keep raw sensor data in memory')).toBeVisible();
    expect(screen.getByText('There is not enough free memory right now. Nightstand needs room for the sensor files '
      + 'plus 512 MB to spare.')).toBeVisible();
  });

  it.each([
    ['raw data the server could not check', { rawInMemory: { supported: null, natsFound: false, lastOff: null } },
      'Keep raw sensor data in memory', 'Nightstand could not check this Pod yet. It tries again the next time this page opens.'],
    ['an other slot laid out differently', { otherSlot: { supported: false } }, 'SSH access to the other boot slot',
      'Nightstand only prepares a boot slot laid out the way it expects, and this Pod\'s other slot is not.'],
    ['an other slot it could not check', { otherSlot: { supported: null } }, 'SSH access to the other boot slot',
      'Nightstand could not check this Pod yet. It tries again the next time this page opens.'],
  ])('explains %s in the folded list', async (_name, bodies, label, why) => {
    server.use(...Object.entries(bodies).map(([route, body]) => http.get(`*/api/${route}`, () => HttpResponse.json(body))));
    const { user } = renderWithProviders(<FeaturesSection />);
    await user.click(await screen.findByRole('button', { name: /^Not available right now/ }));
    const item = screen.getByText(label).parentElement as HTMLElement;
    expect(within(item).getByText(why)).toBeVisible();
  });

  it.each([false, null])('hides the Rescue card when the other slot support is %s', async supported => {
    server.use(http.get('*/api/otherSlot', () => HttpResponse.json({ supported })));
    const { queryClient } = renderWithProviders(<FeaturesSection />);
    await screen.findByRole('region', { name: 'Storage' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('region', { name: 'Rescue' })).not.toBeInTheDocument();
  });

  it('keeps the Rescue card when the switch is already on, so it can be turned off', async () => {
    const settings = getSettings();
    server.use(
      http.get('*/api/otherSlot', () => HttpResponse.json({ supported: false })),
      http.get('*/api/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, otherSlotAccess: true } })),
    );
    renderWithProviders(<FeaturesSection />);
    const rescue = await screen.findByRole('region', { name: 'Rescue' });
    expect(within(rescue).getByRole('switch', { name: 'SSH access to the other boot slot' })).toBeChecked();
  });

  it.each(['Pod 3', 'Pod 4'])('shows the other boot slot switch on a supported %s hub', async model => {
    server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: model })));
    renderWithProviders(<FeaturesSection />);
    const rescue = await screen.findByRole('region', { name: 'Rescue' });
    expect(within(rescue).getByRole('switch', { name: 'SSH access to the other boot slot' })).toBeInTheDocument();
  });

  it('shows the server\'s reason and leaves the other boot slot switch off when preparing fails', async () => {
    const message = 'Could not prepare the other boot slot. It needs an SSH key and a rewt password on this Pod. '
      + 'Run boot_slot.sh other-status over SSH for details.';
    server.use(http.post('*/api/settings', () => HttpResponse.json({ error: message }, { status: 500 })));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'SSH access to the other boot slot' });
    await user.click(toggle);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(toggle).not.toBeChecked();
  });

  it('keeps the error banner in view after the settings refetch', async () => {
    server.use(http.post('*/api/settings', () => HttpResponse.json({ error: 'Busy.' }, { status: 409 })));
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { user, queryClient } = renderWithProviders(<FeaturesSection />);
    await user.click(await screen.findByRole('switch', { name: 'Write flash less often' }));
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent('Busy.');
    await waitFor(() => expect(scroll.mock.contexts).toContain(banner));
    await act(() => queryClient.refetchQueries());
    expect(screen.getByRole('alert')).toHaveTextContent('Busy.');
    scroll.mockRestore();
  });

  it.each(['Pod 3', 'Pod 4'])('hides the automatic cover service restart on a %s hub', async model => {
    server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: model })));
    renderWithProviders(<FeaturesSection />);
    await screen.findByRole('switch', { name: 'One-time alarm' });
    expect(screen.queryByRole('switch', { name: 'Restart the cover service on its own' })).toBeNull();
  });

  it("hides the Pod's target temperatures on a Pod 4", async () => {
    onPod4();
    renderWithProviders(<FeaturesSection />);
    await screen.findByRole('switch', { name: 'One-time alarm' });
    expect(screen.queryByRole('switch', { name: "Show the Pod's target temperatures" })).toBeNull();
  });

  it('lists the target temperatures switch after One-time alarm on a Pod 5 and no Level switch', async () => {
    renderWithProviders(<FeaturesSection />);
    const everyday = await screen.findByRole('region', { name: 'Everyday' });
    // Pod 5 switches appear once the device status has loaded.
    await within(everyday).findByRole('switch', { name: "Show the Pod's target temperatures" });
    expect(switchNames(everyday)).toEqual(['Rhythms', 'Suggestions from your changes', 'One-time alarm',
      'Ring alarms when the side is off', "Show the Pod's target temperatures", 'Restart the cover service on its own']);
    expect(within(everyday).getByText('Shows the Pod 5 firmware\'s own target curve. Schedules are unchanged. '
      + 'No effect in Level format.')).toBeVisible();
    expect(within(everyday).getByText('Adds a one-time alarm to Schedule. When off, a set one-time alarm does not ring.')).toBeVisible();
  });

  it('posts the flag change when a feature toggle is switched', async () => {
    let posted: unknown;
    server.use(
      http.post('*/api/settings', async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({});
      }),
    );

    const { user } = renderWithProviders(<FeaturesSection />);

    const toggle = await screen.findByRole('switch', { name: 'One-time alarm' });
    await user.click(toggle);

    // Default mock oneOffAlarms is true, so the first click posts false.
    expect(posted).toEqual({ features: { oneOffAlarms: false } });
  });

  it('offers ringing alarms on an off side, off by default, on every Pod', async () => {
    onPod4();
    let posted: unknown;
    server.use(http.post('*/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Ring alarms when the side is off' });
    expect(toggle).not.toBeChecked();
    await user.click(toggle);
    expect(posted).toEqual({ features: { alarmsWhenOff: true } });
  });

  it('does not offer a sleep score switch', async () => {
    renderWithProviders(<FeaturesSection />);
    await screen.findByRole('switch', { name: 'One-time alarm' });
    expect(screen.queryByRole('switch', { name: 'Sleep score' })).not.toBeInTheDocument();
  });

  it('posts presenceAutoOff when the presence auto-off toggle is switched', async () => {
    let posted: unknown;
    server.use(
      http.post('*/api/settings', async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({});
      }),
    );

    const { user } = renderWithProviders(<FeaturesSection />);

    const toggle = await screen.findByRole('switch', { name: 'Presence auto-off' });
    expect(toggle).toBeChecked();
    await user.click(toggle);

    expect(posted).toEqual({ features: { presenceAutoOff: false } });
  });

  it('posts biometricsV2 when new sleep tracking is switched on', async () => {
    let posted: unknown;
    server.use(
      http.post('*/api/settings', async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({});
      }),
    );

    const { user } = renderWithProviders(<FeaturesSection />);

    const toggle = await screen.findByRole('switch', { name: 'New sleep tracking (beta)' });
    expect(toggle).not.toBeChecked();
    expect(await screen.findByText(NEW_SLEEP_TRACKING)).toBeVisible();
    await user.click(toggle);

    expect(posted).toEqual({ features: { biometricsV2: true } });
  });

  it('keeps capacitance presence on other Pods off and waiting until new sleep tracking is on', async () => {
    onPod4();
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: CAP_PRESENCE });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Turn on New sleep tracking first' })).toHaveAttribute('href', '#biometrics');
    expect(screen.queryByText(UNCHECKED_CAP_PRESENCE)).not.toBeInTheDocument();
  });

  it('posts uncheckedCapPresence alone when it is switched on under new sleep tracking', async () => {
    onPod4();
    let posted: unknown;
    const settings = getSettings();
    server.use(
      http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, biometricsV2: true } })),
      http.post('*/api/settings', async ({ request }) => {
        posted = await request.json();
        return HttpResponse.json({});
      }),
    );

    const { user } = renderWithProviders(<FeaturesSection />);

    const toggle = await screen.findByRole('switch', { name: CAP_PRESENCE });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(UNCHECKED_CAP_PRESENCE)).toBeVisible();
    await user.click(toggle);

    await waitFor(() => expect(posted).toEqual({ features: { uncheckedCapPresence: true } }));
  });

  it('leaves out the capacitance presence switch on a Pod 5', async () => {
    renderWithProviders(<FeaturesSection />);
    const tracking = await screen.findByRole('region', { name: 'Sleep tracking' });
    expect(switchNames(tracking)).toEqual(['Biometrics', 'Presence auto-off', 'New sleep tracking (beta)', 'Cooling warning']);
  });

  it('shows the root-owned installer path when biometrics is not installed', async () => {
    const services = structuredClone(getServices());
    services.biometrics.jobs.installation.status = 'not_started';
    server.use(http.get('*/api/services', () => HttpResponse.json(services)));
    const { user } = renderWithProviders(<FeaturesSection />);
    const command = 'sh /usr/local/lib/nightstand/live/scripts/enable_biometrics.sh';
    await user.click(await screen.findByText('How to install'));
    expect(screen.getByText(command)).toBeInTheDocument();
  });
});

describe('FeaturesSection sleep tracking copy', () => {
  it.each(['Pod 3', 'Pod 4', 'Pod 5'])('describes biometrics and new sleep tracking plainly on a %s', async model => {
    server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), coverVersion: model, hubVersion: model })));
    renderWithProviders(<FeaturesSection />);
    expect(await screen.findByText(BIOMETRICS_ESTIMATES)).toBeVisible();
    expect(screen.getByText(NEW_SLEEP_TRACKING)).toBeVisible();
    expect(screen.queryByText(/checked|experimental/i)).not.toBeInTheDocument();
  });
});

it.each([null, ''])('reports invalid settings instead of leaving features loading for %s', async body => {
  server.use(http.get('*/settings', () => body === null ? HttpResponse.json(null) : new HttpResponse('')));
  renderWithProviders(<FeaturesSection/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load features.');
  expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
});

it.each([['Cooling warning', 'coolingWarning']] as const)('starts %s at its default and posts only its feature flag', async (label, flag) => {
  let posted: unknown;
  server.use(http.post('*/api/settings', async ({ request }) => {
    posted = await request.json(); return HttpResponse.json({});
  }));
  const on = getSettings().features[flag];
  const { user } = renderWithProviders(<FeaturesSection />);
  const toggle = await screen.findByRole('switch', { name: label });
  expect((toggle as HTMLInputElement).checked).toBe(on);
  await user.click(toggle);
  await waitFor(() => expect(posted).toEqual({ features: { [flag]: !on } }));
});

it.each(['biometrics', 'rhythms'])('scrolls to and focuses #%s when it opens with that hash', async id => {
  const scrolled: string[] = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) { scrolled.push(this.id); };
  try {
    renderWithProviders(<FeaturesSection />, { initialRoute: `/settings/features#${id}` });
    await screen.findByRole('switch', { name: 'Biometrics' });
    await waitFor(() => expect(document.activeElement).toBe(document.getElementById(id)));
    expect(scrolled).toContain(id);
    expect(document.getElementById(id)).toHaveAttribute('tabindex', '-1');
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

describe('Suggestions from your changes', () => {
  it('needs Rhythms first', async () => {
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Suggestions from your changes' });
    expect(toggle).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Turn on Rhythms first' })).toHaveAttribute('href', '#rhythms');
    expect(document.getElementById('rhythms')).not.toBeNull();
  });

  it.each([[false, false], [true, true]])('shows checked only with Rhythms on too (Rhythms %s)', async (rhythms, checked) => {
    server.use(http.get('*/api/settings', () => HttpResponse.json({
      ...getSettings(), features: { ...getSettings().features, rhythms, rhythmSuggestions: true },
    })));
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Suggestions from your changes' });
    expect((toggle as HTMLInputElement).checked).toBe(checked);
  });

  it('saves its flag once Rhythms is on', async () => {
    let posted: unknown;
    server.use(
      http.get('*/api/settings', () => HttpResponse.json({ ...getSettings(), features: { ...getSettings().features, rhythms: true } })),
      http.post('*/api/settings', async ({ request }) => { posted = await request.json(); return HttpResponse.json({}); }),
    );
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: 'Suggestions from your changes' });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(screen.getByText(/changes you repeat during a rhythm/)).toBeInTheDocument();
    await user.click(toggle);
    await waitFor(() => expect(posted).toEqual({ features: { rhythmSuggestions: true } }));
  });

  it('deletes the notes after asking, with the feature off too', async () => {
    let forgot = 0;
    server.use(http.post('*/rhythms/suggestions/forget', () => { forgot += 1; return new HttpResponse(null, { status: 204 }); }));
    const { user } = renderWithProviders(<FeaturesSection />);
    await user.click(await screen.findByRole('button', { name: 'Delete notes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete notes for both sides?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(forgot).toBe(0);
    await user.click(screen.getByRole('button', { name: 'Delete notes' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete notes' }));
    await waitFor(() => expect(forgot).toBe(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('says when the notes could not be deleted', async () => {
    server.use(http.post('*/rhythms/suggestions/forget', () => HttpResponse.json({ error: 'nope' }, { status: 500 })));
    const { user } = renderWithProviders(<FeaturesSection />);
    await user.click(await screen.findByRole('button', { name: 'Delete notes' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete notes' }));
    expect(await screen.findByText('Could not delete notes. Try again.')).toBeInTheDocument();
  });
});

const sidesOn = (left: boolean, right: boolean) => {
  const status = getDeviceStatus();
  server.use(http.get('*/deviceStatus', () => HttpResponse.json({
    ...status, left: { ...status.left, isOn: left }, right: { ...status.right, isOn: right },
  })));
};

describe('Keep raw sensor data in memory', () => {
  const NAME = 'Keep raw sensor data in memory';
  const DESCRIPTION = 'Cuts flash writes by changing how Eight Sleep\'s firmware starts. Only the last 30 minutes of raw recordings '
    + 'are kept, and a power cut or restart loses them. Switching it restarts the firmware, so heating and cooling stop briefly. '
    + 'It turns itself off if the firmware starts misbehaving.';
  const answer = (body: object, flag?: boolean) => {
    const settings = getSettings();
    server.use(http.get('*/api/rawInMemory', () => HttpResponse.json(body)));
    // The server refuses a switch while either side is on.
    sidesOn(false, false);
    if (flag !== undefined) {
      server.use(http.get('*/api/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, rawInMemory: flag } })));
    }
  };

  it('is offered after Keep the system log in memory and posts rawInMemory on its own', async () => {
    answer({ supported: true, lastOff: null });
    let posted: unknown;
    server.use(http.post('*/api/settings', async ({ request }) => {
      posted = await request.json();
      return HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    const storage = screen.getByRole('region', { name: 'Storage' });
    expect(switchNames(storage)).toEqual(['Low-disk protection', 'Delete detail after 30 days', 'Keep the system log in memory',
      NAME, 'Write flash less often']);
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(DESCRIPTION)).toBeVisible();
    await user.click(toggle);
    expect(posted).toEqual({ features: { rawInMemory: true } });
  });

  it.each([false, null])('hides the switch when support is %s and the flag is off', async supported => {
    answer({ supported, lastOff: null });
    const { queryClient } = renderWithProviders(<FeaturesSection />);
    await screen.findByRole('region', { name: 'Storage' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('switch', { name: NAME })).not.toBeInTheDocument();
  });

  it('keeps the switch, checked, when the flag is on but support is gone', async () => {
    answer({ supported: false, lastOff: null }, true);
    renderWithProviders(<FeaturesSection />);
    expect(await screen.findByRole('switch', { name: NAME })).toBeChecked();
  });

  it('disables the switch on NATS firmware and says why', async () => {
    answer({ supported: false, natsFound: true, lastOff: null });
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByText('Not available on this firmware yet.')).toBeVisible();
  });

  it('says when it turned itself off', async () => {
    answer({ supported: false, lastOff: { at: '2026-12-02T03:00:00.000Z', reason: 'Its memory folder was half full.' } });
    renderWithProviders(<FeaturesSection />);
    await screen.findByRole('switch', { name: NAME });
    expect(screen.getByText(/Turned itself off on .*: Its memory folder was half full\./)).toBeVisible();
  });

  it('shows the server\'s reason and stays off when switching is refused', async () => {
    answer({ supported: true, lastOff: null });
    server.use(http.post('*/api/settings', () => HttpResponse.json({ error: 'Turn both sides off first.' }, { status: 409 })));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await user.click(toggle);
    expect(await screen.findByText('Turn both sides off first.')).toBeVisible();
    expect(toggle).not.toBeChecked();
  });

  it.each([[true, false], [false, true]])('is disabled and says why while a side is on (left %s, right %s)', async (left, right) => {
    answer({ supported: true, lastOff: null });
    sidesOn(left, right);
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeDisabled());
    expect(screen.getByText('Turn both sides off to change this.')).toBeVisible();
  });

  it('shows what stayed in memory after a turn-off that went through', async () => {
    answer({ supported: true, lastOff: null }, true);
    const warning = 'Raw sensor data is back on flash, but some RAW files could not be copied out of memory.';
    server.use(http.post('*/api/settings', () => HttpResponse.json({ warning })));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    expect(await screen.findByText(warning)).toBeVisible();
    expect(screen.getByRole('alert')).toHaveClass('MuiAlert-standardWarning');
  });

  it('keeps the server\'s message when the switch was saved off but the firmware did not start again', async () => {
    const settings = getSettings();
    let saved = true;
    answer({ supported: true, lastOff: null });
    const error = 'Keep raw sensor data in memory is off, but the firmware did not start again.';
    server.use(
      http.get('*/api/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, rawInMemory: saved } })),
      http.post('*/api/settings', () => { saved = false; return HttpResponse.json({ error }, { status: 500 }); }),
    );
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeChecked());
    await user.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: NAME })).not.toBeChecked());
    expect(await screen.findByText(error)).toBeVisible();
  });

  it('cannot be turned off either while a side is on', async () => {
    answer({ supported: true, lastOff: null }, true);
    sidesOn(true, false);
    renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeDisabled());
    expect(toggle).toBeChecked();
    expect(screen.getByText('Turn both sides off to change this.')).toBeVisible();
  });

  it('keeps the NATS line in place of the sides line', async () => {
    answer({ supported: false, natsFound: true, lastOff: null });
    sidesOn(true, true);
    const { queryClient } = renderWithProviders(<FeaturesSection />);
    await screen.findByText('Not available on this firmware yet.');
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByText('Turn both sides off to change this.')).not.toBeInTheDocument();
  });

  it('is enabled with no extra line once both sides are off', async () => {
    answer({ supported: true, lastOff: null });
    const { queryClient } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(toggle).toBeEnabled();
    expect(screen.queryByText('Turn both sides off to change this.')).not.toBeInTheDocument();
  });

  it.each(['Turn both sides off first.', 'An alarm is due within 15 minutes. Try again after it.'])(
    'shows a refusal under the row until dismissed: %s', async message => {
      answer({ supported: true, lastOff: null });
      let posts = 0;
      server.use(http.post('*/api/settings', () => { posts++; return HttpResponse.json({ error: message }, { status: 409 }); }));
      const { user, queryClient } = renderWithProviders(<FeaturesSection />);
      const toggle = await screen.findByRole('switch', { name: NAME });
      await waitFor(() => expect(toggle).toBeEnabled());
      await user.click(toggle);
      const storage = screen.getByRole('region', { name: 'Storage' });
      const inline = await within(storage).findByRole('alert');
      expect(inline).toHaveTextContent(message);
      expect(posts).toBe(1);
      // The settings and rawInMemory refetches after the refusal must not clear it.
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      await act(() => queryClient.refetchQueries());
      expect(within(storage).getByRole('alert')).toHaveTextContent(message);
      expect(screen.getAllByText(message)).toHaveLength(1);
      expect(toggle).not.toBeChecked();
      await user.click(within(inline).getByRole('button', { name: 'Close' }));
      expect(screen.queryByText(message)).not.toBeInTheDocument();
    },
  );

  it('scrolls the refusal under the row into view', async () => {
    answer({ supported: true, lastOff: null });
    server.use(http.post('*/api/settings', () => HttpResponse.json({ error: 'Turn both sides off first.' }, { status: 409 })));
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    const inline = await within(screen.getByRole('region', { name: 'Storage' })).findByRole('alert');
    await waitFor(() => expect(scroll.mock.contexts).toContain(inline));
    scroll.mockRestore();
  });

  it('clears the refusal under the row on the next change', async () => {
    answer({ supported: true, lastOff: null });
    server.use(http.post('*/api/settings', async ({ request }) => {
      const body = await request.json() as { features: Record<string, unknown> };
      return 'rawInMemory' in body.features
        ? HttpResponse.json({ error: 'Turn both sides off first.' }, { status: 409 }) : HttpResponse.json({});
    }));
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    expect(await screen.findByText('Turn both sides off first.')).toBeVisible();
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(screen.getByRole('switch', { name: 'Write flash less often' }));
    await waitFor(() => expect(screen.queryByText('Turn both sides off first.')).not.toBeInTheDocument());
  });

  it('sets the sides line apart from the description', async () => {
    answer({ supported: true, lastOff: null });
    sidesOn(true, false);
    renderWithProviders(<FeaturesSection />);
    const line = await screen.findByText('Turn both sides off to change this.');
    expect(getComputedStyle(line).color).not.toBe(getComputedStyle(screen.getByText(DESCRIPTION)).color);
  });

  it('waits as long as the firmware restart can take', async () => {
    answer({ supported: true, lastOff: null });
    server.use(http.post('*/api/settings', () => HttpResponse.json({})));
    const post = vi.spyOn(axios, 'post');
    const { user } = renderWithProviders(<FeaturesSection />);
    await user.click(await screen.findByRole('switch', { name: NAME }));
    // A failed enable can run the script, a status read and a disable, each with up to 300 seconds.
    await waitFor(() => expect(post).toHaveBeenCalledWith('/settings', { features: { rawInMemory: true } },
      { timeout: 700_000 }));
    post.mockRestore();
  });

  it('shows the saved state after a failed request that went through on the Pod', async () => {
    const settings = getSettings();
    let saved = false;
    answer({ supported: true, lastOff: null });
    server.use(
      http.get('*/api/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, rawInMemory: saved } })),
      http.post('*/api/settings', () => { saved = true; return HttpResponse.json({ error: 'Gateway timeout' }, { status: 504 }); }),
    );
    const { user } = renderWithProviders(<FeaturesSection />);
    const toggle = await screen.findByRole('switch', { name: NAME });
    await user.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: NAME })).toBeChecked());
    // The switch went through, so no failure is left under it.
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
