"""GPU job: exact E4 GGUF teacher -> LoRA student -> paired GGUF evaluation.

This script does not deploy a model or modify the website. Every output is a
separate candidate. It fails rather than substituting a different teacher.
"""
import argparse
import contextlib
import gc
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import random
import re
import shutil
import site
import subprocess
import tarfile
import time
import urllib.request

from prepare import sha_file, write_json, write_jsonl
from prompts import fingerprint, proxy_check
from metrics import assessment_metrics, chat_metrics, compare, parse_payload
from gguf_meta import metadata

HERE = Path(__file__).resolve().parent


def read_json(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def verify_inputs(inputs, config):
    manifest = read_json(inputs/'INPUT_MANIFEST.json')
    if manifest['teacher']['sha256'] != config['teacher']['sha256']:
        raise ValueError('Input package is not for the original E4.')
    for name, entry in manifest['files'].items():
        path = (inputs/name).resolve()
        if not path.is_relative_to(inputs.resolve()) or sha_file(path) != entry['sha256']:
            raise ValueError('Input integrity check failed: '+name)
    return manifest


def download_teacher(config, scratch):
    teacher = config['teacher']
    destination = scratch/teacher['file']
    if destination.exists():
        if destination.stat().st_size == teacher['bytes'] and sha_file(destination) == teacher['sha256']:
            return destination
        raise ValueError('Existing teacher differs from E4. It was left untouched.')
    partial = destination.with_suffix('.gguf.partial')
    position = partial.stat().st_size if partial.exists() else 0
    if position > teacher['bytes']:
        raise ValueError('Oversized partial teacher; refusing to overwrite it.')
    with partial.open('ab') as target:
        while position < teacher['bytes']:
            part = position // teacher['part_bytes']
            start = position % teacher['part_bytes']
            size = min(teacher['part_bytes'], teacher['bytes']-part*teacher['part_bytes'])
            url = teacher['release']+teacher['file']+'.part'+str(part+1).zfill(2)
            headers = {'User-Agent': 'AfriLearn-E4-distillation'}
            if start:
                headers['Range'] = f'bytes={start}-'
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=120) as source:
                if start and source.status != 206:
                    raise ValueError('Teacher source did not honor the resume range.')
                received = 0
                while block := source.read(4*1024**2):
                    if received+len(block) > size-start:
                        raise ValueError('Teacher source returned oversized data.')
                    target.write(block)
                    received += len(block)
                    position += len(block)
                target.flush()
                if received != size-start:
                    raise ValueError('Incomplete teacher transfer. Rerun to resume.')
            print(f'Teacher bytes saved: {position}/{teacher["bytes"]}', flush=True)
    if sha_file(partial) != teacher['sha256']:
        raise ValueError('Downloaded teacher SHA-256 differs from original E4.')
    partial.rename(destination)
    return destination


def extract_runtime(inputs, scratch, config):
    destination = scratch/'e4-runtime'
    server = destination/'bin/llama-server'
    if not server.exists():
        destination.mkdir(parents=True, exist_ok=True)
        runtime = inputs/'AFRILEARN_CUDA_RUNTIME_b10485.tar.gz.payload'
        if not runtime.exists():
            runtime = inputs/'AFRILEARN_CUDA_RUNTIME_b10485.tar.gz'
        with tarfile.open(runtime, 'r:gz') as archive:
            for member in archive.getmembers():
                path = (destination/member.name).resolve()
                if not path.is_relative_to(destination.resolve()):
                    raise ValueError('Unsafe runtime archive path.')
                if member.issym():
                    link = (path.parent/member.linkname).resolve()
                    if not link.is_relative_to(destination.resolve()):
                        raise ValueError('Unsafe runtime symlink.')
            archive.extractall(destination, filter='data')
    if sha_file(server) != config['engine']['server_sha256']:
        raise ValueError('Teacher inference runtime changed.')
    return server


