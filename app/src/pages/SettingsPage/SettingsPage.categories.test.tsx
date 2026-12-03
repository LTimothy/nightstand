import { expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { getDeviceStatus, getServerStatus, getServices, getSettings } from '../../mocks/mockData';
import SettingsPage from './SettingsPage';

it('exposes four named categories without loading every control into the index', async () => {
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  for (const name of ['Bed and sides', 'Features', 'Software', 'Pod and diagnostics', 'About and license']) {
    expect(await screen.findByRole('link', { name: new RegExp(name) })).toBeInTheDocument();
  }
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});

it('reports a rejected settings save and lets the user try again', async () => {
  server.use(http.post('*/api/settings', () => new HttpResponse(null, { status: 500 })));
  const { user } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  const toggle = await screen.findByRole('switch', { name: 'Left away mode' });
  await waitFor(() => expect(toggle).toBeEnabled());
  await user.click(toggle);
  expect(await screen.findByText(/Could not save settings/)).toBeVisible();
  expect(toggle).not.toBeChecked();
  expect(toggle).toBeEnabled();
});

it('scrolls the save error into view when it appears', async () => {
  server.use(http.post('*/api/settings', () => new HttpResponse(null, { status: 500 })));
  const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
  const { user } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  const toggle = await screen.findByRole('switch', { name: 'Left away mode' });
  await waitFor(() => expect(toggle).toBeEnabled());
  await user.click(toggle);
  const banner = (await screen.findByText(/Could not save settings/)).closest('[role="alert"]');
  await waitFor(() => expect(scroll.mock.contexts).toContain(banner));
  scroll.mockRestore();
});

it('keeps software actions on Software without repeating its link on Device', async () => {
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/device' });
  expect(await screen.findByRole('link', { name: /System status/ })).toHaveAttribute('href', '/settings/system');
  expect(screen.queryByRole('link', { name: 'Software and updates' })).not.toBeInTheDocument();
  expect(screen.queryByRole('switch', { name: 'Reboot once a day' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Update(?: to.*)?$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Go back|Switch to upstream/ })).not.toBeInTheDocument();
});

it('keeps optional toggles together and bed maintenance with the sides', async () => {
  const { unmount } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/features' });
  for (const label of ['Biometrics', 'Presence auto-off', 'New sleep tracking (beta)',
    'Low-disk protection', 'Delete detail after 30 days', 'One-time alarm', 'Rhythms',
    'Suggestions from your changes', 'Cooling warning']) {
    expect(await screen.findByRole('switch', { name: label })).toBeInTheDocument();
  }
  for (const label of ['Firmware target', 'Firmware health', 'Tap diagnostics']) {
    expect(screen.queryByRole('switch', { name: label })).not.toBeInTheDocument();
  }
  expect(screen.queryByRole('switch', { name: 'Sleep score' })).not.toBeInTheDocument();
  expect(screen.queryByText('Priming')).not.toBeInTheDocument();
  unmount();
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  expect(await screen.findByRole('switch', { name: 'Left away mode' })).toBeInTheDocument();
  expect(await screen.findByRole('heading', { name: 'Cover buttons' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Priming' })).toBeInTheDocument();
  expect(screen.queryByRole('switch', { name: 'Biometrics' })).not.toBeInTheDocument();
});

it('counts every visible feature switch', async () => {
  const features = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/features' });
  await screen.findByRole('switch', { name: 'Biometrics' });
  // Pod 5 switches appear once the device status has loaded.
  await screen.findByRole('switch', { name: "Show the Pod's target temperatures" });
  const total = screen.getAllByRole('switch').filter(control => !control.closest('[role="group"][aria-label$=" side buttons"]')).length;
  features.unmount();
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText(`4 of ${total} on`)).toBeVisible();
  expect(screen.queryByText(`${total} of ${total} on`)).not.toBeInTheDocument();
});

it('counts new sleep tracking once it is on', async () => {
  const settings = getSettings();
  server.use(http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, biometricsV2: true } })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('5 of 15 on')).toBeVisible();
});

it.each([['Pod 4', 14], ['Pod 5', 15]])('leaves cover buttons out of the count on a %s hub', async (hubVersion, total) => {
  const settings = getSettings();
  server.use(
    http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion })),
    http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, coverButtons: true } })),
  );
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText(`4 of ${total} on`)).toBeVisible();
});

it('leaves the other boot slot switch out of the count where the slot is not supported, unless it is on', async () => {
  const settings = getSettings();
  server.use(http.get('*/api/otherSlot', () => HttpResponse.json({ supported: false })));
  const { unmount } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('4 of 14 on')).toBeVisible();
  unmount();
  server.use(http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, otherSlotAccess: true } })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('5 of 15 on')).toBeVisible();
});

const featureCount = async (features: Record<string, boolean>) => {
  const settings = getSettings();
  server.use(http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, ...features } })));
  const { unmount, queryClient } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  await screen.findByText(/^\d+ of \d+ on$/);
  // Pod-specific rows count only once device status has loaded.
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  const text = screen.getByText(/^\d+ of \d+ on$/).textContent!;
  unmount();
  return Number(text.split(' ')[0]);
};

