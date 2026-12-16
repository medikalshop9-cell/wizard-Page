// Original E4 only. Local GGUF + local Safari compatibility engine, no cloud.
import './quiz-core.js';
import { loadE4, completeE4 } from './e4/runtime.js';
let engine, loading=false, generating=false;
const SYSTEM='You are AfriLearn, a helpful educational assistant. Follow the requested format and answer directly. Explain clearly using short paragraphs. Admit uncertainty. Never request personal information. For sensitive or unsafe matters, recommend a trusted adult or qualified professional. Respect different beliefs. Do not claim grades or mastery.';
const post=(type,fields={})=>self.postMessage({type,...fields});
self.onmessage=async ({data:m})=>{
  if(m.type==='load'&&!loading&&!engine){
    loading=true;
    try {
      engine=await loadE4({report:info=>post('progress',info)});
      post('ready',{device:'CPU',dtype:'Q4_K_M',model:'AfriLearn E4'});
    } catch(error) {
      const memory=/memory|allocat|out of bounds|buffer.*size/i.test(error.message);
      post('error',{text:memory?'E4 is saved, but this device ran out of memory. Close other apps and retry Start AI. E4 will not download again.':error.message});
    } finally {loading=false;}
    return;
  }
  if(!engine||generating)return;
  if(m.type==='ask'){
    generating=true;
    try {
      const history=Array.isArray(m.history)?m.history.slice(-7):[];
      if(!history.length||history.at(-1).role!=='user'||history.some(x=>!['user','assistant'].includes(x.role)||typeof x.content!=='string'))throw Error('Invalid conversation.');
      const text=await completeE4(engine,[{role:'system',content:SYSTEM},...history],{token:text=>post('token',{text})});
      post('answer',{text});
    } catch(error){post('error',{text:'E4 could not answer: '+error.message+' Your saved model is kept.'});}
    finally{generating=false;}
  } else if(m.type==='quiz'){
    generating=true;
    try {
      if(!globalThis.AfriQuiz.subjects.includes(m.subject))throw Error('Unknown subject');
      const seen=Array.isArray(m.seen)?m.seen.slice(0,5):[];
      const messages=[{role:'system',content:'Return only one JSON object with keys question, answer, distractors, explanation. The answer is correct text. distractors is exactly two distinct wrong answer strings. Keep it short, safe and respectful. Do not use option letters.'},
        {role:'user',content:JSON.stringify({subject:m.subject,level:'introductory',avoid:seen})}];
      const raw=await completeE4(engine,messages);
      post('quiz-result',{row:globalThis.AfriQuiz.parse(raw,m.subject,seen)});
    } catch {post('quiz-error',{text:'No usable AI question.'});}
    finally{generating=false;}
  }
};
