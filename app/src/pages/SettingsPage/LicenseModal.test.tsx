import { expect, test } from 'vitest';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import license from '../../../../LICENSE.md?raw';
import { server } from '@test/setup';
import LicenseModal from './LicenseModal';

// GitHub names the license only while the file holds nothing else.
test('LICENSE.md is the MIT text with both copyright lines', () => {
  const [title, copyright, permission, ...rest] = license.trim().split('\n\n');
  expect(title).toBe('MIT License');
  expect(copyright).toBe('Copyright (c) 2025 Your Name or Project Name\nCopyright (c) 2026 Nightstand contributors');
  expect(permission).toMatch(/^Permission is hereby granted/);
  expect(rest).toHaveLength(2);
});

test('a third-party license opens in the app, with its wrapped lines joined', async () => {
  const text = `MIT License\n\nCopyright (c) 2021 Someone\n\n${'a'.repeat(60)}\nrest of the line\n`;
  server.use(http.get('*/licenses/HeartPy.txt', () => HttpResponse.text(text)));
  render(<QueryClientProvider client={ new QueryClient() }><LicenseModal /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Third-party licenses' }));
  fireEvent.click(screen.getByRole('button', { name: 'HeartPy MIT' }));
  expect(await screen.findByText(/^MIT License/)).toHaveTextContent(`${'a'.repeat(60)} rest of the line`);
});

test('a third-party row says so when its text does not load', async () => {
  server.use(http.get('*/licenses/*', () => new HttpResponse(null, { status: 404 })));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={ client }><LicenseModal /></QueryClientProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Third-party licenses' }));
  fireEvent.click(screen.getByRole('button', { name: /^Expat/ }));
  expect(await screen.findByText('Could not load this license.')).toBeInTheDocument();
});
