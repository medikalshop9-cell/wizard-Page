(function(root){
'use strict';
function blocks(text){
 const lines=String(text).replace(/\r\n?/g,'\n').replace(/([^\n])\s+(?=\d{1,2}[.)]\s+[A-Z])/g,'$1\n').split('\n');
 const out=[];let para=[];
 function flush(){if(para.length){out.push({type:'p',text:para.join('\n')});para=[];}}
 for(const raw of lines){const line=raw.trim();if(!line){flush();continue;}let m;
 if((m=line.match(/^#{1,4}\s+(.+)$/))){flush();out.push({type:'h',text:m[1]});}
 else if((m=line.match(/^(\d{1,2})[.)]\s+(.+)$/))){flush();out.push({type:'ol',number:Number(m[1]),text:m[2]});}
 else if((m=line.match(/^[-*•]\s+(.+)$/))){flush();out.push({type:'ul',text:m[1]});}
 else para.push(raw);
 }flush();return out;
}
function inline(el,text){for(const [i,part] of text.split(/(\*\*[^*\n]+\*\*)/g).entries()){if(i%2){const b=document.createElement('strong');b.textContent=part.slice(2,-2);el.append(b);}else el.append(document.createTextNode(part));}}
function render(el,text){let list=null,kind='';for(const b of blocks(text)){if(b.type==='ol'||b.type==='ul'){if(!list||kind!==b.type){list=document.createElement(b.type);kind=b.type;if(kind==='ol')list.start=b.number;el.append(list);}const item=document.createElement('li');if(b.type==='ol')item.value=b.number;inline(item,b.text);list.append(item);}else{list=null;kind='';const p=document.createElement(b.type==='h'?'h3':'p');inline(p,b.text);el.append(p);}}}
root.AfriFormat={blocks,render};
})(globalThis);
