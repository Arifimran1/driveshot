const { ready, redis, person } = require('./_store');

module.exports = async (request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  if (!ready) return response.status(503).json({ error: 'No database connected' });
  if (request.method === 'POST') {
    const isNew = await redis('SET', `visit:${person(request)}`, '1', 'NX', 'EX', '86400');
    if (isNew) return response.status(200).json({ visitors: await redis('INCR', 'visitors') });
  }
  response.status(200).json({ visitors: Number(await redis('GET', 'visitors')) || 0 });
};
