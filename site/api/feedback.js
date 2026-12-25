const crypto = require('crypto');
const { ready, redis, person } = require('./_store');

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

function isOwner(request) {
  const key = process.env.ADMIN_KEY;
  if (!key || key.length < 12) return false;
  const hash = (value) => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(hash(request.headers.authorization || ''), hash(`Bearer ${key}`));
}

module.exports = async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  if (!ready) return response.status(503).json({ error: 'No database connected' });

  if (request.method === 'GET') {
    // A few wrong keys lock the address out for the rest of the hour.
    const tries = `tries:${person(request)}`;
    if (Number(await redis('GET', tries)) >= 10) return response.status(429).json({ error: 'Too many tries' });
    if (!isOwner(request)) {
      await redis('INCR', tries);
      await redis('EXPIRE', tries, '3600');
      return response.status(401).json({ error: 'Wrong key' });
    }
    return response.status(200).json((await redis('LRANGE', 'feedback', '0', '499')).map((item) => JSON.parse(item)));
  }
  if (request.method !== 'POST') return response.status(405).json({ error: 'Not allowed' });

  const body = request.body || {};
  if (body.website) return response.status(200).json({ ok: true }); // filled in only by bots
  const message = text(body.message, 3000);
  if (message.length < 10) return response.status(400).json({ error: 'The message is too short' });

  const key = `sent:${person(request)}`;
  const sent = await redis('INCR', key);
  if (sent === 1) await redis('EXPIRE', key, '3600');
  if (sent > 5) return response.status(429).json({ error: 'Too many messages' });

  await redis('LPUSH', 'feedback', JSON.stringify({
    at: new Date().toISOString(), type: body.type === 'idea' ? 'idea' : 'problem',
    product: text(body.product, 60), message, contact: text(body.contact, 200), system: text(body.system, 300)
  }));
  await redis('LTRIM', 'feedback', '0', '1999');
  response.status(200).json({ ok: true });
};
