import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { renderWithProviders as render } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { getDeviceStatus, getSettings } from '../../mocks/mockData';
import { useAppStore } from '@state/appStore';
import TapGestures from './TapGestures';

// The format hook reads the fetched settings, so serve the element's own props.
function renderWithProviders(ui: React.ReactElement<{ settings: Record<string, unknown> }>) {
  server.use(http.get('*/api/settings', () => HttpResponse.json(ui.props.settings)));
  return render(ui);
}

// The mock taps: double tap cooler by 1, triple tap warmer by 1, quad tap stop alarm, on both sides.
const left = () => screen.getByRole('group', { name: 'Left side taps' });
const base = (isConfigured: boolean) => server.use(http.get('*/api/base-control', () => HttpResponse.json({
  head: 0, feet: 0, isMoving: false, lastUpdate: new Date().toISOString(), isConfigured,
})));

describe('TapGestures', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ isUpdating: false });
    // A Pod 4 hub has tap zones, so the rows keep their tap names.
    server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 4' })));
  });

  it('names the rows plus and minus on a Pod 5 hub with a Pod 5 cover, which has no tap zones', async () => {
    server.use(http.get('*/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 5', coverVersion: 'Pod 5' })));
    renderWithProviders(<TapGestures settings={ getSettings() } updateSettings={ vi.fn() }/>);
    expect(await screen.findByText('What plus and minus do on each side.')).toBeVisible();
    expect(within(left()).getByRole('combobox', { name: 'Alex, left Plus' })).toBeVisible();
    expect(within(left()).getByRole('combobox', { name: 'Alex, left Minus' })).toBeVisible();
  });

  it('shows each side\'s actions in the user\'s format', async () => {
    renderWithProviders(<TapGestures
      settings={ { ...getSettings(), temperatureFormat: 'celsius' } }
      updateSettings={ vi.fn() }/>);
    expect(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' })).toHaveTextContent('Cooler');
    await waitFor(() => expect(within(left()).getByRole('combobox', { name: 'Alex, left Double tap Step' })).toHaveTextContent('0.6°C'));
    expect(within(left()).getByRole('combobox', { name: 'Alex, left Quad tap' })).toHaveTextContent('Switch base position');
    expect(screen.getByRole('group', { name: 'Right side taps' })).toBeVisible();
  });

  it('saves the whole action when the action changes', async () => {
    const updateSettings = vi.fn();
    renderWithProviders(<TapGestures
      settings={ getSettings() }
      updateSettings={ updateSettings }/>);
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' }));
    await userEvent.click(screen.getByRole('option', { name: 'Set temperature' }));
    expect(updateSettings).toHaveBeenCalledWith({ left: { taps: { doubleTap: { type: 'set_temperature', temperatureF: 80 } } } });
  });

  it('starts a new step at one level for level users', async () => {
    const updateSettings = vi.fn();
    renderWithProviders(<TapGestures
      settings={ { ...getSettings(), temperatureFormat: 'level' } }
      updateSettings={ updateSettings }/>);
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Quad tap' }));
    await userEvent.click(screen.getByRole('option', { name: 'Warmer' }));
    expect(updateSettings).toHaveBeenCalledWith({
      left: { taps: { quadTap: { type: 'temperature', change: 'increment', amount: 2.75 } } },
    });
  });

  it('saves a set temperature from its stepper', () => {
    const settings = structuredClone(getSettings());
    settings.left.taps.quadTap = { type: 'set_temperature', temperatureF: 80 };
    settings.temperatureFormat = 'fahrenheit';
    const updateSettings = vi.fn();
    renderWithProviders(<TapGestures
      settings={ settings }
      updateSettings={ updateSettings }/>);
    expect(within(left()).getByText('Also turns the side on.')).toBeVisible();
    fireEvent.click(within(left()).getByRole('button', { name: 'Increase left quad tap temperature' }));
    expect(updateSettings).toHaveBeenCalledWith({ left: { taps: { quadTap: { type: 'set_temperature', temperatureF: 81 } } } });
  });

  it('reads the firmware target and whole steps in a target format', async () => {
    const settings = structuredClone(getSettings());
    settings.left.taps.quadTap = { type: 'set_temperature', temperatureF: 55 };
    settings.temperatureFormat = 'fahrenheit';
    settings.features = { ...settings.features, targetTemperatureLabels: true };
    server.use(http.get('*/deviceStatus', () => HttpResponse.json(getDeviceStatus())));
    renderWithProviders(<TapGestures settings={ settings } updateSettings={ vi.fn() }/>);
    await waitFor(() => expect(within(left()).getByText('50°F')).toBeVisible());
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Plus Step' }));
    expect(screen.getByRole('option', { name: '1 step' })).toBeVisible();
  });

  it('saves a new step', async () => {
    const updateSettings = vi.fn();
    renderWithProviders(<TapGestures
      settings={ { ...getSettings(), temperatureFormat: 'fahrenheit' } }
      updateSettings={ updateSettings }/>);
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Triple tap Step' }));
    await userEvent.click(screen.getByRole('option', { name: '3°F' }));
    expect(updateSettings).toHaveBeenCalledWith({
      left: { taps: { tripleTap: { type: 'temperature', change: 'increment', amount: 3 } } },
    });
  });

  it('saves a snooze length', async () => {
    const settings = structuredClone(getSettings());
    settings.left.taps.quadTap = { type: 'alarm', behavior: 'snooze', snoozeDuration: 90, inactiveAlarmBehavior: 'power' };
    const updateSettings = vi.fn();
    renderWithProviders(<TapGestures
      settings={ settings }
      updateSettings={ updateSettings }/>);
    const snooze = within(left()).getByRole('combobox', { name: 'Alex, left Quad tap Snooze' });
    expect(snooze).toHaveTextContent('1.5 min');
    await userEvent.click(snooze);
    await userEvent.click(screen.getByRole('option', { name: '5 min' }));
    expect(updateSettings).toHaveBeenCalledWith({
      left: { taps: { quadTap: { type: 'alarm', behavior: 'snooze', snoozeDuration: 300, inactiveAlarmBehavior: 'power' } } },
    });
  });

  it('offers the base only when one is set up, and explains a base action without one', async () => {
    base(false);
    const settings = structuredClone(getSettings());
    settings.left.taps.quadTap = { type: 'base_control', behavior: 'toggle_preset' };
    renderWithProviders(<TapGestures
      settings={ settings }
      updateSettings={ vi.fn() }/>);
    expect(await within(left()).findByText('No adjustable base is set up, so this does nothing.')).toBeVisible();
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' }));
    expect(screen.queryByRole('option', { name: 'Switch base position' })).not.toBeInTheDocument();
  });

  it('does not show the no-base note while the base status is loading', async () => {
    server.use(http.get('*/api/base-control', () => new Promise(() => {})));
    const settings = structuredClone(getSettings());
    settings.left.taps.quadTap = { type: 'base_control', behavior: 'toggle_preset' };
    renderWithProviders(<TapGestures
      settings={ settings }
      updateSettings={ vi.fn() }/>);
    expect(within(left()).queryByText('No adjustable base is set up, so this does nothing.')).not.toBeInTheDocument();
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' }));
    expect(screen.getByRole('option', { name: 'Switch base position' })).toBeInTheDocument();
  });

  it('names every select with its side', () => {
    const settings = structuredClone(getSettings());
    settings.right.taps.quadTap = { type: 'alarm', behavior: 'snooze', snoozeDuration: 90, inactiveAlarmBehavior: 'power' };
    renderWithProviders(<TapGestures
      settings={ settings }
      updateSettings={ vi.fn() }/>);
    expect(screen.getByRole('combobox', { name: 'Sam, right Quad tap Snooze' })).toBeVisible();
    expect(screen.getAllByRole('combobox', { name: 'Sam, right Double tap' })).toHaveLength(1);
    expect(screen.getAllByRole('combobox', { name: 'Alex, left Double tap Step' })).toHaveLength(1);
  });

  it('offers the base when one is set up', async () => {
    base(true);
    renderWithProviders(<TapGestures
      settings={ getSettings() }
      updateSettings={ vi.fn() }/>);
    await userEvent.click(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' }));
    expect(await screen.findByRole('option', { name: 'Switch base position' })).toBeInTheDocument();
  });

  it('shows no controls for a side whose taps could not be read', () => {
    const settings = structuredClone(getSettings()) as unknown as { left: { taps?: unknown } };
    delete settings.left.taps;
    renderWithProviders(<TapGestures
      settings={ settings as unknown as ReturnType<typeof getSettings> }
      updateSettings={ vi.fn() }/>);
    expect(within(left()).getByText('Could not read this side\'s tap actions.')).toBeVisible();
    expect(within(left()).queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('locks the controls while a save runs', () => {
    useAppStore.setState({ isUpdating: true });
    renderWithProviders(<TapGestures
      settings={ getSettings() }
      updateSettings={ vi.fn() }/>);
    expect(within(left()).getByRole('combobox', { name: 'Alex, left Double tap' })).toHaveAttribute('aria-disabled', 'true');
  });

  it('leaves the Pod 5 cover buttons to their own card and does not point to Features', async () => {
    server.use(http.get('*/api/deviceStatus', () => HttpResponse.json({ ...getDeviceStatus(), hubVersion: 'Pod 5', coverVersion: 'Pod 5' })));
    renderWithProviders(<TapGestures
      settings={ getSettings() }
      updateSettings={ vi.fn() }/>);
    await screen.findByRole('group', { name: 'Left side taps' });
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText(/Features|Pod 5 cover/)).not.toBeInTheDocument();
  });
});
