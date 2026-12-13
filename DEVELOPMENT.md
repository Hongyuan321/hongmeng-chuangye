# 开发与验收

## 本地复现

安装 Node.js 22 或以上版本，无需安装第三方包。在解压后的项目目录运行以下命令。

```sh
node --test test.cjs batch.test.cjs flow.test.cjs pilot.test.cjs scan.test.cjs
```

修改 batch.html、studio.css、batch-core.js、batch-ui.js、qr.js 或 scan-template.html 后，先运行 `node build.cjs`，再执行测试。构建会更新 coubei.html 和 scan.html，保留多文件版本。生成文件不应直接手改。

## 结构

| 文件 | 责任 |
|---|---|
| index.html | 单品报价、最低成团人数和预算分组算法 |
| batch-core.js | 金额转分、接龙解析、库存与产能、退单压力测试、公开报价、分杯和 CSV |
| batch-ui.js | 菜单、复核、交付状态、剪贴板、存档和打印 |
| batch.html、studio.css | 多品界面和响应式打印样式 |
| build.cjs | 内联脚本与样式，生成 coubei.html |
| qr.js | [Project Nayuki 二维码生成库](https://github.com/nayuki/QR-Code-generator/tree/master/typescript-javascript)，MIT 许可，完整许可见文件开头。由 qrcodegen.ts（Git blob e2ef90b2eede8b3ce36fc03dc21d9e4f66b06fdd）用 Node 24 stripTypeScriptTypes 的 transform 模式转译，补充 CommonJS 导出 |
| scan-template.html、scan.html | 顾客扫码页面模板和生成文件，复用门店的解码与点单逻辑 |
| lan.cjs | 只提供 scan.html 文件的局域网 HTTP 服务 |
| pilot.html | 解析匿名记录，核算时间成本及复用情况 |
| pilot.csv、pilot.example.csv | 空表和虚构样本 |

## 重要约束

1. 计价以整数分计算，最低报价向上取整，最高可优惠金额向下取整。
2. 任何无法解析的行阻止整单报价；相同取杯码按最后一次整单替换，强制人工复核。取杯码是索引，不能验证持有人身份。
3. 公开报价只组合允许的字段。分杯标签不展示金额，领取 CSV 含顾客应付金额，不含成本。
4. 交付阶段不允许直接修改价格。发生领取后必须先核实交付状态，防止编辑后把已领记录丢掉。
5. 模拟页面测试仅覆盖程序事件和状态转换，不能证明实际排版、系统剪贴板、浏览器文件下载与打印正常。

## 对账数据

金额保存在整数分字段。未核对的订单没有记录，空记录与已经确认收款为零含义不同。收到减去退款等于净收，原单金额减去约定减免等于应收。逐笔算出少收、多收后再分别累加。

用保留码 `@GROUP` 表示整团统一付款，它不是合法取杯码。整团模式下只能有一条记录，领取表仍逐码导出。旧版交付备份读取时没有任何收退款记录。新版备份重算明细与汇总，无法判断凭证真伪。当前版本只保存最后状态，不是财务流水。

## 真机手工测试清单

以下项目待设备验证，结果请记录浏览器版本与日期。

- [ ] Windows Edge 打开本地文件，试跑 [门店案例](PILOT.md)。
- [ ] 安卓或鸿蒙手机检查 360 像素宽度下的表单、取杯码、软键盘遮挡与长按复制。
- [ ] 浏览器拒绝剪贴板权限时仍可手工复制。不支持本机存储时不能显示保存成功。
- [ ] 两个页面打开同一份存档，先保存 A，再从 B 保存，应提示冲突。
- [ ] 检查 A4 预览的多页断行、每张序号、成本字段和已领排除。关闭打印对话框后再打印报价，应恢复普通模式。
- [ ] 用电子表格导入 CSV，按文本读取取杯码。检查含前导零的编号、中文和金额。

请保留匿名最小复现用例，不要把门店私有资料提交为测试样本。
