import rules from './instructions.json' with { type: 'json' };

export class ServiceError extends Error {
  constructor(message, status = 503) { super(message); this.status = status; }
}

export async function generate(env, task, current, history, send = fetch) {
  if (!env.OPENAI_API_KEY) throw new ServiceError('OpenAI API 키 설정이 필요합니다.');
  const payload = {
    model: env.OPENAI_MODEL || 'gpt-6.2-sol',
    store: false,
    instructions: rules.context + '\n' + rules[task],
    input: JSON.stringify({history, current}),
    max_output_tokens: 4096
  };
  let response;
  try {
    response = await send('https://api.openai.com/v1/responses', {
      method: 'POST', headers: {Authorization: 'Bearer ' + env.OPENAI_API_KEY, 'Content-Type':'application/json'},
      body: JSON.stringify(payload), signal: AbortSignal.timeout(45000)
    });
  } catch { throw new ServiceError('OpenAI API 연결에 실패했습니다. 다시 시도해 주세요.'); }
  if (response.status === 429) throw new ServiceError('OpenAI API 사용 한도 및 결제 설정을 확인해 주세요.', 429);
  if ([401,403].includes(response.status)) throw new ServiceError('OpenAI API 키와 모델 접근 권한을 확인해 주세요.');
  if (!response.ok) throw new ServiceError('OpenAI API 호출에 실패했습니다. 모델 설정을 확인하고 다시 시도해 주세요.');
  const result = await response.json();
  const parts = (result.output || []).filter(x => x.type === 'message').flatMap(x => x.content || []);
  if (result.status !== 'completed' || !parts.length || parts.some(p => p.type !== 'output_text'))
    throw new ServiceError('완료된 답변을 받지 못했습니다. 다시 시도해 주세요.');
  const text = parts.map(x => x.text).join('\n').trim();
  if (!text || text.length > (['suggest','polish','product'].includes(task) ? 2000 : 4000))
    throw new ServiceError('생성된 답변 길이를 확인한 뒤 다시 시도해 주세요.');
  return text;
}

export async function previous(db,id,before) {
  const params=before?[id,before.stamp,before.id]:[id];
  const result=await db.prepare('SELECT side AS speaker,ja AS text FROM messages WHERE chat=? '+(before?'AND (stamp,id)<(?,?) ':'')+'ORDER BY stamp DESC,id DESC LIMIT 12').bind(...params).all();
  return result.results.reverse();
}
