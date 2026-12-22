import { uuidv7 } from 'uuidv7';

// Test files run in parallel on one Redis; a prefix each keeps their rate limits apart.
process.env.REDIS_KEY_PREFIX = `test-${uuidv7()}`;
