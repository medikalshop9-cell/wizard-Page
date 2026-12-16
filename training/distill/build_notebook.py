"""Create a notebook that runs the reviewed job from its private input dataset."""
import json
from pathlib import Path


def markdown(text):
    return {'cell_type':'markdown','metadata':{},'source':text.splitlines(keepends=True)}


def code(text):
    return {'cell_type':'code','metadata':{},'execution_count':None,'outputs':[],'source':text.splitlines(keepends=True)}


cells = [markdown('''# AfriLearn: E4 teacher → 1.5B student

This trains a new student and preserves the exact original E4 GGUF. It does not deploy anything.

Attach `AFRILEARN_E4_DISTILL_INPUTS.zip` as a **private Kaggle dataset**. Select a **T4 or newer GPU**, enable Internet for the initial model downloads, and run all cells. The input ZIP contains synthetic data, benchmark inputs, code, and the matching inference runtime; the original local adapter safety copy is excluded.

The original E4 GGUF is downloaded from its existing model release and verified by its full SHA-256. The student starts from the pinned Qwen2.5-1.5B-Instruct checkpoint. Teacher responses are filtered, original gold examples are mixed in, and only assistant tokens contribute to the training loss.

Read `quality_report.json` before using the candidate. Automatic checks do not prove semantic teaching quality or physical iPhone operation. A failed candidate must not replace E4.
'''), code('''from pathlib import Path
import json, subprocess, sys
manifests = []
for path in Path('/kaggle/input').rglob('INPUT_MANIFEST.json'):
    value = json.loads(path.read_text())
    if value.get('teacher',{}).get('sha256') == '982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11':
        manifests.append(path)
assert len(manifests) == 1, 'Attach exactly one prepared AfriLearn distillation input dataset.'
inputs = manifests[0].parent
job = inputs/'job'
sys.path.insert(0,str(job))
from run import verify_inputs
config = json.loads((job/'config.json').read_text())
verified = verify_inputs(inputs,config)
print('Verified input counts:',verified['counts'])
subprocess.run([sys.executable,'-m','pip','install','--quiet','-r',str(job/'requirements.txt')],check=True)
'''), code('''import os, shutil
os.environ['USE_TF'] = '0'
os.environ['USE_FLAX'] = '0'
import torch
assert torch.cuda.is_available(), 'Enable a T4 or newer GPU in notebook settings.'
assert torch.cuda.get_device_capability(0) >= (7,5), 'The supplied teacher runtime requires a T4 or newer GPU.'
print('GPU:',torch.cuda.get_device_name(0))
print('GPU memory GiB:',round(torch.cuda.get_device_properties(0).total_memory/1024**3,2))
output = Path('/kaggle/working/AfriLearn_Student_E4_v1')
scratch = Path('/kaggle/temp/afrilearn-e4-distillation')
output.mkdir(parents=True,exist_ok=True)
# Optionally attach a previous run's notebook output. The job rechecks every
# cached model identity and prompt hash before any response can be reused.
resume_roots = list(Path('/kaggle/input').rglob('teacher_assessment_train.jsonl'))
assert len(resume_roots) <= 1, 'Attach at most one previous E4 teacher output.'
if resume_roots:
    for kind in ('assessment','chat'):
        for split in ('train','validation','test'):
            name = 'teacher_'+kind+'_'+split+'.jsonl'
            source = resume_roots[0].parent/name
            assert source.is_file(), 'Missing teacher response cache: '+name
            if not (output/name).exists():
                shutil.copyfile(source,output/name)
            print('Reusing teacher checkpoint:',name)
subprocess.run([sys.executable,'-u',str(job/'run.py'),'--inputs',str(inputs),
                '--output',str(output),'--scratch',str(scratch)],check=True)
'''), code('''import zipfile
report = json.loads((output/'quality_report.json').read_text())
print(json.dumps(report,indent=2))
archive = Path('/kaggle/working/AFRILEARN_STUDENT_E4_RESULTS.zip')
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_STORED) as bundle:
    for path in output.rglob('*'):
        if path.is_file():
            bundle.write(path,str(path.relative_to(output)))
print('Download:',archive)
print('The candidate is not deployed. Physical iPhone validation is still pending.')
''')]
for index,cell in enumerate(cells):
    cell['id']='afrilearn-distill-'+str(index)
notebook = {'cells':cells,'metadata':{'kernelspec':{'display_name':'Python 3','language':'python','name':'python3'},
              'language_info':{'name':'python','version':'3.11'}},'nbformat':4,'nbformat_minor':5}
destination = Path(__file__).with_name('AfriLearn_E4_to_1p5B.ipynb')
destination.write_text(json.dumps(notebook,indent=2)+'\n',encoding='utf-8')
print(destination)
