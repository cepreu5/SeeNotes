import { OpenRouter } from '@openrouter/sdk';

export default async (req) => {
  if (req.method === 'GET') {
    return Response.json({
      gatewayKey: Boolean(process.env.NETLIFY_AI_GATEWAY_KEY),
      gatewayUrl: Boolean(process.env.NETLIFY_AI_GATEWAY_URL),
      openrouterKey: Boolean(process.env.OPENROUTER_API_KEY),
      openrouterUrl: Boolean(process.env.OPENROUTER_BASE_URL),
    });
  }
  if (req.method !== 'POST') {
    return Response.json({ error: 'Use POST' }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const text = String(body?.text || '').trim().slice(0, 8000);
  if (!text) {
    return Response.json({ error: 'Missing text' }, { status: 400 });
  }

  const client = new OpenRouter({
    apiKey: process.env.OPENROUTER_API_KEY || process.env.NETLIFY_AI_GATEWAY_KEY,
    serverURL: process.env.OPENROUTER_BASE_URL || process.env.NETLIFY_AI_GATEWAY_URL,
  });
  const response = await client.chat.send({
    chatRequest: {
      model: 'deepseek/deepseek-v4.1-flash-1214',
      messages: [
        {
          role: 'system',
          content:
            'Ти си помощник в приложение за бележки. Отговаряй на български, кратко и ясно. Обобщи текста на бележката в най-много 3 изречения.',
        },
        { role: 'user', content: text },
      ],
      maxTokens: 400,
    },
  });

  const result =
    response?.choices?.[0]?.message?.content || 'Няма отговор от модела.';
  return Response.json({ result });
};
