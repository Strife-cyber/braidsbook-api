import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;

beforeAll(async () => {
  t = await startTestApp();
});
afterAll(() => t.stop());

test('active announcements are public, newest first, with ordered pictures', async () => {
  expect((await t.get('announcements')).json()).toEqual([]);

  const add = async (title: string, createdAt: string, active = true) => {
    const id = uuidv7();
    await t.sql`INSERT INTO announcements (id, title, body, closing_text, active, created_at)
      VALUES (${id}, ${title}, 'Body', 'Bye', ${active}, ${createdAt})`;
    return id;
  };
  const older = await add('Older', '2026-01-01T00:00:00Z');
  await add('Newer', '2026-02-01T00:00:00Z');
  await add('Hidden', '2026-03-01T00:00:00Z', false);
  const second = await t.fixtures.file();
  const first = await t.fixtures.file();
  await t.sql`INSERT INTO announcement_images (announcement_id, position, file_id)
    VALUES (${older}, 2, ${second.id}), (${older}, 1, ${first.id})`;

  const res = await t.get('announcements');
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual([
    expect.objectContaining({ title: 'Newer', images: [] }),
    {
      id: older,
      title: 'Older',
      body: 'Body',
      closingText: 'Bye',
      createdAt: '2026-01-01T00:00:00.000Z',
      images: [first.url, second.url],
    },
  ]);
});
