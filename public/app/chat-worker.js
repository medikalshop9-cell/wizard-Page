// Experimental local browser inference. No chat API or cloud generation.
let generator=null, loading=false, generating=false, phoneModel=false, TextStreamer=null;
import './model-options.js';
import './quiz-core.js';
import { loadChatModel } from './model-loader.js';
const SYSTEM='You are AfriLearn, a friendly educational research assistant. Use simple English and short paragraphs. Use blank lines between paragraphs and numbered steps or bullet lists on separate lines. Use headings and bold only when useful. Admit uncertainty. Never request personal information. Avoid dangerous instructions, sexual or graphic content. For sensitive or unsafe matters, recommend a trusted adult or qualified professional. Respect different beliefs. Do not claim grades or mastery.';
const post=(type,fields={})=>self.postMessage({type,...fields});
self.onmessage=async ({data:m})=>{
  if(m.type==='load'&&!loading&&!generator){loading=true;try{
    const chosen=globalThis.AfriModelOptions.resolve('custom',m.model?.id,m.model?.revision,m.model?.dtype,m.model?.device);
    phoneModel=globalThis.AfriModelOptions.isPhoneModel(chosen);
    // Phone startup uses only the engine installed with this app, never a CDN.
    const runtime=phoneModel
      ?await import('./vendor/phone/transformers.web.min.js')
      :await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2');
    const {pipeline,env}=runtime; TextStreamer=runtime.TextStreamer;
    if(phoneModel)env.backends.onnx.wasm.wasmPaths=new URL('./vendor/phone/',import.meta.url).href;
    const loaded=await loadChatModel({chosen,pipeline,env,hardware:navigator,system:SYSTEM,cachedOnly:m.cachedOnly===true,report:info=>post('progress',info)});
    generator=loaded.generator;
    post('ready',{device:loaded.device==='webgpu'?'GPU':'CPU',dtype:chosen.dtype,usedFallback:loaded.usedFallback});
  }catch(e){console.warn('AI load failed',e);generator=null;const detail=String(e?.message||'');const text=/memory|allocat|out of bounds|buffer.*size/i.test(detail)?'AI files are saved, but this browser ran out of memory starting them. Close other apps and tap Start AI again.':/local_files_only|allowRemoteModels/.test(detail)?'Some saved AI files are missing. Tap Download AI to finish setup.':'AI files are saved, but AI could not start in this browser. Tap Start AI to retry. If it keeps failing, update Safari or try another device.';post('error',{text});}finally{loading=false;}return;}
  if(m.type==='quiz'&&generator&&!generating){generating=true;try{
    if(!globalThis.AfriQuiz.subjects.includes(m.subject))throw Error('Unknown subject');
    const seen=Array.isArray(m.seen)?m.seen.slice(0,5):[];
    const topics={English:'vocabulary and grammar',Science:'plants, water, light or materials','History and Stories':'story comprehension or historical sources','Religious Education':'respect, kindness, honesty or accurately attributed beliefs'};
    const system='Return only one JSON object with keys question, answer, distractors, explanation. The answer is correct text, distractors is exactly two distinct wrong answer strings. Do not use option letters. Keep it short and safe. Explanation must justify the correct answer. Respect different beliefs.';
    let row;for(let i=0;i<3;i++){try{const messages=[{role:'system',content:system},{role:'user',content:JSON.stringify({subject:m.subject,topics:topics[m.subject],level:'introductory',avoid:seen,attempt:i+1})}];const result=await generator(messages,{max_new_tokens:256,do_sample:i>0,...(i>0?{temperature:0.65}: {})});const gen=result?.[0]?.generated_text;const text=Array.isArray(gen)?gen.at(-1)?.content:null;row=globalThis.AfriQuiz.parse(text,m.subject,seen);break;}catch{}}
    if(!row)throw Error('No usable AI question');post('quiz-result',{row});
  }catch{post('quiz-error',{text:'No usable AI question.'});}finally{generating=false;}return;}
  if(m.type==='ask'&&generator&&!generating){generating=true;try{
    const h=Array.isArray(m.history)?m.history.slice(phoneModel?-3:-7):[];
    if(!h.length||h.at(-1).role!=='user'||h.some(x=>!['user','assistant'].includes(x.role)||typeof x.content!=='string'))throw Error('Invalid conversation');
    const messages=[{role:'system',content:SYSTEM},...h.map(x=>({role:x.role,content:x.content.slice(0,phoneModel?600:1400)}))];
    const streamer=TextStreamer?new TextStreamer(generator.tokenizer,{skip_prompt:true,skip_special_tokens:true,callback_function:text=>post('token',{text})}):undefined;
    const result=await generator(messages,{max_new_tokens:phoneModel?64:320,do_sample:false,streamer});
    const generated=result?.[0]?.generated_text;
    const text=Array.isArray(generated)&&generated.at(-1)?.role==='assistant'?generated.at(-1).content:null;
    if(typeof text!=='string'||!text.trim())throw Error('Empty or invalid model response');
    post('answer',{text:text.trim()});
  }catch(e){console.warn('AI generation failed',e);post('error',{text:'Generation failed. Re-enable AI and try a shorter question. '});}finally{generating=false;}}
};
