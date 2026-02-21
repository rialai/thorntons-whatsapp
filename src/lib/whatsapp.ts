import axios from 'axios';
import { getConfig, getWhatsappApiBase } from '../config/env';

type SendTextParams = {
  to: string;
  message: string;
};

export async function sendTextMessage({ to, message }: SendTextParams): Promise<void> {
  const config = getConfig();
  const url = `${getWhatsappApiBase()}/${config.phoneNumberId}/messages`;

  await axios.post(
    url,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body: message },
    },
    {
      headers: {
        Authorization: `Bearer ${config.whatsappToken}`,
        'Content-Type': 'application/json',
      },
    },
  );
}

type Button = {
  id: string;
  title: string;
};

type SendButtonsParams = {
  to: string;
  body: string;
  buttons: Button[];
};

export async function sendButtonsMessage({ to, body, buttons }: SendButtonsParams): Promise<void> {
  const config = getConfig();
  const url = `${getWhatsappApiBase()}/${config.phoneNumberId}/messages`;

  await axios.post(
    url,
    {
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: buttons.map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title },
          })),
        },
      },
    },
    {
      headers: {
        Authorization: `Bearer ${config.whatsappToken}`,
        'Content-Type': 'application/json',
      },
    },
  );
}
