# AfriLearn E4 → 1.5B student

Status: **E4 teacher generation completed; student setup restarted with saved teacher checkpoints**. Input and teacher hashes passed, GPU offload was verified, and all six teacher response sets were saved. No trained student weights, student quality result, or physical iPhone result exists yet. The main app remains on the original E4.

Run: [AfriLearn E4 distillation, version 5](https://www.kaggle.com/code/medikalshop/afrilearn-e4-to-1p5b?scriptVersionId=383884406) (private), with version 4's output attached to reuse teacher replies. Earlier setup runs caught Kaggle expanding the nested runtime archive and the engine suppressing GPU allocation logs at its default verbosity. The corrected package uses an opaque `.payload` suffix and detailed engine logs. Version 4 completed teacher generation, then an unrelated TensorFlow/protobuf import conflict stopped the PyTorch student loader; version 5 disables the unused TensorFlow/Flax backends before imports. Integrity and GPU checks remain enabled.

Fresh E4 baseline: 100/108 standalone status decisions, 102/108 guarded decisions, 106/108 schema-valid answers, four standalone false full-credit decisions and one guarded false full-credit decision. The separate 60-case chat proxy macro score is 0.95. These are synthetic regression/proxy measurements, not independent educational validation.

This is sequence-level knowledge distillation: the exact original E4 GGUF supplies responses, and a smaller student learns those checked responses alongside the original synthetic training targets. The student is a new trained model, not an unchanged pretrained replacement. Original E4 files and adapter archives are opened read-only. A separate local adapter safety copy is made outside the cloud package.

## Recovered identity

- Teacher: `AfriLearn-E4-Q4_K_M.gguf`, 4,683,073,472 bytes.
- Teacher SHA-256: `982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11`.
- Matching adapter: S16 `checkpoints/epoch_04`; its hash matches the export manifest. The S16 summary recommends epoch 03 for one objective, but that is not the adapter used to export E4, so it is not substituted.
- Student base: `Qwen/Qwen2.5-1.5B-Instruct`, immutable revision `989aa7980e4cf806f80c7fef2b1adb7bc71aa306`.
- Teacher runtime: the user's b10485 CUDA archive, with the exact recorded server binary hash.
- Student export: the same pinned llama.cpp commit, starting from the newly trained FP16 student, then Q4_K_M.

## Prepare locally

```powershell
py -3 training/distill/build_notebook.py
py -3 training/distill/prepare.py --output training/private/e4-inputs-v1
py -3 -m unittest discover -s training/distill -p test_distillation.py -v
```

Preparation checks the original GGUF and adapter hashes, preserves a separate adapter safety copy, recovers the exact frozen verifier and benchmark, and rejects train/validation/test prompt overlap. The original Downloads archives are never extracted in place. Inputs, model checkpoints, and results are excluded from Git and Vercel. Source code and new synthetic prompt templates may be committed; private original data stays local.

The prepared cloud input package excludes both the local E4 GGUF and the adapter safety copy. The GPU job downloads the already published original GGUF itself and checks its SHA-256. No Hugging Face token is needed for these public model sources. No Firebase credentials or GitHub token are included.

## Run the GPU notebook

Use the generated `AfriLearn_E4_to_1p5B.ipynb`. Attach the prepared input ZIP as a **private dataset**, select a **T4 or newer GPU**, and enable Internet for the initial model downloads. Use the existing CUDA-enabled torch; the notebook does not replace it with CPU torch. It checks every input file hash before executing the job.

The local computer has integrated AMD graphics and no installed CUDA/PyTorch training environment. The signed-in Kaggle session now uses the available free T4 GPUs; the training inputs and notebook are private. No paid compute has been provisioned.

The job:

1. Downloads/resumes the five E4 byte ranges and verifies the original full-file hash.
2. Generates teacher training targets and fresh paired evaluation replies using the original GGUF. Cached responses are stored per model and prompt identity.
3. Rejects truncated responses and failed answer/format proxies. Original assessment labels are preserved, and rubric teacher outputs must match their labels and evidence requirements.
4. Evaluates the untrained 1.5B baseline on validation inputs, then trains LoRA adapters with assistant-only loss. No prompt-only or truncated-target examples count as training.
5. Selects an epoch using validation only. Final test responses are not used to select a checkpoint.
6. Reloads the selected adapter, evaluates the trained HF student, merges a separate FP16 copy, and exports a distinct Q4_K_M GGUF.
7. Evaluates that GGUF through the same pinned inference engine as E4 and writes the paired results, actual training log, model hash, file size, and chat template hash.

Outputs are under `/kaggle/working/AfriLearn_Student_E4_v1`. Large temporary downloads and conversion files stay in `/kaggle/temp/afrilearn-e4-distillation`. Teacher and student are not loaded simultaneously. Completed teacher responses are reusable after interruption. Training has epoch adapter snapshots but does not yet save optimizer-resume state; an interrupted training phase requires a fresh training run.

## Quality comparison

The original recovered data contains 108 training examples and 36 validation examples. The separate S24 assessment benchmark has 108 synthetic cases. Its reported **94.44%** is the guarded wrapper's 102/108 result; the original GGUF's standalone status score is 101/108. Neither is independent educational validation.

New train/validation/test chat prompts cover arithmetic, science explanations, short African poems, base R histogram code, vocabulary, and follow-up questions. Their automatic checks are objective or format proxies; they do not fully judge factual explanation or poetry quality. Macro averaging limits domination by easy arithmetic cases.

The initial automatic comparison requires no fewer correct assessment decisions than the freshly measured E4, no increased false full-credit count, no lower schema validity, and no drop in the macro chat proxy score. The GGUF target budget is 1.5 GB. These thresholds are declared in `config.json` before training. A candidate that fails is preserved for analysis and is not deployed. Matching a finite test set does not guarantee identical quality on every future question.

## Offline iPhone release remains a separate measured step

After a trained candidate passes comparison, its own file hash and GGUF chat template must be pinned in a separate model descriptor and download release. Its model storage must use a separate OPFS directory and receipt so it cannot invalidate E4's saved proof. The existing main app already has one-time streamed downloads, integrity checks, local engine caching, and inference-gated readiness.

Before changing the production default, test the actual student in an installed iPhone app: initial download, real reply, airplane mode, close/reopen, another reply, and interrupted-download recovery. Browser storage retention and device memory remain real constraints. No automatic metric sets `physical_iphone_tested` or `production_ready` to true.
