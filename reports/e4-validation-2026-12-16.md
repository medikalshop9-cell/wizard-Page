# Original E4 validation — 16 December 2026

**Result:** the exact AfriLearn E4 GGUF loaded and generated answers using wllama 4.1.0's Safari Asyncify compatibility CPU backend. It also reopened and answered a new question with the browser network set to Offline and HTTP cache disabled. **No physical iPhone was available; iPhone performance and stability remain unverified.**

## Identity and environment

The source file was opened read-only from the S23 deployment folder. Its full SHA-256 was checked before the test and again after streaming it into browser OPFS:

```text
AfriLearn-E4-Q4_K_M.gguf
4,683,073,472 bytes
982914e103bf0d6969378253c18785744db27c1392e3e725f4c9740fc1963d11
```

The runtime reported `AfriLearn E4 Research`, `qwen2`, 28 layers, 3,584 embedding dimensions. Its loaded chat template matched the original GGUF template hash `cd8e9439f0570856fd70470bf8889ebd8b5d1107207f67a5efb46e342330527f`.

Windows desktop, 15.23 GiB usable system RAM, 16 logical processors. The test used two CPU threads, context 1,024, batch 32, microbatch 32, seed 42, temperature 0, Jinja enabled, and no WebGPU. The same Asyncify compatibility worker was forced in both browsers. Desktop RAM availability was low during the test; these timings are observations, not a performance benchmark.

## Observed answers

| Test | Browser | Time to first token | Total generation |
| --- | --- | ---: | ---: |
| Four-line Africa poem | Chromium 159, online | 48.61 s | 84.64 s |
| Base R histogram code | Chromium 159, online | 24.97 s | 50.35 s |
| Base R histogram code after offline reload | Chrome 158, Offline | 51.23 s | 64.56 s |

The poem response completed with `stop`:

```text
Across the vast, sun-kissed plains, Africa,
Lions roar, and ancient rivers sing their praise.
Cultures weave their threads of history, bold and free,
In every heartbeat, the continent's spirit raises.
```

The online R request produced this code, also ending with `stop`:

```r
hist(c(2,3,3,4,5,6,6,6,8), main="Histogram", xlab="Values")
```

The new offline prompt was: “Write one line of base R code to plot a histogram of c(1,2,2,3). Return only the R code.” It produced:

```r
hist(c(1,2,2,3))
```

The R interpreter was not run as part of this test. These small examples verify real inference and requested-language following; they do not revalidate the reported research benchmark or overall educational quality.

## Offline procedure and evidence

Two independent browser profiles each made one initial model transfer. The private loopback server recorded exactly two completed GGUF GETs, each 4,683,073,472 bytes, beginning at `12:32:19.062Z` and `12:40:02.964Z` UTC. There was no additional model GET on the offline reopen.

In native Chrome, DevTools Network was set to **Offline**, with **Disable cache** enabled, before reloading the page. The shell reopened, found the verified OPFS model, and enabled Start. Start loaded the saved file Blob, verified the actual loaded template, and ran a real inference probe returning `Ready`. Ready took **83.31 seconds** including the probe. A subsequent new R prompt completed with `offline: true` while DevTools still showed **0 B transferred over network**. The loopback server was stopped before the answer completed. Network settings were restored and the temporary tab was closed afterwards.

This proves cached offline inference with the original E4 on the tested desktop compatibility engine. It does not prove physical iPhone memory feasibility, storage retention, installation, or sustained inference. The full 4.68 GB model was never uploaded to an external service or committed to Git.

## Shipping boundary

`experiments/e4/` is an isolated validation build. `/e4-test/` hosts only that page and its local runtime. The existing production `/app/` is unchanged and still uses its previous model. Do not advertise production E4 support until the physical iPhone test passes. The original E4 weights and fine-tuned adapter have not been modified, replaced, retrained, or requantized.
