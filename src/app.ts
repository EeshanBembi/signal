import { listClientIds, loadClient, readEnv, type ClientConfig, type Env } from './config.js';
import { openDb, type Db } from './db/index.js';
import { scope, type ClientScope } from './db/scoped.js';

export interface App {
  env: Env;
  db: Db;
  clients: Map<string, ClientConfig>;
  client(id: string): { config: ClientConfig; scope: ClientScope };
  /** Re-reads clients/ after a brand is added or edited. */
  reload?(): void;
}

export function openApp(env: Env = readEnv()): App {
  const db = openDb(env.dbPath);
  const clients = new Map<string, ClientConfig>();
  const reload = () => {
    clients.clear();
    for (const id of listClientIds()) clients.set(id, loadClient(id));
  };
  reload();
  return {
    env, db, clients, reload,
    client(id) {
      const config = clients.get(id);
      if (!config) throw new Error(`Unknown client "${id}". Known: ${[...clients.keys()].join(', ')}`);
      return { config, scope: scope(db, id) };
    },
  };
}
