/* tests/panel.unit.test.ts — /api/panel: nobody but the owner gets in (the full sign-in checks are in clients.unit.test.ts). */
import { expect, spyOn, test } from 'bun:test';
import { GET, POST } from '../api/panel.ts';

test('no sign-in, no panel, and the database is never asked', async () => {
  const asked = spyOn(globalThis, 'fetch');
  for (const body of [{ action: 'read' }, { token: 'x.y.z', action: 'tap', tap: 'kill' }]) {
    const r = await POST(new Request('https://x/api/panel', { method: 'POST', body: JSON.stringify(body) }));
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500);
  }
  expect(asked.mock.calls.filter(([u]) => String(u).includes('supabase'))).toEqual([]);
  expect(GET().status).toBe(405);
  asked.mockRestore();
});
