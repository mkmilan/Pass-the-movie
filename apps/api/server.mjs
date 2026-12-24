import mongoose from 'mongoose';
import { parseApiConfig } from '../../packages/server/config.mjs';
import { createApp } from './app.mjs';
import { cloudConfig } from '../../packages/server/cloud-config.mjs';
import { singleSceneConfig } from '../../packages/server/single-scene-config.mjs';
import { sceneCollections, ensureSceneIndexes } from '../../packages/server/scene-db.mjs';
import { createStorage } from '../../packages/server/storage.mjs';

async function start() {
  const config = parseApiConfig(process.env);
  const deployment = cloudConfig(process.env) || singleSceneConfig(process.env);
  await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 10 });
  let scene = null;
  if (process.env.PTM_DATABASE_ONLY === 'true') {
    if (deployment || mongoose.connection.db.databaseName !== 'pass_the_movie_beta') {
      throw new Error('INVALID_DATABASE_ONLY_CONFIGURATION');
    }
    await ensureSceneIndexes(sceneCollections(mongoose.connection.db));
    console.log('Database indexes ready. Movie routes disabled.');
  }
  if (process.env.PTM_MONGO_PILOT === 'true') {
    if(deployment||process.env.PTM_DATABASE_ONLY==='true')throw Error('CONFLICTING_MODES');
    const {pilot}=await import('./pilot.mjs');
    scene=await pilot(mongoose.connection,config,process.env);
  }
  if (deployment) {
    const collections = sceneCollections(mongoose.connection.db);
    await ensureSceneIndexes(collections);
    const storage = createStorage(deployment);
    await storage.ready();
    scene = { config: {...deployment,pushKey:process.env.PTM_VAPID_PUBLIC_KEY}, collections, client: mongoose.connection.getClient(), storage };
  }
  const app = createApp(scene, async () => {
    if (mongoose.connection.readyState !== 1) return false;
    return (await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 })).ok === 1;
  });
  const server = app.listen(config.port, config.host, () => console.log('API listening (public launch disabled)'));
  server.requestTimeout = 25000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;
  server.on('error', async () => {
    console.error('API_LISTEN_FAILED');
    scene?.storage.close();
    await mongoose.disconnect();
    process.exitCode = 1;
  });
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    server.close(async () => {
      try { scene?.storage.close(); await mongoose.disconnect(); }
      catch { process.exitCode = 1; }
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
start().catch(async () => {
  console.error('API_STARTUP_FAILED: check local database and environment configuration');
  await mongoose.disconnect().catch(() => {});
  process.exitCode = 1;
});
