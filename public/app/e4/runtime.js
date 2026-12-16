import { E4 } from './model.js';
import { inspect } from './storage.js';
import { createEngine, LOAD } from './engine.js';
export async function loadE4({ report = () => {}, inspectFile = inspect, engineFactory = createEngine, isolated = globalThis.crossOriginIsolated, threadSupport = typeof SharedArrayBuffer !== 'undefined' } = {}) {
  if (!isolated || !threadSupport) throw Error('E4 requires thread support. Reopen AfriLearn online once to install the update, then try again.');
  const saved = await inspectFile();
  if (!saved.verified) throw Error('The original E4 download is missing or unverified. Tap Download for offline use to finish setup.');
  const logger = { log() {}, debug() {}, warn() {}, error() {} };
  const engine = engineFactory(logger);
  try {
    report({phase:'initializing',text:'Starting the saved AfriLearn E4. This can take several minutes; no model is downloading.'});
    await engine.loadModel([saved.file], LOAD);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(engine.getChatTemplate() || ''));
    const hash = [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
    if (hash !== E4.chatTemplateSha256) throw Error('Loaded model does not match the original E4 chat template.');
    report({phase:'warming',text:'E4 is loaded. Testing a real answer before opening chat…'});
    const probe = await engine.createChatCompletion({messages:[{role:'user',content:'Reply with the word Ready.'}],max_tokens:8,temperature:0});
    if (!probe?.choices?.[0]?.message?.content?.trim()) throw Error('E4 inference check returned no answer.');
    return engine;
  } catch (error) { await engine.exit().catch(()=>{}); throw error; }
}

export async function completeE4(engine, messages, { token = () => {}, maxTokens = 256 } = {}) {
  const conversation = messages.map(m=>({...m}));
  const info = engine.getLoadedContextInfo();
  const budget = info.n_ctx - maxTokens - 24;
  // Reserve twelve tokens per message for the verified Qwen chat template.
  while ((await engine.tokenize(conversation.map(m=>m.role+'\n'+m.content).join('\n'))).length + conversation.length * 12 > budget) {
    if (conversation.length <= 2) throw Error('This question is too long for E4 on this device. Try a shorter question.');
    conversation.splice(1, Math.min(2, conversation.length - 2));
  }
  let answer = '';
  const result = await engine.createChatCompletion({messages:conversation,max_tokens:maxTokens,temperature:0,stream:true,
    onData:chunk=>{const text=chunk.choices?.[0]?.delta?.content||''; if(text){answer+=text;token(text);} }});
  if (!answer) answer = result?.choices?.[0]?.message?.content || '';
  if (!answer.trim()) throw Error('E4 returned no text.');
  return answer.trim();
}