@contextlib.contextmanager
def llama_server(server, model, config, output):
    import requests
    paths = [str(server.parent), '/usr/local/cuda/lib64']
    for root in site.getsitepackages():
        paths.extend(str(p) for p in Path(root).glob('nvidia/*/lib'))
    env = {**os.environ, 'LD_LIBRARY_PATH': ':'.join(paths)+':'+os.environ.get('LD_LIBRARY_PATH','')}
    log_path = output/(model.stem+'-server.log')
    with log_path.open('ab') as log:
        process = subprocess.Popen([str(server), '-m', str(model), '--host', '127.0.0.1',
                                    '--port', str(config['engine']['port']), '-c', str(config['engine']['context']),
                                    '-ngl', '99', '-t', '4', '--parallel', '1', '-lv', '5'],
                                   stdout=log, stderr=subprocess.STDOUT, env=env)
        base = 'http://127.0.0.1:'+str(config['engine']['port'])
        try:
            for _ in range(180):
                if process.poll() is not None:
                    raise RuntimeError('Pinned GPU runtime failed: '+log_path.read_text(errors='replace')[-8000:])
                try:
                    if requests.get(base+'/health', timeout=2).ok:
                        break
                except requests.RequestException:
                    pass
                time.sleep(1)
            else:
                raise TimeoutError('GPU model did not become healthy.')
            log.flush()
            if not re.search(r'offloaded\s+[1-9]\d*(?:/\d+)?\s+layers?\s+to\s+GPU',log_path.read_text(errors='replace')):
                raise RuntimeError('GPU offload was not verified: '+log_path.read_text(errors='replace')[-12000:])
            yield base
        finally:
            process.terminate()
            try:
                process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


def api_complete(base, messages, max_tokens):
    import requests
    start = time.monotonic()
    response = requests.post(base+'/v1/chat/completions', timeout=180, json={
        'messages': messages, 'max_tokens': max_tokens, 'temperature': 0,
        'top_k': 1, 'top_p': 1, 'min_p': 0, 'repeat_penalty': 1,
        'presence_penalty': 0, 'frequency_penalty': 0, 'seed': 42, 'stream': False})
    response.raise_for_status()
    result = response.json()
    return result['choices'][0]['message']['content'], time.monotonic()-start, result['choices'][0].get('finish_reason')


def cache_replies(cases, complete, path, identity):
    cached = {}
    if path.exists():
        for line in path.read_text(encoding='utf-8').splitlines():
            row = json.loads(line)
            if row['identity'] != identity:
                raise ValueError('Reply cache belongs to another model or checkpoint.')
            cached[row['id']] = row
    with path.open('a', encoding='utf-8') as stream:
        for index, case in enumerate(cases):
            key = case['id']
            prompt_sha = fingerprint(case['messages'])
            if key in cached:
                if cached[key]['prompt_sha256'] != prompt_sha:
                    raise ValueError('Cached prompt changed: '+key)
                continue
            answer, seconds, finish_reason = complete(case['messages'])
            row = {'id': key, 'identity': identity, 'prompt_sha256': prompt_sha,
                   'reply': answer if finish_reason == 'stop' else '', 'seconds': seconds,
                   'finish_reason': finish_reason, 'raw_reply': answer}
            stream.write(json.dumps(row, ensure_ascii=False)+'\n')
            stream.flush()
            cached[key] = row
            if (index+1) % 10 == 0:
                print(f'{path.stem}: {index+1}/{len(cases)}', flush=True)
    return cached