it('counts suggestions only while Rhythms is on', async () => {
  const off = await featureCount({ rhythms: false, rhythmSuggestions: false });
  expect(await featureCount({ rhythms: false, rhythmSuggestions: true })).toBe(off);
  expect(await featureCount({ rhythms: true, rhythmSuggestions: false })).toBe(off + 1);
  expect(await featureCount({ rhythms: true, rhythmSuggestions: true })).toBe(off + 2);
});

it('does not claim the Pod is running before all core services are ready', async () => {
  const data = getServerStatus();
  server.use(http.get('*/serverStatus', () => HttpResponse.json({
    ...data, frankenMonitor: { ...data.frankenMonitor, status: 'not_started' },
  })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('Waiting for core services')).toBeVisible();
  expect(screen.queryByText('Everything running')).not.toBeInTheDocument();
});

it('does not count dependent feature switches while biometrics is off', async () => {
  const services = getServices();
  server.use(http.get('*/services', () => HttpResponse.json({ ...services, biometrics: { ...services.biometrics, enabled: false } })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('2 of 15 on')).toBeVisible();
});

it('counts capacitance presence on other Pods only while new sleep tracking is on', async () => {
  server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 4' })));
  const off = await featureCount({ biometricsV2: false, uncheckedCapPresence: false });
  expect(await featureCount({ biometricsV2: false, uncheckedCapPresence: true })).toBe(off);
  expect(await featureCount({ biometricsV2: true, uncheckedCapPresence: true })).toBe(off + 2);
});

it('leaves capacitance presence on other Pods out of the count on a Pod 5', async () => {
  const settings = getSettings();
  server.use(http.get('*/settings', () => HttpResponse.json({
    ...settings, features: { ...settings.features, biometricsV2: true, uncheckedCapPresence: true },
  })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('5 of 15 on')).toBeVisible();
});

it('counts the target temperature labels on a Pod 5 and not on a Pod 4', async () => {
  const diff = async () => await featureCount({ targetTemperatureLabels: true }) - await featureCount({ targetTemperatureLabels: false });
  expect(await diff()).toBe(1);
  server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 4' })));
  expect(await diff()).toBe(0);
});

it('counts Cooling warning while Biometrics is on', async () => {
  expect(await featureCount({ coolingWarning: true }) - await featureCount({ coolingWarning: false })).toBe(1);
});

it('leaves the Diagnostics switches out of the Features count', async () => {
  const off = { firmwareTargetReadout: false, firmwareHealth: false, tapDiagnostics: false };
  const on = { firmwareTargetReadout: true, firmwareHealth: true, tapDiagnostics: true };
  expect(await featureCount(on)).toBe(await featureCount(off));
});

it('does not count Cooling warning while Biometrics is off', async () => {
  const settings = getSettings();
  const services = getServices();
  server.use(
    http.get('*/settings', () => HttpResponse.json({ ...settings, features: { ...settings.features, coolingWarning: true } })),
    http.get('*/services', () => HttpResponse.json({ ...services, biometrics: { ...services.biometrics, enabled: false } })),
  );
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('2 of 15 on')).toBeVisible();
});

it('counts retention as off when future deletions are disabled', async () => {
  const settings = getSettings();
  server.use(http.get('*/settings', () => HttpResponse.json({
    ...settings, features: { ...settings.features, metricsLowDiskProtection: false },
  })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect(await screen.findByText('3 of 15 on')).toBeVisible();
});


it('links the original free-sleep project in About', async () => {
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/about' });
  expect(await screen.findByText(/community project/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'free-sleep' })).toHaveAttribute('href', 'https://github.com/throwaway31265/free-sleep');
  expect(screen.queryByText(/Built on/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Jailbreak/)).not.toBeInTheDocument();
});

it('isolates names from the surrounding settings summary', async () => {
  const settings = getSettings();
  server.use(http.get('*/settings', () => HttpResponse.json({ ...settings,
    left: { ...settings.left, name: '\u202eAlex' },
  })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings' });
  expect((await screen.findByText('\u202eAlex')).tagName).toBe('BDI');
});

it('puts Cover buttons before Tap gestures so a growing gestures card cannot push it', async () => {
  server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 4', coverVersion: 'Pod 5' })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  const cover = await screen.findByRole('heading', { name: 'Cover buttons' });
  const taps = await screen.findByRole('heading', { name: 'Tap gestures' });
  expect(cover.compareDocumentPosition(taps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('leaves out Tap gestures on a Pod 5 hub with a Pod 5 cover, which has no tap zones', async () => {
  const { queryClient } = renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  await screen.findByRole('heading', { name: 'Cover buttons' });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
  expect(screen.queryByRole('heading', { name: 'Tap gestures' })).not.toBeInTheDocument();
});

it('keeps Tap gestures when the device status cannot be read', async () => {
  server.use(http.get('*/deviceStatus', () => new HttpResponse(null, { status: 500 })));
  renderWithProviders(<SettingsPage/>, { initialRoute: '/settings/bed' });
  expect(await screen.findByRole('heading', { name: 'Tap gestures' }, { timeout: 5000 })).toBeInTheDocument();
});
