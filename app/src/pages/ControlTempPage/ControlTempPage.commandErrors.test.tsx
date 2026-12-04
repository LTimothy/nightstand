import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { useAppStore } from '@state/appStore.tsx';
import ControlTempPage from './ControlTempPage';
import { useControlTempStore } from './controlTempStore';

function swallowRejection(event: PromiseRejectionEvent) {
  event.preventDefault();
}

const notConnected = () => HttpResponse.json(
  { error: { message: 'Pod hardware is not connected. Try again in a moment.' } },
  { status: 503 },
);

describe('Bed control errors', () => {
  beforeEach(() => {
    window.addEventListener('unhandledrejection', swallowRejection);
    useAppStore.setState({ side: 'left', isUpdating: false });
    useControlTempStore.setState({ commandError: undefined, deviceStatus: undefined, pendingEdits: 0 });
  });
  afterEach(() => window.removeEventListener('unhandledrejection', swallowRejection));

  it('shows the server message when a power change fails and clears it on the next success', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    const button = await screen.findByRole('button', { name: /^Turn (on|off)$/ });
    server.use(http.post('*/deviceStatus', notConnected));
    await user.click(button);
    expect(await screen.findByText('Pod hardware is not connected. Try again in a moment.')).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });

    server.use(http.post('*/deviceStatus', () => new HttpResponse(null, { status: 204 })));
    await user.click(await screen.findByRole('button', { name: /^Turn (on|off)$/ }));
    await waitFor(() => expect(screen.queryByText(/Pod hardware is not connected/)).not.toBeInTheDocument());
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
  });

  it('falls back to a plain message when the server sends none', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    const button = await screen.findByRole('button', { name: /^Turn (on|off)$/ });
    server.use(http.post('*/deviceStatus', () => new HttpResponse(null, { status: 500 })));
    await user.click(button);
    expect(await screen.findByText('Could not reach the Pod. Try again.')).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
  });

  it('shows the server message when a temperature change fails', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    await screen.findByRole('heading', { name: '+1' });
    server.use(http.post('*/deviceStatus', notConnected));
    await user.click(screen.getByRole('button', { name: 'Warmer' }));
    expect(await screen.findByText('Pod hardware is not connected. Try again in a moment.', undefined, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
  });

  function holdFailingPost() {
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const state = { posted: false };
    server.use(http.post('*/deviceStatus', async () => {
      state.posted = true;
      await gate;
      return notConnected();
    }));
    return { state, release: () => release() };
  }

  it('shows no power error on the other side when it lands after a side switch', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    const button = await screen.findByRole('button', { name: /^Turn (on|off)$/ });
    const before = useControlTempStore.getState().deviceStatus?.left?.isOn;
    expect(typeof before).toBe('boolean');
    const { state, release } = holdFailingPost();
    await user.click(button);
    await waitFor(() => expect(state.posted).toBe(true));
    act(() => useAppStore.getState().setSide('right'));
    release();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
    expect(screen.queryByText(/Pod hardware is not connected/)).not.toBeInTheDocument();
    // The failed left write still undoes its optimistic power state.
    await waitFor(() => expect(useControlTempStore.getState().deviceStatus?.left?.isOn).toBe(before));
  });

  it('keeps an error on the other side when an earlier save lands after a side switch', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    const button = await screen.findByRole('button', { name: /^Turn (on|off)$/ });
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const state = { posted: false };
    server.use(http.post('*/deviceStatus', async () => {
      state.posted = true;
      await gate;
      return new HttpResponse(null, { status: 204 });
    }));
    await user.click(button);
    await waitFor(() => expect(state.posted).toBe(true));
    act(() => useAppStore.getState().setSide('right'));
    act(() => useControlTempStore.getState().setCommandError('The right side failed.'));
    release();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
    expect(screen.getByText('The right side failed.')).toBeInTheDocument();
  });

  it('shows no temperature error on the other side when it lands after a side switch', async () => {
    const { user } = renderWithProviders(<ControlTempPage />, { initialRoute: '/' });
    await screen.findByRole('heading', { name: '+1' });
    const rightTarget = useControlTempStore.getState().deviceStatus?.right?.targetTemperatureF;
    expect(typeof rightTarget).toBe('number');
    const { state, release } = holdFailingPost();
    await user.click(screen.getByRole('button', { name: 'Warmer' }));
    await waitFor(() => expect(state.posted).toBe(true), { timeout: 5000 });
    act(() => useAppStore.getState().setSide('right'));
    release();
    await waitFor(() => expect(useAppStore.getState().isUpdating).toBe(false), { timeout: 5000 });
    expect(screen.queryByText(/Pod hardware is not connected/)).not.toBeInTheDocument();
    expect(useControlTempStore.getState().deviceStatus?.right?.targetTemperatureF).toBe(rightTarget);
  });
});
