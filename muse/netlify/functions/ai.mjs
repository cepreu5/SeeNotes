import { OpenRouter } from '@openrouter/sdk';

const ALLOWED_ORIGIN = 'https://cx-notes.netlify.app';

export default async (req) => {
  const origin = req.headers.get('origin') || '';
  const referer = req.headers.get('referer') || '';
  const isLocal = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  if (!isLocal && origin !== ALLOWED_ORIGIN && !referer.startsWith(ALLOWED_ORIGIN + '/')) {
    return Response.json(
      { error: 'Тази функция приема заявки само от cx-notes.netlify.app.' },
      { status: 403 }
    );
  }

  const cors = {
    'Access-Control-Allow-Origin': origin || ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }
  if (req.method !== 'POST') {
    return Response.json(
      { error: 'Използвай POST.' },
      { status: 405, headers: cors }
    );
  }

  const apiKey =
    process.env.OPENROUTER_API_KEY || process.env.NETLIFY_AI_GATEWAY_KEY;
  if (!apiKey) {
    return Response.json(
      { error: 'Липсва OPENROUTER_API_KEY в настройките на Netlify.' },
      { status: 500 }
    );
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Невалиден JSON.' }, { status: 400 });
  }

  const text = String(body?.text || '').trim().slice(0, 8000);
  const mode = ['expenses', 'translate'].includes(body?.mode) ? body.mode : 'summary';
  if (!text) {
    return Response.json({ error: 'Липсва текст.' }, { status: 400 });
  }

  try {
    const client = new OpenRouter({
      apiKey,
      serverURL:
        process.env.OPENROUTER_BASE_URL || process.env.NETLIFY_AI_GATEWAY_URL,
    });
    const response = await client.chat.send({
      chatRequest: {
        model: 'deepseek/deepseek-v4.1-flash-1214',
        messages: [
          {
            role: 'system',
            content:
              mode === 'expenses'
                ? 'Извлечи разходите от текста като Markdown таблица с колони Продукт и Цена, цената дясно подравнена (---:). ' +
                  'Отстъпка с „Позиции:N“ се прилага към продукта на позиция N: напиши намалената му цена, без отделен ред. ' +
                  'Отстъпка без позиция остава отделен ред с минус. Накрая добави ред Общо с удебелена сума и под таблицата, ' +
                  'на празен ред, математическия израз. Върни САМО таблицата и израза, без обяснения.'
                : mode === 'translate'
                  ? 'Преведи текста: ако е на български, преведи го на английски; ако е на друг език, преведи го на български. ' +
                    'Запази форматирането и редовете. Върни САМО превода, без обяснения.'
                  : 'Ти си помощник в приложение за бележки. Отговаряй на български, кратко и ясно. Обобщи текста на бележката в най-много 3 изречения.',
          },
          { role: 'user', content: text },
        ],
        maxTokens: mode === 'summary' ? 1000 : 4000,
      },
    });

    const msg = response?.choices?.[0]?.message || {};
    const result =
      msg.content ||
      msg.reasoning_content ||
      msg.reasoning ||
      'Няма отговор от модела. Причина: ' +
        (response?.choices?.[0]?.finish_reason || 'неизвестна');
    return Response.json({ result }, { headers: cors });
  } catch (e) {
    return Response.json(
      { error: 'Грешка от модела: ' + (e?.message || 'неизвестна грешка') },
      { status: 502 }
    );
  }
};
