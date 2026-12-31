import { buildApp } from './app';

const { app, ctx } = await buildApp();
const shutdown = async (sig: string) => { app.log.info({ sig }, 'shutting down'); await app.close(); ctx.db.close(); process.exit(0); };
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
await app.listen({ port: ctx.env.PORT, host: ctx.env.HOST });
app.log.info(`API ready · provisioning=${ctx.provisioner.mode} · docs at ${ctx.env.API_URL}/docs`);
