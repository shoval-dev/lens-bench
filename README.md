# Lens Bench · CPU 点列图对照页

[打开测试页](https://shoval-dev.github.io/lens-bench/) · [复测报告](RESULTS.md) · [原始数据](evidence/) · [性能分支](https://github.com/shoval-dev/lens-bench/tree/spot-performance)

这是独立测试站，不是上游主页。为什么不只比较两版？因为作者可以选择只接受纯 JS 的调度和成图改动。第二行就是那一份独立提交，并非在完整候选上屏蔽 Wasm。也可以单独将第三行切到“模拟无 Wasm”检查回退。

- `fixtures.py` 从固定 Git 提交导出运行文件。`runs/` 保留上游版权、许可证与字体授权；只提供两份处方的目录，调整脚本引用，去掉访问计数脚本与打赏图片，阻止测试副本被索引，不改计算代码。不要把 `runs/` 当作完整的镜头站点使用。
- `bench.js` 依次打开同源测试页面，使用原版控件，监听 Spot Worker 消息。每轮每版本刷新页面，连续生成两次；六轮覆盖三版本的全部排列。首轮先跑原版，作为所有输出的参照。离开前台会停止。点击到 `done` 为计时区间；计时外对每格画布的 RGBA 做 SHA-256，并比较统计值、比例尺、物距及光线数。
- 页面不会提交测试数据。导出的 JSON 包含浏览器 UA、可见并行度、提交、参数、每次实际引擎、耗时、统计和像素摘要，分享前请自行检查。`variant` 为 0 原版 / 1 纯 JS / 2 完整候选，`click` 为 0 首次 / 1 重复。`diffPanels` 为从 0 开始的行优先序号；非有限数及负零序列化为字符串。逐光线比较另见 [Node 测试](https://github.com/shoval-dev/lens-bench/blob/spot-performance/tools/test-spot.cjs)。

## 本机运行

```sh
git clone -b gh-pages https://github.com/shoval-dev/lens-bench.git lens-bench-pages
cd lens-bench-pages
# 可选：从提交重新导出测试副本，检查是否与仓库已有文件一致
python fixtures.py .
git diff --exit-code
# 可选：用 LLVM 23.1.7 和 wasm-ld 验证模块与源码一致
node runs/2f93439/tools/build-spot-simd.mjs --check
python -m http.server 8731 --bind 127.0.0.1
```

打开 `http://127.0.0.1:8731/`。请使用标准克隆（不加 `--single-branch`），以便复建时能读取性能分支中的提交。

基于 [anvcor/lens-bench](https://github.com/anvcor/lens-bench)，GPL-3.0-only，见 [LICENSE](LICENSE)；自托管字体见 [OFL.txt](runs/fonts/OFL.txt)。

## 第二阶段

[实拍与 MTF 对照页](https://shoval-dev.github.io/lens-bench/imaging.html) · [结果和复核说明](IMAGING.md)。此页另用 `imaging.py` 生成测试副本，不替换第一版三个固定提交。

## 第三阶段 · Spot WebGPU

[混合精度三路对照](https://shoval-dev.github.io/lens-bench/gpu.html) · [独立报告](GPU.md) · [新版演示](https://shoval-dev.github.io/lens-bench/runs/preview.html) · [V2 演示](https://shoval-dev.github.io/lens-bench/runs/preview-v2.html)。依次运行 `python fixtures.py .`、`python imaging.py .`、`python gpu.py .`。V1 CPU 与 V2 实拍 / MTF 对照仍指向原有提交，混合精度对照及新版演示取自 `9cff978`。V2 原提交通过 `spot-performance-v2` 标签保留，重新导出需要本地具备这些 Git 对象。
