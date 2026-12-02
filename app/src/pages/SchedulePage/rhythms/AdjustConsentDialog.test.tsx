import { expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdjustConsentDialog from './AdjustConsentDialog';

const open = (over = {}) => {
  const props = { side: 'left' as const, format: 'fahrenheit' as const, busy: false, error: '', onTurnOn: vi.fn(), onClose: vi.fn(), ...over };
  render(<AdjustConsentDialog { ...props }/>);
  return props;
};

it('says what it does before anything is added, starting on the heading', () => {
  open();
  const dialog = screen.getByRole('dialog', { name: 'Adjust automatically, left side' });
  expect(screen.getByRole('heading', { name: 'Adjust automatically, left side' })).toHaveFocus();
  expect(within(dialog).getAllByRole('listitem')).toHaveLength(6);
  expect(within(dialog).getByText('It never adds a temperature above 96°F.')).toBeInTheDocument();
  expect(within(dialog).getByText(/Review or undo any change from the history\.$/)).toBeInTheDocument();
  expect(within(dialog).getByText('This aims for fewer hand changes. It does not claim better sleep.')).toBeInTheDocument();
});

it.each([
  ['fahrenheit', 'up to 3°F on'], ['celsius', 'up to 1.7°C on'], ['level', 'up to 3°F (1.1 levels) on'],
  ['fahrenheitTarget', 'up to 3°F on'], ['celsiusTarget', 'up to 1.7°C on'],
] as const)('states the size cap in %s', (format, cap) => {
  open({ format });
  const [size] = within(screen.getByRole('dialog')).getAllByRole('listitem');
  expect(size).toHaveTextContent(cap);
  expect(size).not.toHaveTextContent(/steps/);
});

it('turns on only from Turn on', async () => {
  const props = open();
  await userEvent.click(screen.getByRole('button', { name: 'Not now' }));
  expect(props.onClose).toHaveBeenCalledOnce();
  expect(props.onTurnOn).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
  expect(props.onTurnOn).toHaveBeenCalledOnce();
});

it('ignores Turn on while saving and shows a failed save', async () => {
  const props = open({ busy: true, error: 'Could not save Adjust automatically. Try again.' });
  await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
  expect(props.onTurnOn).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Turn on' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('button', { name: 'Not now' })).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByRole('alert')).toHaveTextContent('Could not save Adjust automatically. Try again.');
});
