// Experimental local browser inference. No chat API or cloud generation.
let generator=null, loading=false, generating=false;
import './model-options.js';
import './quiz-core.js';
const SYSTEM='You are AfriLearn, a friendly educational research assistant. Use simple English and short paragraphs. Use blank lines between paragraphs and numbered steps or bullet lists on separate lines. Use headings and bold only when useful. Admit uncertainty. Never request personal information. Avoid dangerous instructions, sexual or graphic content. For sensitive or unsafe matters, recommend a trusted adult or qualified professional. Respect different beliefs. Do not claim grades or mastery.';
const post=(type,fields={})=>self.postMessage({type,...fields});
self.onmessage=async ({data:m})=>{
  if(m.type==='load'&&!loading&&!generator){loading=true;try{
    const chosen=globalThis.AfriModelOptions.resolve('custom',m.model?.id,m.model?.revision,m.model?.dtype,m.model?.device);
    const {pipeline,env}=await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2');
    env.allowLocalModels=false;env.useBrowserCache=true;
    if(env.backends?.onnx?.wasm){env.backends.onnx.wasm.numThreads=1;}
    let device='wasm'; if(chosen.device!=='wasm'&&navigator.gpu){try{if(await navigator.gpu.requestAdapter())device='webgpu';}catch{}}
    if(chosen.device==='webgpu'&&device!=='webgpu')throw Error('WebGPU is unavailable on this device.');
    if(device==='wasm'&&['fp16','q4f16'].includes(chosen.dtype))throw Error('Select a CPU-compatible format or GPU device.');
    generator=await pipeline('text-generation',chosen.id,{revision:chosen.revision,dtype:chosen.dtype,device,trust_remote_code:false,progress_callback:p=>{if(p.status==='progress'){post('progress',{text:`Downloading AI file: ${Math.round(p.progress||0)}%`});}else if(p.status==='initiate'){post('progress',{text:'Preparing AI files…'});}}});
    if(typeof generator.tokenizer?.apply_chat_template!=='function')throw Error('This model has no supported chat tokenizer.');
    generator.tokenizer.apply_chat_template([{role:'system',content:SYSTEM},{role:'user',content:'Hello'}],{tokenize:false,add_generation_prompt:true});
    post('ready',{device:device==='webgpu'?'GPU':'CPU',dtype:chosen.dtype});
  }catch(e){console.warn('AI load failed',e);post('error',{text:'Model loading failed. Check model compatibility, connection, available memory and storage. Choose a different format or device if needed. '});}finally{loading=false;}return;}
  if(m.type==='quiz'&&generator&&!generating){generating=true;try{
    if(!globalThis.AfriQuiz.subjects.includes(m.subject))throw Error('Unknown subject');
    const seen=Array.isArray(m.seen)?m.seen.slice(0,5):[];
    const topics={English:'vocabulary and grammar',Science:'plants, water, light or materials','History and Stories':'story comprehension or historical sources','Religious Education':'respect, kindness, honesty or accurately attributed beliefs'};
    const system='Return only one JSON object with keys question, answer, distractors, explanation. The answer is correct text, distractors is exactly two distinct wrong answer strings. Do not use option letters. Keep it short and safe. Explanation must justify the correct answer. Respect different beliefs.';
    let row;for(let i=0;i<3;i++){try{const messages=[{role:'system',content:system},{role:'user',content:JSON.stringify({subject:m.subject,topics:topics[m.subject],level:'introductory',avoid:seen,attempt:i+1})}];const result=await generator(messages,{max_new_tokens:256,do_sample:i>0,...(i>0?{temperature:0.65}: {})});const gen=result?.[0]?.generated_text;const text=Array.isArray(gen)?gen.at(-1)?.content:null;row=globalThis.AfriQuiz.parse(text,m.subject,seen);break;}catch{}}
    if(!row)throw Error('No usable AI question');post('quiz-result',{row});
  }catch{post('quiz-error',{text:'No usable AI question.'});}finally{generating=false;}return;}
  if(m.type==='ask'&&generator&&!generating){generating=true;try{
    const h=Array.isArray(m.history)?m.history.slice(-7):[];
    if(!h.length||h.at(-1).role!=='user'||h.some(x=>!['user','assistant'].includes(x.role)||typeof x.content!=='string'))throw Error('Invalid conversation');
    const messages=[{role:'system',content:SYSTEM},...h.map(x=>({role:x.role,content:x.content.slice(0,1400)}))];
    const result=await generator(messages,{max_new_tokens:320,do_sample:false});
    const generated=result?.[0]?.generated_text;
    const text=Array.isArray(generated)&&generated.at(-1)?.role==='assistant'?generated.at(-1).content:null;
    if(typeof text!=='string'||!text.trim())throw Error('Empty or invalid model response');
    post('answer',{text:text.trim()});
  }catch(e){console.warn('AI generation failed',e);post('error',{text:'Generation failed. Re-enable AI and try a shorter question. '});}finally{generating=false;}}
};