def load_verifier(inputs):
    spec = importlib.util.spec_from_file_location('e4_frozen_s19', inputs/'frozen_s19.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def teacher_phase(config, inputs, scratch, output, verifier):
    teacher = download_teacher(config, scratch)
    server = extract_runtime(inputs, scratch, config)
    datasets = {name: read_json(inputs/(name+'.json')) for name in (
        'assessment_train', 'assessment_validation', 'assessment_test', 'chat_train', 'chat_validation', 'chat_test')}
    replies = {}
    engine_key = hashlib.sha256(json.dumps(config['engine'],sort_keys=True).encode()).hexdigest()
    identity = config['teacher']['sha256']+':'+config['engine']['server_sha256']+':'+engine_key
    with llama_server(server, teacher, config, output) as base:
        complete = lambda messages: api_complete(base, messages, config['engine']['max_tokens'])
        for name, cases in datasets.items():
            replies[name] = cache_replies(cases, complete, output/('teacher_'+name+'.jsonl'), identity)
    training = []
    rejected = []
    for case in datasets['assessment_train']:
        # Preserve the original gold examples, then distill only teacher outputs
        # that also match those labels, schema and evidence checks.
        training.append({'id': 'gold-'+case['id'], 'messages': case['messages'], 'target': case['gold_response'], 'source': 'original_s16_gold'})
        reply = replies['assessment_train'][case['id']]['reply']
        bits, invalid, parsed = verifier.parse_neural(case, reply)
        if parsed and not invalid and bits == case['gold_bits'] and parse_payload(reply).get('status') == case['expected']:
            training.append({'id': 'teacher-'+case['id'], 'messages': case['messages'], 'target': reply, 'source': config['teacher']['sha256']})
        else:
            rejected.append(case['id'])
    for case in datasets['chat_train']:
        reply = replies['chat_train'][case['id']]['reply']
        if proxy_check(case, reply):
            training.append({'id': 'teacher-'+case['id'], 'messages': case['messages'], 'target': reply, 'source': config['teacher']['sha256']})
        else:
            rejected.append(case['id'])
    if len(training) < 300:
        raise ValueError('Too few verified teacher examples for a useful candidate.')
    write_jsonl(output/'distillation_train.jsonl', training)
    write_json(output/'teacher_filter.json', {'accepted': len(training), 'rejected_ids': rejected,
                                            'note': 'Keyword and format checks are only proxies for open chat quality.'})
    metrics = {'assessment': assessment_metrics(datasets['assessment_test'], replies['assessment_test'], verifier),
               'chat': chat_metrics(datasets['chat_test'], replies['chat_test'])}
    write_json(output/'teacher_metrics.json', metrics)
    if sha_file(teacher) != config['teacher']['sha256']:
        raise ValueError('Teacher changed during inference.')
    return datasets, metrics, server, teacher


def encode_example(tokenizer, row, max_length):
    prompt = tokenizer.apply_chat_template(row['messages'], tokenize=False, add_generation_prompt=True)
    prompt_ids = tokenizer.encode(prompt, add_special_tokens=False)
    answer_ids = tokenizer.encode(row['target']+tokenizer.eos_token, add_special_tokens=False)
    if not answer_ids or len(prompt_ids)+len(answer_ids) > max_length:
        return None
    return {'input_ids': prompt_ids+answer_ids, 'labels': [-100]*len(prompt_ids)+answer_ids}


def train_student(config, datasets, verifier, output, scratch):
    # This is a PyTorch-only job. Kaggle also installs unrelated TensorFlow/JAX
    # versions whose optional imports can conflict with the pinned converter.
    os.environ['USE_TF'] = '0'
    os.environ['USE_FLAX'] = '0'
    import torch
    import transformers
    import peft
    from transformers import AutoModelForCausalLM, AutoTokenizer, get_linear_schedule_with_warmup
    from peft import LoraConfig, get_peft_model
    settings = config['student']
    random.seed(settings['seed'])
    torch.manual_seed(settings['seed'])
    tokenizer = AutoTokenizer.from_pretrained(settings['base'], revision=settings['revision'])
    tokenizer.pad_token = tokenizer.pad_token or tokenizer.eos_token
    model = AutoModelForCausalLM.from_pretrained(settings['base'], revision=settings['revision'],
                torch_dtype=torch.float16, device_map={'':0}, attn_implementation='sdpa')

    def hf_complete(messages):
        model.eval()
        encoded = tokenizer.apply_chat_template(messages, tokenize=True, add_generation_prompt=True, return_tensors='pt').to('cuda:0')
        start = time.monotonic()
        with torch.inference_mode():
            result = model.generate(encoded, attention_mask=torch.ones_like(encoded), do_sample=False,
                max_new_tokens=config['engine']['max_tokens'], pad_token_id=tokenizer.pad_token_id)
        answer = tokenizer.decode(result[0, encoded.shape[-1]:], skip_special_tokens=True)
        eos = model.generation_config.eos_token_id
        eos = eos if isinstance(eos,list) else [eos]
        finished = int(result[0,-1]) in eos or result.shape[-1]-encoded.shape[-1] < config['engine']['max_tokens']
        return answer, time.monotonic()-start, 'stop' if finished else 'length'

    def evaluate(label, identity):
        replies = {}
        for name in ('assessment_validation', 'chat_validation'):
            replies[name] = cache_replies(datasets[name], hf_complete, output/(label+'_'+name+'.jsonl'), identity)
        result = {'assessment': assessment_metrics(datasets['assessment_validation'], replies['assessment_validation'], verifier),
                  'chat': chat_metrics(datasets['chat_validation'], replies['chat_validation'])}
        # The final test is not used to select an epoch.
        result['selection_score'] = (result['assessment']['correct_rate'] + result['assessment']['joint_correct_rate'] + result['chat']['macro_proxy_rate']) / 3
        write_json(output/(label+'_validation.json'), result)
        return result

    baseline = evaluate('untrained_1p5b', settings['revision'])
    model = get_peft_model(model, LoraConfig(r=settings['rank'], lora_alpha=settings['alpha'],
                lora_dropout=0.05, bias='none', task_type='CAUSAL_LM',
                target_modules=['q_proj','k_proj','v_proj','o_proj','gate_proj','up_proj','down_proj']))
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={'use_reentrant':False})
    model.enable_input_require_grads()
    model.config.use_cache = False
    raw = [json.loads(line) for line in (output/'distillation_train.jsonl').read_text(encoding='utf-8').splitlines()]
    encoded = [result for row in raw if (result := encode_example(tokenizer,row,settings['max_length'])) is not None]
    if len(encoded) < max(300, int(0.8*len(raw))):
        raise ValueError('Too many targets exceed the sequence budget. Do not train on truncated answers.')
    optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=settings['learning_rate'], weight_decay=0.01)
    steps_per_epoch = math.ceil(len(encoded)/settings['accumulation'])
    scheduler = get_linear_schedule_with_warmup(optimizer, math.ceil(steps_per_epoch*settings['epochs']*0.05), steps_per_epoch*settings['epochs'])
    scaler = torch.amp.GradScaler('cuda')
    best_score = -1
    best = output/'best_adapter'
    log = []
    step = 0
    for epoch in range(1, settings['epochs']+1):
        model.train()
        random.shuffle(encoded)
        optimizer.zero_grad(set_to_none=True)
        for index, row in enumerate(encoded):
            group_start = index//settings['accumulation']*settings['accumulation']
            divisor = min(settings['accumulation'], len(encoded)-group_start)
            batch = {key: torch.tensor([value], device='cuda:0') for key,value in row.items()}
            batch['attention_mask'] = torch.ones_like(batch['input_ids'])
            with torch.autocast('cuda', dtype=torch.float16):
                loss = model(**batch).loss
            if not torch.isfinite(loss):
                raise ValueError('Non-finite training loss; stopping without promotion.')
            scaler.scale(loss/divisor).backward()
            if (index+1)%settings['accumulation'] == 0 or index+1 == len(encoded):
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_([p for p in model.parameters() if p.requires_grad],1.0)
                old_scale = scaler.get_scale()
                scaler.step(optimizer)
                scaler.update()
                if scaler.get_scale() >= old_scale:
                    scheduler.step()
                    step += 1
                optimizer.zero_grad(set_to_none=True)
                log.append({'epoch':epoch,'step':step,'loss':float(loss.detach()),'learning_rate':scheduler.get_last_lr()[0]})
                if len(log)%10 == 0:
                    write_json(output/'training_log.json',log)
                    print('Training',log[-1],flush=True)
        model.config.use_cache = True
        checkpoint = output/('adapter_epoch_'+str(epoch))
        model.save_pretrained(checkpoint)
        tokenizer.save_pretrained(checkpoint)
        metrics = evaluate('epoch_'+str(epoch), sha_file(checkpoint/'adapter_model.safetensors'))
        if metrics['selection_score'] > best_score:
            best_score = metrics['selection_score']
            # Replacing this run's own selected adapter never touches E4 inputs.
            model.save_pretrained(best)
            tokenizer.save_pretrained(best)
        model.config.use_cache = False
    if step < 1:
        raise ValueError('No optimizer step completed. This is not a trained student.')
    write_json(output/'training_log.json',log)
    write_json(output/'training_provenance.json',{'teacher_sha256':config['teacher']['sha256'],
        'student_base':settings['base'],'student_revision':settings['revision'],'optimizer_steps':step,
        'accepted_examples':len(encoded),'rejected_overlength':len(raw)-len(encoded),
        'best_validation_score':best_score,'untrained_validation':baseline,
        'versions':{'torch':torch.__version__,'transformers':transformers.__version__,'peft':peft.__version__},
        'peak_gpu_bytes':torch.cuda.max_memory_allocated()})
    del model, optimizer, scheduler, scaler
    gc.collect()
    torch.cuda.empty_cache()
    # Reload only the selected adapter on the pinned base, then merge a new copy.
    from peft import PeftModel
    base = AutoModelForCausalLM.from_pretrained(settings['base'],revision=settings['revision'],torch_dtype=torch.float16,device_map={'':0})
    model = PeftModel.from_pretrained(base,best)
    model.config.use_cache = True
    final_hf = {}
    for name in ('assessment_test','chat_test'):
        final_hf[name] = cache_replies(datasets[name],hf_complete,output/('student_hf_'+name+'.jsonl'),sha_file(best/'adapter_model.safetensors'))
    write_json(output/'student_hf_metrics.json',{
        'assessment':assessment_metrics(datasets['assessment_test'],final_hf['assessment_test'],verifier),
        'chat':chat_metrics(datasets['chat_test'],final_hf['chat_test'])})
    merged = model.merge_and_unload()
    merged_path = scratch/'student_merged_hf'
    merged.save_pretrained(merged_path,safe_serialization=True,max_shard_size='2GB')
    tokenizer.save_pretrained(merged_path)
    del model, base, merged
    gc.collect()
    torch.cuda.empty_cache()
    return merged_path


