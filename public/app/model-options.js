// Public Hugging Face repository IDs only; no arbitrary URLs or executable code.
(function(root){
  const presets={small:{id:'onnx-community/Qwen2.5-0.5B-Instruct',revision:'cc5cc01a65cc3ff17bdb73a7de33d879f62599b0'},medium:{id:'onnx-community/Qwen2.5-1.5B-Instruct',revision:'main'}};
  const dtypes=['q4','q4f16','q8','fp16','fp32'];
  function resolve(selection,custom,revision,dtype,device){
    const p=selection==='custom'?{id:String(custom||'').trim(),revision:String(revision||'main').trim()}:Object.hasOwn(presets,selection)?presets[selection]:null;
    const validPart=s=>/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(s)&&!s.includes('..')&&!s.includes('--')&&!/[.-]$/.test(s);
    if(!p||p.id.split('/').length!==2||!p.id.split('/').every(validPart))throw Error('Choose a model or enter a public Hugging Face repository ID (owner/model).');
    if(!/^(main|[a-f0-9]{40})$/.test(p.revision))throw Error('Use main or a full 40-character commit hash.');
    if(!dtypes.includes(dtype)||!['auto','wasm','webgpu'].includes(device))throw Error('Invalid model format or device.');
    if(device==='wasm'&&['q4f16','fp16'].includes(dtype))throw Error('Choose GPU or a non-FP16 format for CPU mode.');
    return {...p,dtype,device};
  }
  function sizeHint(selection,dtype){
    if(!selection)return 'Select a size to see the estimated download.';
    if(selection==='custom')return 'Download size depends on the selected model and format.';
    if(dtype==='q4')return selection==='small'?'About 0.8 GB of model weights (4-bit).':'About 1.8 GB of model weights (4-bit).';
    return 'Download size varies with the selected format.';
  }
  function sizeLabel(selection){return ({small:'Small AI',medium:'Medium AI',custom:'Custom AI'})[selection]||'AI';}
  root.AfriModelOptions={resolve,sizeHint,sizeLabel};
})(globalThis);
