"""Read-only recovery of E4 inputs. Never write into an original archive/model."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import tarfile
import zipfile
from prompts import assessment_messages, assert_disjoint, chat_cases, fingerprint

HERE = Path(__file__).resolve().parent


def sha_file(path):
    value = hashlib.sha256()
    with Path(path).open('rb') as source:
        for block in iter(lambda: source.read(8 * 1024**2), b''):
            value.update(block)
    return value.hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def write_jsonl(path, rows):
    path.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in rows), encoding='utf-8')


def normalize_assessment(row):
    target = row['target']
    return {'id': row['id'], 'family': row['family_id'], 'grade': row['grade'],
            'skill': row['skill'], 'question': row['question'], 'answer': row['pupil_answer'],
            'rubric': row['rubric'], 'scoring_rule': row['scoring_rule'],
            'essential': row.get('essential_any', []), 'gold_bits': [c['met'] for c in target['checks']],
            'expected': target['status'], 'messages': assessment_messages(row),
            'gold_response': row['messages'][-1]['content'], 'source_id': row['id']}


def prepare(downloads, output):
    config = json.loads((HERE/'config.json').read_text())
    downloads, output = Path(downloads).resolve(), Path(output).resolve()
    if output == downloads or downloads in output.parents:
        raise ValueError('Use a separate workspace output; never write into Downloads originals.')
    if (output/'INPUT_MANIFEST.json').exists():
        raise ValueError('Prepared inputs already exist. Preserve them; use a new output directory.')
    source_model = downloads/'AFRILEARN_S23_DEPLOYMENT'/config['teacher']['file']
    before = source_model.stat()
    if before.st_size != config['teacher']['bytes'] or sha_file(source_model) != config['teacher']['sha256']:
        raise ValueError('Original E4 verification failed. Nothing will be trained.')
    originals = {'gguf': {'name': source_model.name, 'bytes': before.st_size,
                          'sha256': config['teacher']['sha256'], 'mtime_ns': before.st_mtime_ns}}
    with zipfile.ZipFile(downloads/'AFRILEARN_S16_RESULTS.zip') as archive:
        prefix = 'checkpoints/epoch_04/'
        for filename, expected in [('adapter_model.safetensors', config['teacher']['adapter_sha256']),
                                   ('adapter_config.json', config['teacher']['adapter_config_sha256'])]:
            data = archive.read(prefix+filename)
            if hashlib.sha256(data).hexdigest() != expected:
                raise ValueError('The epoch-04 adapter does not match E4.')
            # Keep a separate local safety copy, excluded from the cloud package.
            safety = output.parent/'e4-original-safety'/filename
            safety.parent.mkdir(parents=True, exist_ok=True)
            if safety.exists():
                if sha_file(safety) != expected:
                    raise ValueError('Existing safety copy differs; refusing to replace it.')
            else:
                with safety.open('xb') as dest:
                    dest.write(data)
            originals[filename] = {'sha256': expected, 'bytes': len(data)}
        training = [normalize_assessment(json.loads(line)) for line in archive.read('Training_Used.jsonl').splitlines()]
        validation = [normalize_assessment(json.loads(line)) for line in archive.read('Validation_Used.jsonl').splitlines()]
    if {r['family'] for r in training} & {r['family'] for r in validation}:
        raise ValueError('Original training and validation families overlap.')
    with zipfile.ZipFile(downloads/'AFRILEARN_S24_Q4_RESULTS.zip') as archive:
        benchmark_bytes = archive.read('Test_Cases.json')
        benchmark = json.loads(benchmark_bytes)
        historical = json.loads(archive.read('Q4_K_M_Neural_Results.json'))
    if hashlib.sha256(benchmark_bytes).hexdigest() != 'df6c58987fd00873f98ea2bfe74a01385ce524abd0ed2806aab98da95cad7d58':
        raise ValueError('The frozen S24 benchmark changed.')
    for case in benchmark:
        case['messages'] = assessment_messages(case)
    generated = {split: chat_cases(split) for split in ('train', 'validation', 'test')}
    assert_disjoint(training+generated['train'], validation+generated['validation'], benchmark+generated['test'])
    output.mkdir(parents=True, exist_ok=True)
    for name, rows in [('assessment_train', training), ('assessment_validation', validation),
                       ('assessment_test', benchmark), ('historical_e4_replies', historical),
                       *[('chat_'+split, rows) for split, rows in generated.items()]]:
        write_json(output/(name+'.json'), rows)
    backend = downloads/'AFRILEARN_S26_BACKEND'/'frozen_s19.py'
    if sha_file(backend) != '10d624d5099647dc06cadc99fb7063d22f33eefca42b3f9d5633c9c3961775ec':
        raise ValueError('The frozen S19 verifier differs from the recorded benchmark.')
    shutil.copyfile(backend, output/'frozen_s19.py')
    runtime = downloads/'AFRILEARN_CUDA_RUNTIME_b10485.tar.gz'
    with tarfile.open(runtime, 'r:gz') as archive:
        server = archive.extractfile('bin/llama-server')
        if not server or hashlib.sha256(server.read()).hexdigest() != config['engine']['server_sha256']:
            raise ValueError('Teacher runtime does not match the recorded E4 runtime.')
    # Kaggle expands nested archives during dataset ingestion. An opaque suffix
    # preserves the exact compressed bytes so the manifest remains verifiable.
    shutil.copyfile(runtime, output/(runtime.name+'.payload'))
    code = output/'job'
    code.mkdir()
    for source in HERE.iterdir():
        if source.suffix in ('.py', '.json', '.txt', '.md', '.ipynb'):
            shutil.copyfile(source, code/source.name)
    after = source_model.stat()
    if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
        raise ValueError('Original E4 changed during preparation.')
    files = {str(p.relative_to(output)).replace('\\','/'): {'sha256': sha_file(p), 'bytes': p.stat().st_size}
             for p in output.rglob('*') if p.is_file()}
    manifest = {'format': 1, 'teacher': config['teacher'], 'student': config['student'],
                'originals': originals, 'files': files,
                'counts': {'original_train': len(training), 'original_validation': len(validation),
                           'assessment_test': len(benchmark), **{('chat_'+split): len(rows) for split, rows in generated.items()}},
                'training_method': 'Sequence-level distillation from the exact E4 GGUF, mixed with original synthetic gold targets.',
                'limits': ['The legacy benchmark is synthetic and not independent educational validation.',
                           'Chat proxy checks do not establish semantic teaching quality.',
                           'GPU training and physical iPhone validation have not run during input preparation.']}
    write_json(output/'INPUT_MANIFEST.json', manifest)
    print(json.dumps({'prepared': str(output), 'counts': manifest['counts'], 'original_E4_unchanged': True}, indent=2))
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--downloads', type=Path, default=Path.home()/'Downloads')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    prepare(args.downloads, args.output)
