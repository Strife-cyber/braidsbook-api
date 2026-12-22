import 'reflect-metadata';
import { uuidv7 } from 'uuidv7';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { startTestApp } from './support/fixtures.js';

let t: Awaited<ReturnType<typeof startTestApp>>;
let hairdresser: { id: string };
let salon: { id: string; ownerId: string };

beforeAll(async () => {
  t = await startTestApp();
  hairdresser = await t.fixtures.hairdresser();
  salon = await t.fixtures.salon();
});

afterAll(() => t.stop());

async function addTo(kind: 'hairdressers' | 'salons', mimeType = 'image/webp') {
  const file = await t.fixtures.file(undefined, mimeType);
  if (kind === 'hairdressers') {
    await t.sql`INSERT INTO hairdresser_photos (hairdresser_id, file_id) VALUES (${hairdresser.id}, ${file.id})`;
  } else {
    await t.sql`INSERT INTO salon_photos (salon_id, file_id) VALUES (${salon.id}, ${file.id})`;
  }
  return file;
}

// The two galleries follow the same rules, each with its own owner.
for (const kind of ['hairdressers', 'salons'] as const) {
  const isSalon = kind === 'salons';
  const role = isSalon ? 'salon_owner' : 'hairdresser';
  const id = () => (isSalon ? salon.id : hairdresser.id);
  const owner = () => ({ userId: isSalon ? salon.ownerId : hairdresser.id, role }) as const;

  test(`${kind}: the gallery is public, in upload order, and paged`, async () => {
    const photo = await addTo(kind);
    const video = await addTo(kind, 'video/mp4');
    const res = await t.get(`${kind}/${id()}/gallery`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      items: [
        {
          id: photo.id,
          type: 'image',
          url: photo.url,
          mimeType: 'image/webp',
          uploadedAt: expect.any(String),
        },
        expect.objectContaining({ id: video.id, type: 'video', mimeType: 'video/mp4' }),
      ],
      total: 2,
      hasNext: false,
    });
    const page = (await t.get(`${kind}/${id()}/gallery?limit=1`)).json();
    expect(page).toMatchObject({ total: 2, hasNext: true });
    expect((await t.get(`${kind}/${id()}/gallery?limit=0`)).statusCode).toBe(422);
    expect((await t.get(`${kind}/${uuidv7()}/gallery`)).statusCode).toBe(404);
  });

  test(`${kind}: only the owner deletes a photo, and the file row stays`, async () => {
    const photo = await addTo(kind);
    const url = `${kind}/${id()}/gallery/${photo.id}`;
    const status = async (as?: Parameters<typeof t.call>[2]) =>
      (await t.call('DELETE', url, as)).statusCode;

    expect(await status()).toBe(401);
    expect(await status({ userId: uuidv7(), role: 'client' })).toBe(403);
    expect(await status({ userId: uuidv7(), role })).toBe(403);
    expect(await status(owner())).toBe(204);
    expect(await status(owner())).toBe(404);
    expect(await t.sql`SELECT 1 FROM files WHERE id = ${photo.id}`).toHaveLength(1);
    const bad = await t.call('DELETE', `${kind}/${id()}/gallery/nope`, owner());
    expect(bad.statusCode).toBe(422);
  });
}

test('deleting from an unknown salon is not found', async () => {
  const res = await t.call('DELETE', `salons/${uuidv7()}/gallery/${uuidv7()}`, {
    userId: salon.ownerId,
    role: 'salon_owner',
  });
  expect(res.statusCode).toBe(404);
});
