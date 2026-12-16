# E4 distillation preparation — 16 December 2026

**Status: prepared, not trained.** No 1.5B student has been trained, evaluated or deployed yet. GPU execution is blocked on access to a signed-in GPU notebook session. Kaggle is signed out in the accessible browser, and no Kaggle/Hugging Face compute credential is configured locally. The laptop has integrated AMD graphics, about 15.23 GiB usable RAM, and no CUDA training environment. No paid compute was provisioned.

## E4 preservation

The original S23 GGUF was opened read-only and its full SHA-256 matched `982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11`, with 4,683,073,472 bytes. GGUF identity and chat-template hashes also match the previous validation report. The model was not modified, requantized, renamed or replaced.

S16 epoch 04's adapter and configuration hashes match the E4 export manifest. Separate safety copies were written under ignored `training/private/e4-original-safety/`; the original archives remain untouched. These safety copies and the original GGUF are excluded from the GPU input archive. The GPU job downloads the already published original GGUF and verifies its full hash before teacher inference.

## Concrete prepared inputs

| Input | Count |
| --- | ---: |
| Original synthetic assessment training examples | 108 |
| Original assessment validation examples | 36 |
| Frozen S24 assessment test cases | 108 |
| New synthetic chat training prompts | 585 |
| New chat validation prompts | 37 |
| New chat test prompts | 60 |

Prompt hashes are disjoint across train/validation/test. Original assessment training and validation family IDs do not overlap. Synthetic chat tests use distinct inputs but are not independent educator validation. Data and benchmarks stay out of Git and Vercel.

The job uses the exact E4 GGUF as teacher, filters incomplete or failed teacher targets, preserves the original gold examples, trains a separate LoRA student on the pinned 1.5B checkpoint, selects by validation only, exports a new Q4_K_M GGUF, and compares that artifact against E4. No model change is made to the main app during preparation.

## Verified benchmark replay

Re-scoring the archived E4 replies with the recovered frozen verifier reproduces the original S24 numbers:

- Standalone status matches: **101/108 (93.52%)**.
- Guarded status matches: **102/108 (94.44%)**.
- Valid schemas: **106/108**.
- Joint rubric passes: **92/108**.
- Criterion decisions: **241/258 (93.41%)**.
- False full-credit decisions: **4 standalone, 1 guarded**.

This is a replay of existing E4 outputs, not new teacher inference or a student comparison. The raw joint metric's literal case-sensitive evidence check is preserved separately from the guarded verifier's normalized evidence rules. The reported 94.44% is a guarded synthetic assessment result, not general chat accuracy.

## Checks performed

Twelve CPU-side pipeline tests pass, covering input separation, assistant-only loss masking, no silent target truncation, teacher preservation/reuse, incomplete generations, metric definitions, quality comparison failure, and GGUF identity parsing. Notebook code cells compile. Input hashes, archive integrity and credential/weight exclusions are verified. Actual CUDA model loading, training and conversion remain untested until a GPU session is available.

## Release boundary

The initial comparison allows no observed regression against E4 on the declared automatic checks. Failed candidates are retained for analysis. Even a passing candidate needs paired-answer review and an actual iPhone test after one automatic download: real reply, airplane mode, close/reopen, another reply, and interrupted-download recovery. No script declares `physical_iphone_tested` or `production_ready` true. The production app remains on E4.
