// The main app runs the original E4 on every device. No alternate-model fallback.
(function(root){
  const presets={phone:{id:'AfriLearn/E4',revision:'982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11'}};
  function resolve(selection,custom,revision,dtype,device){
    if(selection==='phone')return {...presets.phone,dtype:'Q4_K_M',device:'wasm'};
    throw Error('AfriLearn E4 is the installed model.');
  }
  function sizeHint(selection,dtype){
    return 'Original AfriLearn E4 · 4.68 GB · Q4_K_M · offline CPU engine.';
  }
  function sizeLabel(){return 'AfriLearn E4';}
  function isIOS(device){return /iPad|iPhone|iPod/.test(device.userAgent||'')||(device.platform==='MacIntel'&&device.maxTouchPoints>1);}
  function isPhoneModel(model){return model.id===presets.phone.id;}
  root.AfriModelOptions={resolve,sizeHint,sizeLabel,isIOS,isPhoneModel};
})(globalThis);
