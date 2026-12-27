import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EPIPE',
  '57P01', // admin_shutdown
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now (e.g., Cloud SQL waking from scale-to-zero)
  '08000', // connection_exception
  '08003', // connection_does_not_exist
  '08006', // connection_failure
]);

export function isTransientPgConnectionError(err: unknown): boolean {
  const seen = new Set<unknown>();
  let curr: unknown = err;
  while (curr && typeof curr === 'object' && !seen.has(curr)) {
    seen.add(curr);
    const rec = curr as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof rec.code === 'string' && TRANSIENT_PG_CODES.has(rec.code)) {
      return true;
    }
    if (
      typeof rec.message === 'string' &&
      /connection terminated|connection timeout|timeout expired|socket hang up|econnreset|econnrefused|database system is starting up/i.test(
        rec.message,
      )
    ) {
      return true;
    }
    curr = rec.cause;
  }
  return false;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export const createPool = () => {
  if (!global._postgresPool) {
    const poolInstance = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 30_000,
      idleTimeoutMillis: 10_000,
      maxLifetimeSeconds: 180,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5_000,
      allowExitOnIdle: false,
    });

    poolInstance.on('error', (err) => {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn('Idle SQL pool client reset:', reason);
    });

    // Transparently retry promise-based queries (used by Drizzle ORM) when Cloud SQL
    // drops an idle socket or is waking up from scale-to-zero.
    const rawQuery = poolInstance.query.bind(poolInstance) as (...args: unknown[]) => unknown;
    poolInstance.query = ((...args: unknown[]) => {
      const lastArg = args[args.length - 1];
      if (typeof lastArg === 'function') {
        return rawQuery(...args);
      }
      const delays = [250, 800, 2000];
      const exec = async () => {
        for (let attempt = 0; ; attempt++) {
          try {
            return await (rawQuery(...args) as Promise<unknown>);
          } catch (err) {
            if (attempt < delays.length && isTransientPgConnectionError(err)) {
              if (attempt >= 1) {
                const reason = err instanceof Error ? err.message : String(err);
                console.warn(
                  `Transient SQL connection error (attempt ${attempt + 1}/${delays.length + 1}); retrying in ${delays[attempt]}ms: ${reason}`,
                );
              }
              await sleep(delays[attempt]);
              continue;
            }
            throw err;
          }
        }
      };
      return exec();
    }) as typeof poolInstance.query;

    global._postgresPool = poolInstance;
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
