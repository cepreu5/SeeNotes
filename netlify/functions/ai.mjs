import { OpenRouter } from '@openrouter/sdk';

const ALLOWED_ORIGINS = ['https://cx-notes.netlify.app', 'https://cx-notes.cx-apps.site'];
const OPENROUTER_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
// BgGPT API е съвместим с OpenAI Chat Completions. Адресът и моделът могат
// да се сменят от Netlify, без промяна на кода, ако документацията към
// ключа посочва други стойности.
const BGGPT_BASE_URL = 'https://api.bggpt.ai/v1';
const BGGPT_MODEL = 'BgGPT-4-Q3.8-27B';

// Грешките носят errorCode, за да ги преведе клиентът на своя език
// (ключове aiErr* в lang файловете). error остава старият български
// текст — за стар клиент, който не познава errorCode.
function errorResponse(status, errorCode, error, errorDetail) {
  const body = { error, errorCode };
  if (errorDetail !== undefined) body.errorDetail = errorDetail;
  return Response.json(body, { status });
}

function codedError(errorCode, error, errorDetail) {
  const e = new Error(error);
  e.errorCode = errorCode;
  if (errorDetail !== undefined) e.errorDetail = errorDetail;
  return e;
}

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
    throw codedError(
      'aiErrMissingOpenRouterKey',
      'Грешка от модела: Липсва OPENROUTER_API_KEY в настройките на Netlify.'
    );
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
  const result = messageText(msg) || msg.reasoning_content || msg.reasoning;
  if (!result) {
    const reason = response?.choices?.[0]?.finish_reason || undefined;
    throw codedError(
      'aiErrNoAnswer',
      'Няма отговор от модела. Причина: ' + (reason || 'неизвестна'),
      reason
    );
  }
  return { result, provider: 'openrouter', model: OPENROUTER_MODEL };
}

export default async (req) => {
  const origin = req.headers.get('origin') || '';
  const referer = req.headers.get('referer') || '';
  const isAllowed = ALLOWED_ORIGINS.some(o => origin === o || referer.startsWith(o + '/'));
  if (!isAllowed) {
    return errorResponse(
      403,
      'aiErrForbiddenOrigin',
      'Тази функция приема заявки само от cx-notes.netlify.app и cx-notes.cx-apps.site.'
    );
  }

  if (req.method !== 'POST') {
    return errorResponse(405, 'aiErrMethodNotAllowed', 'Използвай POST.');
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return errorResponse(400, 'aiErrInvalidJson', 'Невалиден JSON.');
  }

  const text = String(body?.text || '').trim().slice(0, 8000);
  const mode = ['expenses', 'translate'].includes(body?.mode) ? body.mode : 'summary';
  if (!text) {
    return errorResponse(400, 'aiErrMissingText', 'Липсва текст.');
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
    if (e?.errorCode) {
      return errorResponse(502, e.errorCode, e.message, e.errorDetail);
    }
    return errorResponse(
      502,
      'aiErrModel',
      'Грешка от модела: ' + (e?.message || 'неизвестна грешка'),
      e?.message || undefined
    );
  }
};
