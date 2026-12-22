import { add, asDate, type Ctx, orNull, readAll, text } from '../lib.js';
import { COUNTRIES } from '../shared.js';

export async function importWebsite(ctx: Ctx) {
  const rows = await readAll<Record<string, any>>(ctx, 'SELECT * FROM City ORDER BY id', 'City');
  for (const c of rows) {
    if (!COUNTRIES.includes(c.country)) {
      ctx.report.drop('City', 'country not supported');
      continue;
    }
    const at = asDate(c.created_date);
    const id = ctx.ids.make('city', c.id, at);
    add(ctx, 'cities', {
      id,
      slug: text(c.slug),
      name: text(c.name),
      region: text(c.region),
      country_code: c.country,
      location: `SRID=4326;POINT(${Number(c.longitude)} ${Number(c.latitude)})`,
      radius_km: Math.max(1, Math.round(Number(c.radius_km))),
      hero_file_id: ctx.files.idFor(c.hero_image_url, at),
      published: !!c.is_published,
    });
    for (const language of ['fr', 'en'] as const) {
      const body = orNull(c[`intro_${language}`]);
      if (body) add(ctx, 'city_intros', { city_id: id, language, body });
    }
    ctx.report.keep('City');
  }
}
