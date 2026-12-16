"""Package the reviewed GPU job and private synthetic inputs without E4 originals."""
import argparse
from pathlib import Path
import shutil
import zipfile
from prepare import sha_file, write_json
from run import read_json, verify_inputs

HERE=Path(__file__).resolve().parent


def bundle(inputs,output):
    inputs,output=Path(inputs).resolve(),Path(output).resolve()
    if output.is_relative_to(inputs):
        raise ValueError('The archive must be outside its input directory.')
    if output.exists():
        raise ValueError('Archive already exists; use a new output name.')
    old_config=read_json(inputs/'job/config.json')
    manifest=verify_inputs(inputs,old_config)
    if old_config!=read_json(HERE/'config.json'):
        raise ValueError('Configuration changed. Prepare a new input version for this run.')
    # Keep archive bytes intact when Kaggle automatically expands the outer ZIP.
    runtime_name='AFRILEARN_CUDA_RUNTIME_b10485.tar.gz'
    if runtime_name in manifest['files']:
        opaque_name=runtime_name+'.payload'
        (inputs/runtime_name).rename(inputs/opaque_name)
        manifest['files'][opaque_name]=manifest['files'].pop(runtime_name)
    # Only the reviewed job source can be refreshed. Original data hashes stay
    # unchanged and are rechecked before and after packaging.
    for source in HERE.iterdir():
        if source.suffix in ('.py','.json','.txt','.md','.ipynb'):
            target=inputs/'job'/source.name
            shutil.copyfile(source,target)
            manifest['files']['job/'+source.name]={'sha256':sha_file(target),'bytes':target.stat().st_size}
    write_json(inputs/'INPUT_MANIFEST.json',manifest)
    verify_inputs(inputs,old_config)
    files=[path for path in inputs.rglob('*') if path.is_file()]
    for path in files:
        if path.suffix in ('.gguf','.safetensors','.key','.pem') or path.name.startswith('.env'):
            raise ValueError('Original weights or credentials must not enter this cloud package.')
    output.parent.mkdir(parents=True,exist_ok=True)
    with zipfile.ZipFile(output,'x',compression=zipfile.ZIP_STORED) as archive:
        for path in files:
            archive.write(path,str(path.relative_to(inputs)))
    notebook=output.with_name('AfriLearn_E4_to_1p5B.ipynb')
    if notebook.exists() and sha_file(notebook)!=sha_file(HERE/notebook.name):
        raise ValueError('Existing Downloads notebook differs; it was not overwritten.')
    if not notebook.exists():shutil.copyfile(HERE/notebook.name,notebook)
    print({'archive':str(output),'bytes':output.stat().st_size,'notebook':str(notebook),'files':len(files)})


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--inputs',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    bundle(args.inputs,args.output)
