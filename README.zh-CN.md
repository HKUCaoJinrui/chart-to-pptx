# ChartThaw

把截图还原成可编辑的 PowerPoint 图表。数据保存在内嵌的 Excel 工作簿里，也能单独下载。

[在线使用](https://hkucaojinrui.github.io/chart-to-pptx/) · [下载示例 PPT](examples/edited.pptx) · [安装技能](#安装技能) · [English](README.md)

[![把三月的数据从 38 改成 72，右侧蓝色柱子随之升高。](media/edit.gif)](examples/edited.pptx)

示例 PPT 里，三月的数值是 72。右键单击第一页的图表，选「编辑数据」，把 `B4` 改回 38，蓝色柱子就会跟着变。

## 用自己的图

在[网页版](https://hkucaojinrui.github.io/chart-to-pptx/)右上角切换到中文。粘贴截图，核对表格里的数值，再点「下载 PowerPoint」。

- 手上有原始数据的话，选「粘贴表格」，连表头一起贴。缺失值留空，百分数带上 `%`。
- 中文标签读不准时，点「核对标签」，可以从 Excel 一次粘贴整列名称。
- 要把图放回原来的 PPT，在「Excel 等格式」里选「原图比例单页」，再把图表复制过去。默认尽量保留原图的配色和刻度，也可以套用现有图表的样式。

<details>
<summary>对比原图、自动排版和套用模板的效果</summary>

[![左上为原图，另外三张是 PowerPoint 导出的图表。](media/appearances.png)](examples/three-looks.pptx)

[原图](examples/office-lines.png) · [单页 PPT](examples/match.pptx) · [三种样式](examples/three-looks.pptx) · [配套 Excel](examples/match.xlsx)

「还原原图」会估算字体，标题需要自己核对。如果以后还要改数据，数值可能超出原图刻度，可以把数值轴设成「自动调整」。示例第三页的配色和字体可以用作模板。

</details>

## 处理整份 PPT

有好几页截图要换，点「打开 PPTX」，选「批量识别」。核对后勾选「在副本中替换」。图表留在原位，其他页面和备注不变。[看操作演示](media/deck.gif) · [下载原文件](examples/two-pictures.pptx)

图表和 Excel 里的数值对不上时，点「导出核对表」。在「差异」页可以查到具体哪一页、哪个单元格有出入。比如[这份 PPT](examples/try-me.pptx) 第三页，图表里的三月数据是 84，工作簿里却是 48。[查看核对表](examples/deck-report.xlsx)

工作簿丢失时，可以用图表上次保存的数值在副本里恢复「编辑数据」。公式和没画进图里的数据无法找回。[恢复方法](skills/chart-thaw/references/recovery.md)

## 读数有多准

[这张折线图](examples/line-check.pptx)里，三月的读数是 61.8，原始数据是 62。打开[工作簿](examples/match.xlsx)，`Data` 里用的是核对后的 62，`Evidence` 里还能查到最初的读数。

截图里的数值都是估算。先看坐标轴的单位和刻度，再核对每个数。空白不一定是零。折线按横轴上能看到的刻度取样，可能漏掉中间的点。

在 661 张单色条形图和柱形图中，632 张的每个读数误差都在全图最大值的 1% 以内，同时读对所有类别名的有 512 张。堆叠图要格外小心，82 张里只有 15 张通过了这两项检查。[测试方法和出错的例子](BENCHMARK.md#automatic-reading)

## 安装技能

只用网页版可以跳过这一步。在项目目录运行下面的命令。

```sh
npx skills add HKUCaoJinrui/chart-to-pptx --skill chart-thaw
```

> 用 $chart-thaw 把第二页的截图换成能改数据的图表。位置和配色照旧，读不清的数留空，另存一份。

脚本需要 Node.js 20+ 和 Python 3.10+。也可以把 [chart-thaw](skills/chart-thaw) 文件夹复制到项目的 `.agents/skills/` 或 `.claude/skills/` 目录。[命令行示例](README.md#use-the-agent-skill)

<details>
<summary>从 PDF 里选图，或识别中文标签</summary>

能选中文字的 PDF 可以用 `--text-labels` 提取类别名。数值仍需核对。下载仓库后，在根目录运行下面的命令，试用[示例 PDF](examples/figures.pdf)。

```sh
python -m pip install pypdfium2 Pillow
python skills/chart-thaw/scripts/paper.py examples/figures.pdf --list-images
python skills/chart-thaw/scripts/paper.py examples/figures.pdf --page 1 --image 2 --out picker.html
```

打开 `picker.html`，框选图表，保留刻度和图例，点「读取所选区域」。

另一个例子取自 [ChartQA 论文第 9 页](https://aclanthology.org/2022.findings-acl.177.pdf#page=9)。[可编辑的 PPT](examples/figure4.pptx) 对应图 4 右半部分，六个百分数都按原图核对过。

只有中文截图时，可以试试 [Windows 文字识别](skills/chart-thaw/references/images.md#read-names-with-windows)。[测试用的 80 个中文类别名](BENCHMARK.md#chinese-names)里，内置识别器一个也没读对，Windows 读对了 79 个，直接从 PDF 提取文字则全部正确。

</details>

## 离线使用与隐私

网页版在浏览器里处理文件，不会上传图表。GitHub Pages 会记录访问者的 IP 地址。要离线用，在 [index.html](index.html) 页面点「Download raw file」，下载后用浏览器打开即可。

分享前请检查 PPT 副本中的原图、备注和链接。即使改过数值，原图里仍可能留着旧数据。带图复核页和对照页也包含原图。

[MIT 许可证](LICENSE)
