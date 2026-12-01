import { listClientIds, loadClient, readEnv, type ClientConfig, type Env } from './config.js';
import { openDb, type Db } from './db/index.js';
import { scope, type ClientScope } from './db/scoped.js';

export interface App {
  env: Env;
  db: Db;
  clients: Map<string, ClientConfig>;
  client(id: string): { config: ClientConfig; scope: ClientScope };
}

export function openApp(env: Env = readEnv()): App {
  const db = openDb(env.dbPath);
  const clients = new Map(listClientIds().map((id) => [id, loadClient(id)]));
  return {
    env, db, clients,
    client(id) {
      const config = clients.get(id);
      if (!config) throw new Error(`Unknown client "${id}". Known: ${[...clients.keys()].join(', ')}`);
      return { config, scope: scope(db, id) };
    },
  };
}
