const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let body: {
    apiKey?: string;
    folderId?: string;
    prompt?: string;
    temperature?: number;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const apiKey = (body.apiKey || Deno.env.get('YANDEX_API_KEY') || '').trim();
  const folderId = (body.folderId || Deno.env.get('YANDEX_FOLDER_ID') || '').trim();
  const prompt = (body.prompt || '').trim();
  const temperature =
    typeof body.temperature === 'number' ? body.temperature : 0.35;

  if (!apiKey) {
    return jsonResponse({ error: 'API key is required' }, 400);
  }
  if (!folderId) {
    return jsonResponse({ error: 'Folder ID is required' }, 400);
  }
  if (!prompt) {
    return jsonResponse({ error: 'Prompt is required' }, 400);
  }

  try {
    const upstream = await fetch('https://ai.api.cloud.yandex.net/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Api-Key ${apiKey}`,
        'OpenAI-Project': folderId,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: `gpt://${folderId}/aliceai-llm/latest`,
        messages: [{ role: 'user', content: prompt }],
        temperature,
      }),
    });

    const upstreamPayload = (await upstream.json().catch(() => ({}))) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
      message?: string;
    };

    if (!upstream.ok) {
      return jsonResponse(
        {
          error:
            upstreamPayload?.error?.message ||
            upstreamPayload?.message ||
            `Yandex API error (${upstream.status})`,
        },
        upstream.status
      );
    }

    const rawText = upstreamPayload.choices?.[0]?.message?.content ?? '';
    const text = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!text) {
      return jsonResponse({ error: 'Yandex Alice AI returned empty text' }, 502);
    }

    return jsonResponse({ text }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Upstream request failed';
    return jsonResponse({ error: message }, 502);
  }
});
