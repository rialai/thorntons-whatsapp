import express from 'express';
import webhookRouter from './routes/webhook';
import { getConfig } from './config/env';

const app = express();

app.use(express.json());
app.use(webhookRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

const config = getConfig();
app.listen(config.port, () => {
  console.log(`WhatsApp bot listening on port ${config.port}`);
});

export default app;