def export_student(config, merged, scratch, output):
    source = scratch/'llama.cpp'
    commit = config['engine']['llama_cpp_commit']
    if not (source/'.git').exists():
        subprocess.run(['git','init',str(source)],check=True)
        subprocess.run(['git','-C',str(source),'remote','add','origin','https://github.com/ggml-org/llama.cpp.git'],check=True)
        subprocess.run(['git','-C',str(source),'fetch','--depth','1','origin',commit],check=True)
        subprocess.run(['git','-C',str(source),'checkout','--detach','FETCH_HEAD'],check=True)
    actual = subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'],text=True).strip()
    if actual != commit:
        raise ValueError('Export engine revision mismatch.')
    env = {**os.environ,'PYTHONPATH':str(source/'gguf-py')+os.pathsep+os.environ.get('PYTHONPATH','')}
    import sys
    f16 = scratch/(config['run_name']+'-F16.gguf')
    candidate = output/(config['run_name']+'-Q4_K_M.gguf')
    subprocess.run([sys.executable,str(source/'convert_hf_to_gguf.py'),str(merged),'--outfile',str(f16),'--outtype','f16','--model-name',config['run_name']],check=True,env=env)
    build = source/'build-cpu'
    subprocess.run(['cmake','-S',str(source),'-B',str(build),'-DCMAKE_BUILD_TYPE=Release','-DGGML_CUDA=OFF','-DLLAMA_BUILD_TESTS=OFF','-DLLAMA_BUILD_TOOLS=ON','-DLLAMA_CURL=OFF'],check=True)
    subprocess.run(['cmake','--build',str(build),'--target','llama-quantize','-j','2'],check=True)
    subprocess.run([str(build/'bin/llama-quantize'),str(f16),str(candidate),'Q4_K_M'],check=True)
    if candidate.stat().st_size > config['gate']['max_student_gguf_bytes']:
        raise ValueError('Student GGUF exceeds the intended mobile size budget.')
    return candidate


