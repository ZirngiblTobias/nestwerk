'use strict';

/** Einstiegspunkt: `npm start` bzw. `node server.js` */

const path = require('node:path');
const { createApp } = require('./src/create-app');

const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dbPath: process.env.DB_PATH || path.join(__dirname, 'data', 'nestwerk.db'),
  timeZone: process.env.APP_TIMEZONE || 'Europe/Berlin',
  secureCookies: process.env.COOKIE_SECURE === 'true',
  trustProxy: process.env.TRUST_PROXY === 'true'
};

const { app, db } = createApp(config);

const server = app.listen(config.port, config.host, () => {
  console.log(`Nestwerk läuft auf http://${config.host}:${config.port} (Zeitzone ${config.timeZone})`);
  console.log(`Datenbank: ${config.dbPath}`);
});

function shutdown(signal) {
  console.log(`${signal} empfangen, fahre herunter …`);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
