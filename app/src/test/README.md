# Testing the app

How to write and run the app's unit and component tests. Run the suite from
`app/` with `npm test` (`vitest run`).

| To test | Use |
| --- | --- |
| One component | `renderWithProviders(<Component />, { initialRoute })` from `@test/renderWithProviders` |
| The whole app from a starting route, for cross-page or conditional-navigation tests | `renderApp(route)` |
| A different response from one endpoint, for one test | `server.use(http.get(...))`, with `server` from `@test/setup` |

`renderWithProviders` wraps the component in the app's real provider stack
(React Query, theme, date localization, app store, router) and returns
`{ user, queryClient, ...RTL }`.

The harness runs under jsdom with one MSW server (`src/test/setup.ts`) that
serves the same mock `handlers` as the hosted demo:

- It listens with `onUnhandledRequest: 'error'`, so a request with no matching
  handler fails the test instead of silently returning nothing.
- Handlers reset after every test, so one test's `server.use` override can't
  leak into the next.

Put tests next to the component they cover, as `*.test.tsx`. An example,
adapted from `RevertToStockRow.test.tsx`:

```tsx
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { renderWithProviders } from '@test/renderWithProviders';
import { server } from '@test/setup';
import RevertToStockRow from './RevertToStockRow';

it('closes the confirm dialog on Cancel and fires no request', async () => {
  let reverted = false;
  server.use(
    http.post('*/update/switch-to-upstream', () => {
      reverted = true;
      return HttpResponse.json({});
    }),
  );

  const { user } = renderWithProviders(<RevertToStockRow runningVersion="3.0.0" />);

  await user.click(screen.getByText('Switch to upstream free-sleep'));
  expect(await screen.findByRole('dialog')).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(reverted).toBe(false);
});
```
