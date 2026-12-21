import type { Db } from './db.module.js';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
