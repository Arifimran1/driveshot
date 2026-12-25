// A small client for the Upstash Redis database that Vercel connects.
const crypto = require('crypto');

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(...command) {
  const reply = await fetch(url, {
    method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(command)
  });
  const body = await reply.json();
  if (!reply.ok) throw new Error(body.error);
  return body.result;
}

// Turns the address into a code that changes daily and cannot be read back.
function person(request) {
  const address = request.headers['x-real-ip'] || '';
  const day = new Date().toISOString().slice(0, 10);
  return crypto.createHmac('sha256', token).update(`${day}:${address}`).digest('hex').slice(0, 24);
}

module.exports = { ready: !!(url && token), redis, person };
