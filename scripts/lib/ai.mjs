// Talks to free-tier AI providers through their OpenAI-compatible chat endpoints.
// Tries each provider that has an API key set, and each model in order, so if one
// provider is rate-limited or a model is retired, the next one is used.

const SKIP_MODEL = /whisper|tts|guard|embed|vision|audio|image|moderation|compound|playai/i;

async function chat(provider, key, model, messages) {
  const res = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.6,
      max_tokens: 4096,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${provider.name}/${model} → HTTP ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const data = JSON.parse(text);
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`${provider.name}/${model} returned no content`);
  return content;
}

// If every configured model is gone (providers retire models often), ask the
// provider which chat models exist today and use the first sensible one.
async function discoverModels(provider, key) {
  try {
    const res = await fetch(`${provider.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || [])
      .map((m) => String(m.id).replace(/^models\//, ''))
      .filter((id) => !SKIP_MODEL.test(id));
  } catch {
    return [];
  }
}

const deadModels = new Set(); // models that answered "not found" during this run

export function availableProviders(config) {
  return config.ai.providers.filter((p) => process.env[p.keyEnv]);
}

export async function generateJSON(config, messages, log = console.log) {
  const providers = availableProviders(config);
  if (!providers.length) {
    throw new Error(
      `No AI key found. Set at least one of: ${config.ai.providers.map((p) => p.keyEnv).join(', ')}`,
    );
  }
  const errors = [];
  for (const provider of providers) {
    const key = process.env[provider.keyEnv];
    let models = [...provider.models];
    let discovered = false;
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      if (deadModels.has(`${provider.name}/${model}`)) continue;
      try {
        const raw = await chat(provider, key, model, messages);
        return { data: parseJSON(raw), model: `${provider.name}/${model}` };
      } catch (e) {
        errors.push(e.message);
        log(`  ! ${e.message.split('\n')[0]}`);
        const modelGone = e.status === 404 || (e.status === 400 && /model/i.test(e.message));
        if (modelGone) deadModels.add(`${provider.name}/${model}`);
        if (modelGone && !discovered && i === models.length - 1) {
          discovered = true;
          const extra = (await discoverModels(provider, key)).filter((m) => !models.includes(m));
          if (extra.length) log(`  → trying models the provider lists now: ${extra.slice(0, 3).join(', ')}`);
          models.push(...extra.slice(0, 3));
        }
        if (e.status === 401 || e.status === 403) break; // bad key: skip this provider
      }
    }
  }
  throw new Error(`All AI providers failed:\n${errors.join('\n')}`);
}

function parseJSON(raw) {
  let s = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf('{');
    const b = s.lastIndexOf('}');
    if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
    throw new Error('AI did not return valid JSON');
  }
}
