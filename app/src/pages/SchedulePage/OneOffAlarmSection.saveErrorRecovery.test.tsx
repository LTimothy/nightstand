import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import { useAppStore } from '@state/appStore.tsx';
import OneOffAlarmSection from './OneOffAlarmSection';

// This test deliberately makes the one-time alarm save reject. The app
// catches it, but the rejected request can be reported as a transient
// unhandled rejection depending on timing; swallow that expected rejection
// so it does not fail the run. Pattern copied from
// ControlTempPage.tempRevertOnError.test.tsx.
function swallowRejection(event: PromiseRejectionEvent) {
  event.preventDefault();
}

// Regression: when the one-time alarm save fails, the local `saving` state
// must clear (finally runs regardless of the catch) so the button is usable
// again rather than stuck showing a spinner forever.
describe('OneOffAlarmSection save error recovery', () => {
  beforeEach(() => {
    window.addEventListener('unhandledrejection', swallowRejection);
    useAppStore.getState().setSide('left');
  });
  afterEach(() => window.removeEventListener('unhandledrejection', swallowRejection));

  it('clears the saving state and re-enables the button when the save POST fails', async () => {
    server.use(
      http.post('*/settings', () => new HttpResponse(null, { status: 500 })),
    );

    const { user } = renderWithProviders(<OneOffAlarmSection />, { initialRoute: '/schedules' });

    await user.click(await screen.findByRole('switch', { name: 'Enable one-time alarm' }));
    fireEvent.change(screen.getByLabelText('Ring at'), { target: { value: '2099-01-02T07:30' } });
    await user.click(screen.getByRole('button', { name: 'Save one-time alarm' }));

    // After the failed save settles, the button must return to its normal,
    // enabled state - not remain stuck in the saving spinner.
    const savedAgain = await screen.findByRole('button', { name: 'Save one-time alarm' }) as HTMLButtonElement;
    await waitFor(() => expect(savedAgain.disabled).toBe(false), { timeout: 3000 });
    expect(screen.getByRole('alert')).toHaveTextContent(/Could not save/);
  });

  async function save(user: ReturnType<typeof renderWithProviders>['user']) {
    await user.click(await screen.findByRole('switch', { name: 'Enable one-time alarm' }));
    fireEvent.change(screen.getByLabelText('Ring at'), { target: { value: '2099-01-02T07:30' } });
    await user.click(screen.getByRole('button', { name: 'Save one-time alarm' }));
  }

  function holdSettingsPost(fail: boolean) {
    let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    const state = { posted: false, answered: false };
    server.use(http.post('*/settings', async () => {
      state.posted = true;
      await gate;
      state.answered = true;
      return fail ? new HttpResponse(null, { status: 500 }) : HttpResponse.json({});
    }));
    return { state, release: () => release() };
  }

  it('drops the save error when the side changes', async () => {
    server.use(http.post('*/settings', () => new HttpResponse(null, { status: 500 })));
    const { user } = renderWithProviders(<OneOffAlarmSection />, { initialRoute: '/schedules' });
    await save(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not save/);
    act(() => useAppStore.getState().setSide('right'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  for (const fail of [true, false]) {
    it(`shows nothing on the other side when a ${fail ? 'failed' : 'successful'} save lands after a side switch`, async () => {
      const { state, release } = holdSettingsPost(fail);
      const { user } = renderWithProviders(<OneOffAlarmSection />, { initialRoute: '/schedules' });
      await save(user);
      await waitFor(() => expect(state.posted).toBe(true));
      act(() => useAppStore.getState().setSide('right'));
      release();
      await waitFor(() => expect(state.answered).toBe(true));
      // Let the refetch and the save's last state updates land.
      await act(() => new Promise(resolve => setTimeout(resolve, 200)));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  }
});
