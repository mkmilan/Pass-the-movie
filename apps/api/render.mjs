// First deploy only. Expose liveness while Atlas access is being provisioned.
// Never start the movie router without the full server configuration.
if (process.env.PTM_DATABASE_ONLY === 'true' && !process.env.MONGODB_URI) {
  const { createApp } = await import('./app.mjs');
  const { isIPv4 } = await import('node:net');
  const server = createApp(null, () => false).listen(Number(process.env.PORT || 4000), '0.0.0.0');
  console.log('Awaiting Atlas configuration. Movie routes disabled.');
  process.once('SIGTERM', () => server.close());
  if (process.env.PTM_CHECK_EGRESS === 'true') {
    try {
      const response = await fetch('https://www.cloudflare.com/cdn-cgi/trace', {
        redirect: 'error', signal: AbortSignal.timeout(5000)
      });
      const address = /^ip=(.+)$/m.exec(await response.text())?.[1];
      if (response.ok && isIPv4(address)) console.log('Observed outbound IPv4:', address);
    } catch { console.warn('Outbound check unavailable'); }
  }
} else {
  await import('./server.mjs');
}
