import { createApp } from './app.js';
import { config } from './config.js';
import { verifyMailer } from './lib/mailer.js';

createApp().listen(config.port, () => console.log(`CleanOps API on http://localhost:${config.port}`));
verifyMailer();
