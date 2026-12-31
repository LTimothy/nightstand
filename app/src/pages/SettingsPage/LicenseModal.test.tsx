import { expect, test } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import license from '../../../../LICENSE.md?raw';
import LicenseModal from './LicenseModal';
import { THIRD_PARTY_LICENSES } from './thirdPartyLicenses';

// GitHub names the license only while the file holds nothing else.
test('LICENSE.md is the MIT text with both copyright lines', () => {
  const [title, copyright, permission, ...rest] = license.trim().split('\n\n');
  expect(title).toBe('MIT License');
  expect(copyright).toBe('Copyright (c) 2025 Your Name or Project Name\nCopyright (c) 2026 Nightstand contributors');
  expect(permission).toMatch(/^Permission is hereby granted/);
  expect(rest).toHaveLength(2);
});

test('Settings links every third-party license', () => {
  render(<LicenseModal />);
  fireEvent.click(screen.getByRole('button', { name: 'Third-party licenses' }));
  expect(screen.getAllByRole('link').map(link => link.getAttribute('href')))
    .toEqual(THIRD_PARTY_LICENSES.map(({ file }) => `/licenses/${file}`));
});
