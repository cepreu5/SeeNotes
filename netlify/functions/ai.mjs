import { OpenRouter } from '@openrouter/sdk';

const ALLOWED_ORIGINS = ['https://cx-notes.netlify.app', 'https://cx-notes.cx-apps.site'];
const OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
// BgGPT API е съвместим с OpenAI Chat Completions. Адресът и моделът могат
// да се сменят от Netlify, без промяна на кода, ако документацията към
// ключа посочва други стойности.
const BGGPT_BASE_URL = 'https://models.bggpt.ai/v1';
const BGGPT_MODEL = 'BgGPT-4-Q3.8-27B';

function systemPrompt(mode) {
  return mode === 'expenses'
    ? 'Извлечи разходите от текста като Markdown таблица с колони Продукт и Цена, цената дясно подравнена (---:). ' +
        'Отстъпка с „Позиции:N“ се прилага към продукта на позиция N: напиши намалената му цена, без отделен ред. ' +
        'Отстъпка без позиция остава отделен ред с минус. Накрая добави ред Общо с удебелена сума и под таблицата, ' +
        'на празен ред, математическия израз. Върни САМО таблицата и израза, без обяснения.'
    : mode === 'translate'
      ? 'Преведи текста: ако е на български, преведи го на английски; ако е на друг език, преведи го на български. ' +
        'Запази форматирането и редовете. Върни САМО превода, без обяснения.'
      : 'Ти си помощник в приложение за бележки. Отговаряй на български, кратко и ясно. Обобщи текста на бележката в най-много 3 изречения.';
}

function isMostlyCyrillic(text) {
  const cyrillic = (text.match(/[\u0400-\u04FF]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  return cyrillic > 0 && cyrillic > latin;
}

function messageText(message) {
  if (typeof message?.content === 'string') return message.content.trim();
  if (Array.isArray(message?.content)) {
    return message.content
      .map((part) => (typeof part === 'string' ? part : part?.text || ''))
      .join('')
      .trim();
  }
  return '';
}

async function askBgGpt(text, mode) {
  const apiKey = process.env.BGGPT_API_KEY;
  if (!apiKey) throw new Error('Липсва BGGPT_API_KEY.');

  const baseUrl = (process.env.BGGPT_BASE_URL || BGGPT_BASE_URL).replace(/\/+$/, '');
  const model = process.env.BGGPT_MODEL || BGGPT_MODEL;
  const response = await fetch(baseUrl + '/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt(mode) },
        { role: 'user', content: text },
      ],
      max_tokens: mode === 'summary' ? 1000 : 4000,
      // За краткото обобщение/таблицата не е нужно дълго разсъждение.
      chat_template_kwargs: { enable_thinking: false },
    }),
    signal: AbortSignal.timeout(20000),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      data?.error?.message || data?.error || 'BgGPT върна HTTP ' + response.status + '.'
    );
  }

  const result = messageText(data?.choices?.[0]?.message);
  if (!result) throw new Error('BgGPT върна празен отговор.');
  return { result, provider: 'bggpt', model: data?.model || model };
}

async function askOpenRouter(text, mode) {
  const apiKey =
    process.env.OPENROUTER_API_KEY || process.env.NETLIFY_AI_GATEWAY_KEY;
  if (!apiKey) {
    throw new Error('Липсва OPENROUTER_API_KEY в настройките на Netlify.');
  }

  const client = new OpenRouter({
    apiKey,
    serverURL:
      process.env.OPENROUTER_BASE_URL || process.env.NETLIFY_AI_GATEWAY_URL,
  });
  const response = await client.chat.send({
    chatRequest: {
      model: OPENROUTER_MODEL,
      messages: [
        { role: 'system', content: systemPrompt(mode) },
        { role: 'user', content: text },
      ],
      maxTokens: mode === 'summary' ? 1000 : 4000,
    },
  });

  const msg = response?.choices?.[0]?.message || {};
  const result =
    messageText(msg) ||
    msg.reasoning_content ||
    msg.reasoning ||
    'Няма отговор от модела. Причина: ' +
      (response?.choices?.[0]?.finish_reason || 'неизвестна');
  return { result, provider: 'openrouter', model: OPENROUTER_MODEL };
}

export default async (req) => {
  const origin = req.headers.get('origin') || '';
  const referer = req.headers.get('referer') || '';
  const isAllowed = ALLOWED_ORIGINS.some(o => origin === o || referer.startsWith(o + '/'));
  if (!isAllowed) {
    return Response.json(
      { error: 'Тази функция приема заявки само от cx-notes.netlify.app и cx-notes.cx-apps.site.' },
      { status: 403 }
    );
  }

  if (req.method !== 'POST') {
    return Response.json({ error: 'Използвай POST.' }, { status: 405 });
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

  // Български текст (повече кирилица от латиница) отива към BgGPT, освен
  // превода, който остава по досегашния път. Ако BgGPT ключът липсва или
  // BgGPT върне грешка, падаме обратно на OpenRouter/DeepSeek.
  if (mode !== 'translate' && isMostlyCyrillic(text)) {
    try {
      return Response.json(await askBgGpt(text, mode));
    } catch {
      // Продължаваме към OpenRouter по-долу.
    }
  }

  try {
    return Response.json(await askOpenRouter(text, mode));
  } catch (e) {
    return Response.json(
      { error: 'Грешка от модела: ' + (e?.message || 'неизвестна грешка') },
      { status: 502 }
    );
  }
};
