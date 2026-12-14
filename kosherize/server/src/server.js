import crypto from 'node:crypto';
import { createApp } from './app.js';

if (!process.env.AUTH_SECRET) {
  console.warn('AUTH_SECRET is not set: using a random secret, so sign-ins reset when the server restarts.');
  process.env.AUTH_SECRET = crypto.randomBytes(32).toString('hex');
}
const port = Number(process.env.PORT || 3000);
createApp().listen(port, () => console.log(`Kosherize listening on http://localhost:${port}`));