def final_evaluation(config, datasets, verifier, server, candidate, teacher_metrics, output):
    identity = sha_file(candidate)
    meta = metadata(candidate)
    if meta['fields'].get('general.architecture') != 'qwen2' or meta['fields'].get('general.file_type') != 15:
        raise ValueError('Student export has an unexpected architecture or quantization.')
    with llama_server(server,candidate,config,output) as base:
        complete = lambda messages: api_complete(base,messages,config['engine']['max_tokens'])
        a = cache_replies(datasets['assessment_test'],complete,output/'student_assessment_test.jsonl',identity)
        c = cache_replies(datasets['chat_test'],complete,output/'student_chat_test.jsonl',identity)
    student = {'assessment':assessment_metrics(datasets['assessment_test'],a,verifier),
               'chat':chat_metrics(datasets['chat_test'],c)}
    verdict = compare(teacher_metrics,student,config['gate'])
    report = {'teacher_sha256':config['teacher']['sha256'],'student_sha256':identity,
              'student_bytes':candidate.stat().st_size,'teacher':teacher_metrics,'student':student,
              'student_before_quantization':read_json(output/'student_hf_metrics.json'),
              'comparison':verdict,'test_cases_used_for_training':False,
              'limitations':['The assessment set is a legacy synthetic regression benchmark.',
                             'Chat automatic checks are proxies; review paired answers.',
                             'HF-to-GGUF differences include merging, runtime and precision, so they do not isolate quantization alone.',
                             'Physical iPhone offline reopen and memory tests are still required.']}
    write_json(output/'quality_report.json',report)
    write_json(output/'candidate_manifest.json',{'name':config['run_name'],'file':candidate.name,
        'bytes':candidate.stat().st_size,'sha256':identity,'trained':True,
        'teacher_sha256':config['teacher']['sha256'],'quality_report_sha256':sha_file(output/'quality_report.json'),
        'chat_template_sha256':meta['chat_template_sha256'],'gguf':meta,
        'automatic_comparison_passed':verdict['automatic_comparison_passed'],
        'physical_iphone_tested':False,'production_ready':False})
    print(json.dumps(report,indent=2),flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--inputs',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--scratch',type=Path,required=True)
    args = parser.parse_args()
    inputs,output,scratch = args.inputs.resolve(),args.output.resolve(),args.scratch.resolve()
    if output == inputs or output.is_relative_to(inputs) or scratch == inputs or scratch.is_relative_to(inputs):
        raise ValueError('Inputs are immutable. Choose separate scratch and output paths.')
    config = read_json(HERE/'config.json')
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError('A CUDA GPU session is required. No training has started.')
    if torch.cuda.get_device_capability(0) < (7,5):
        raise RuntimeError('Choose a T4 or newer GPU for the supplied CUDA teacher runtime.')
    output.mkdir(parents=True,exist_ok=True)
    scratch.mkdir(parents=True,exist_ok=True)
    os.environ['HF_HOME'] = str(scratch/'hf-cache')
    os.environ['HF_HUB_DISABLE_TELEMETRY'] = '1'
    os.environ['WANDB_DISABLED'] = 'true'
    if shutil.disk_usage(scratch).free < 20*1024**3:
        raise RuntimeError('Allow at least 20 GiB scratch space before downloading models.')
    manifest = verify_inputs(inputs,config)
    write_json(output/'run_config.json',config)
    write_json(output/'input_provenance.json',manifest)
    write_json(output/'hardware.json',{'gpu':torch.cuda.get_device_name(0),'gpu_bytes':torch.cuda.get_device_properties(0).total_memory,'torch':torch.__version__})
    verifier = load_verifier(inputs)
    verifier.self_test()
    datasets,teacher_metrics,server,teacher = teacher_phase(config,inputs,scratch,output,verifier)
    merged = train_student(config,datasets,verifier,output,scratch)
    candidate = export_student(config,merged,scratch,output)
    final_evaluation(config,datasets,verifier,server,candidate,teacher_metrics,output)
    if sha_file(teacher) != config['teacher']['sha256']:
        raise ValueError('Teacher safety verification failed.')


if __name__ == '__main__':
    main()
