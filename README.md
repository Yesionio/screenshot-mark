# Screenshot Mark · GNOME 截图标注

纯 JavaScript/GJS 实现的 GNOME Shell 扩展。使用 GNOME 内置截图界面截图后，通知保留“在文件中显示”，增加“标注”按钮。点击按钮打开随扩展打包的 GTK4 编辑器，可覆盖保存或另存为 PNG。

扩展入口运行在 Shell 中，编辑器由独立 `gjs -m` 进程运行。无需 Python、Node.js、npm 或第三方标注程序，也无需编译 JavaScript；打包时自动编译 gettext 翻译和 GSettings 设置架构。

## 功能

- 矩形框、圆形/椭圆框、画笔、马赛克、直线、文字；直线的“箭头”属性默认开启，关闭后绘制普通线段。
- 无 HeaderBar 的图片窗口，初始尺寸跟随图片，超过屏幕时按比例缩小；图片占满内容区。
- 顶部标题行显示文件名与未保存状态，右上角关闭；下方工具容器放置六个普通图标按钮，右侧独立属性容器随当前工具切换，直接调整颜色、线宽、笔刷大小、字号、箭头开关等；各工具独立保留设置，跨窗口及重启后自动恢复。两个区域在窄窗口中分别支持横向滚动。
- 图片延伸到上下控件背后，以柔和的深色渐变衬托标题和底栏；顶部工具区与属性区采用独立的深灰圆角底板。底部提供撤销、重做、缩放、适应窗口、保存和另存为，工具常驻显示。
- 按住 Shift 绘制正方形或正圆。
- 设置颜色、线宽、字号和马赛克块大小。
- 撤销/重做、缩放、100% 显示、适应窗口，滚动查看大图。
- 保存覆盖当前文件；另存为保留原图，后续保存以新文件为目标。
- PNG 导出保持原图像素尺寸和透明度；关闭时提示未保存修改。
- 保存采用 Gio 临时文件与原子替换，并通过 etag 检查外部修改；冲突时可取消、另存为或明确覆盖。

“画笔”为不透明的自由曲线，调大笔刷即可覆盖图片内容；“马赛克”沿拖动笔迹涂抹像素化，支持单击点涂，可分别调整笔刷大小和马赛克块大小。标注按绘制顺序叠加，马赛克会处理此前已经合成的内容。图片重新打开时是普通 PNG；标注操作和撤销历史只在当前编辑窗口中保留。

## 运行环境

当前目标及验证环境：Fedora 45、GNOME Shell 51.1、GJS 1.90.1、GTK 4.24、libadwaita 1.10。元数据只声明 GNOME Shell 51。

需要 GJS、GTK4、libadwaita、GdkPixbuf、Cairo、Pango/PangoCairo 的 GObject introspection 绑定，以及用于安装和打包的 `gnome-extensions`、gettext（`msgfmt`）、`glib-compile-schemas` 和 `zip`。维护翻译还需要 `xgettext`、`msgmerge` 和 `msginit`。若缺少，可在 Fedora 安装：

```bash
sudo dnf install gjs gtk4 libadwaita gdk-pixbuf2 pango cairo-gobject gnome-shell gettext glib2 zip
```

## 安装

在项目目录运行（安装到当前用户，不使用 sudo）：

```bash
bash scripts/install.sh
```

首次安装或更新后注销并重新登录，然后启用：

```bash
gnome-extensions enable screenshot-mark@Yesionio.github.com
```

也可以在 GNOME“扩展”应用中启用 **Screenshot Mark**。Wayland 下不能通过 Alt+F2 → r 重启 Shell，应注销重登。

扩展 UUID 为 `screenshot-mark@Yesionio.github.com`，界面名称为 **Screenshot Mark**。从旧 UUID `screenshot-mark@yesion` 迁移时，请先禁用旧扩展，再安装并启用新版，避免重复注入通知按钮。已有工具设置会继续保留。

安装脚本会检查编辑器依赖、打包、安装，不自动注销当前会话或修改其他扩展的启用状态。

仅生成安装包：

```bash
bash scripts/pack.sh
```

输出为 `dist/screenshot-mark@Yesionio.github.com.shell-extension.zip`，包含扩展入口、通知桥接模块、完整编辑器、编译后的翻译和 README。安装已有包：

```bash
gnome-extensions install --force dist/screenshot-mark@Yesionio.github.com.shell-extension.zip
```

## 使用

1. 按 Print Screen 打开 GNOME 内置截图界面，选择区域、窗口或屏幕并完成截图。
2. 在截图通知中点击“标注”。如果横幅已经收起，可在通知列表中查看尚未清除的通知。
3. 点击上方悬浮工具区的图标选中工具，在右侧属性区直接调整设置，然后在图片上绘制；工具名称和快捷键可通过悬停提示查看。
4. 点击底部保存图标覆盖当前文件，或另存为图标保留原图。首次另存为默认建议带 `-annotated.png` 后缀的文件名（简体中文为 `-标注.png`）。可拖动顶部标题行或工具行的空白处移动窗口，或使用桌面的 Super+拖动操作。

文字工具：点击图片即可就地输入，颜色、字号实时预览；按 Enter 或点击画布空白处确认，Esc 取消本次输入或修改。确认后拖动文字可调整位置，双击已有文字可重新编辑；选中文字后，右侧颜色和字号作用于当前文字。每次添加、移动或修改均可撤销和重做。缩放会保留正在输入的文字，切换工具、保存或关闭窗口前会先提交有效内容。

各工具的颜色、线宽／笔刷大小、字号、马赛克块大小和箭头开关通过 GSettings 自动保存；关闭窗口或重新启动后，新窗口会恢复最后修改的值。修改设置立即记忆，即使放弃图片修改也会保留。多个已打开窗口各自保持当前设置，只写入用户实际调整的属性；同一属性以后一次调整为准。选中旧文字查看其颜色和字号不会改写全局默认值，在属性区主动调整时才保存。工具设置不写入图片，不影响已有笔画或撤销记录。

工具设置的 schema 为 `org.gnome.shell.extensions.screenshot-mark.editor`，路径为 `/org/gnome/shell/extensions/screenshot-mark/editor/`。
首次启动会迁移旧路径 `/io/github/screenshot_mark/editor/` 下的有效设置，已有新设置优先，旧数据不删除；迁移完成后不会再次导入。
标准 GNOME dconf 后端的迁移需要系统提供 `dconf` 命令。命令缺失或迁移失败时，编辑器仍可使用新设置，并在下次启动重试。

靠近图片边缘时，文字会自动向内调整；整段文字放不进图片时显示提示，请缩小字号或减少文字后再确认，也可按 Esc 取消。空白新增不产生标注，已有文字改为空白时保留原内容。字号以原图像素计算，显示大小随画布缩放变化。

编辑器也可以直接运行，便于编辑已有截图或开发调试：

```bash
bash scripts/build.sh
gjs -m editor/main.js '/绝对路径/截图.png'
```

| 操作 | 快捷键 |
| --- | --- |
| 保存 / 另存为 | Ctrl+S / Ctrl+Shift+S |
| 撤销 / 重做 | Ctrl+Z / Ctrl+Shift+Z，也支持 Ctrl+Y |
| 放大 / 缩小 | Ctrl++ / Ctrl+-，或 Ctrl+滚轮 |
| 100% / 适应窗口 | Ctrl+0 / Ctrl+9 |
| 取消当前绘制 | Esc |
| 矩形 / 椭圆 / 画笔 / 马赛克 | R / E / P / M |
| 直线（可带箭头） / 文字 | A 或 L / T |
| 关闭窗口 | Ctrl+W |

## 国际化

源码以英文为基础文案和默认回退语言，使用 GNOME 标准 gettext，目前提供简体中文（`zh_CN`）。通知按钮、编辑器工具与属性、提示、无障碍标签、保存和错误对话框跟随系统语言；没有对应翻译时显示英文。系统提供的 GTK 对话框使用系统自身的翻译。

安装和打包会自动编译并携带翻译和设置架构。从源码运行编辑器前，先执行 `bash scripts/build.sh`；生成的 `locale/` 和 `schemas/gschemas.compiled` 不纳入版本控制。临时指定编辑器语言（需要系统安装相应 locale）：

```bash
LANGUAGE=en LC_ALL=en_US.UTF-8 gjs -m editor/main.js '/path/to/image.png'
LANGUAGE=zh_CN LC_ALL=zh_CN.UTF-8 gjs -m editor/main.js '/path/to/image.png'
```

修改英文文案后，更新模板和已有翻译，再编辑 `po/*.po` 中的 `msgstr` 并重新编译：

```bash
bash scripts/i18n.sh update
bash scripts/i18n.sh compile
```

新增语言时使用 `msginit --input=po/screenshot-mark.pot --locale=语言代码 --output-file=po/语言代码.po`，然后填写翻译并编译。新增包含文案的源码文件时，将路径加入 `po/POTFILES`。保留 `%s` 等格式占位符和文件扩展名。

## 测试

核心测试无需显示服务器：

```bash
gjs -m tests/core.js
bash scripts/build.sh
gjs -m tests/settings.js
LANGUAGE=en LC_ALL=en_US.UTF-8 gjs -m tests/i18n.js en
LANGUAGE=zh_CN LC_ALL=zh_CN.UTF-8 gjs -m tests/i18n.js zh_CN
LANGUAGE=fr LC_ALL=fr_FR.UTF-8 gjs -m tests/i18n.js en
gjs -m tests/notifications.js
```

在 GTK 图形会话运行界面测试和启动检查：

```bash
LANGUAGE=en LC_ALL=en_US.UTF-8 gjs -m tests/ui.js
LANGUAGE=zh_CN LC_ALL=zh_CN.UTF-8 gjs -m tests/ui.js
gjs -m editor/main.js --smoke-test '/绝对路径/截图.png'
```

界面测试会短暂显示窗口和文件选择器，使用临时图片，检查拖拽坐标、文字就地输入与预览、移动和重新编辑、空白输入、边缘溢出与修正、缩放和工具切换、撤销/重做、覆盖保存、另存为取消、关闭提示和外部修改处理。拖拽测试直接调用手势处理器，不模拟真实鼠标事件；中文测试检查字符串提交与渲染，不代替输入法人工验收。启动检查在 700ms 后关闭未修改且没有输入草稿或对话框的测试窗口。

在支持 headless compositor 的 GNOME 51 系统运行真实 Shell 接入测试：

```bash
bash scripts/test-shell.sh
```

该脚本创建独立 D-Bus 会话、配置和数据目录，启动 headless GNOME Shell，使用临时测试扩展调用 GNOME 自身的截图流程。检查全屏、区域、窗口截图通知、连续截图文件区分、标注动作启动正确编辑器、录屏结束通知排除、禁用扩展后方法和按钮清理。不会安装到日常桌面的扩展目录；结束时关闭测试 Shell。日志和测试截图保留在输出的临时目录，设置 `PI_SCRATCH_DIR` 可以指定临时目录的父目录。

测试扩展位于 `tests/shell/`，不会打入产品包，也不应手动安装到日常桌面。

## 兼容范围与限制

- 通知接入使用 GNOME Shell 内部 API，升级主版本后需重新验证。首版覆盖内置截图界面的区域、窗口和屏幕模式；绕过截图界面的直接截图快捷键、第三方截图工具及独立 D-Bus 截图调用不属于当前入口覆盖范围。
- 每次截图通过 `screenshot-taken` 提供的文件对象与本次通知配对，不通过标题翻译或“最新文件”猜测。无法唯一配对时保留原通知，不显示标注动作。
- 系统禁止截图落盘时，不提供覆盖文件的标注入口。
- 编辑器始终导出 PNG；另存为非 `.png` 名称时追加扩展名。文件中不保存标注图层或历史，也不自动替换剪贴板中的原始截图。
- 大图的活动笔迹预览会重绘整张图片，可能降低编辑器响应速度；图片处理在独立进程中执行。
- 已在本机自动验证绘图与导出、真实 GTK 窗口及 headless Shell 接入。实际桌面的横幅视觉效果、真实鼠标拖拽、中文输入法、多显示器与不同 HiDPI 比例还应人工体验确认。
- 当前对话框使用 libadwaita 仍支持的 `Adw.MessageDialog`，部分属性访问可能输出弃用提示，不影响运行。

## 故障排查与卸载

查看扩展信息和用户日志：

```bash
gnome-extensions info screenshot-mark@Yesionio.github.com
journalctl --user -b -o cat | grep -E 'Screenshot Mark|screenshot-mark|Gjs'
```

先直接运行编辑器可区分 GTK 依赖问题与 Shell 通知接入问题。扩展加载新代码通常需要注销重登，单纯禁用后启用可能仍使用 Shell 已缓存的 JavaScript 模块。

卸载：

```bash
gnome-extensions disable screenshot-mark@Yesionio.github.com
gnome-extensions uninstall screenshot-mark@Yesionio.github.com
```

已经打开的编辑器独立运行，可以保存后关闭。

## 代码结构

- `extension.js`：通知筛选、注入、编辑器启动和生命周期清理。
- `notificationBridge.js`：通知与截图文件的短时配对及回退逻辑。
- `editor/main.js` / `window.js`：独立 GJS 入口、GTK4 界面及保存交互。
- `editor/canvas.js` / `geometry.js`：画布交互、缩放和坐标处理。
- `editor/document.js`：历史、修改状态与原子保存。
- `editor/render.js`：Cairo/Pango 绘图、马赛克与 PNG 编码。
- `i18n.js` / `po/` / `scripts/i18n.sh`：编辑器翻译加载、翻译模板和 gettext 维护流程。
- `editor/settings.js` / `schemas/`：各工具默认设置的 GSettings 读写与取值范围。

## 许可证

Screenshot Mark 的代码、脚本、文档及随附图标采用 **GPL-2.0-or-later** 许可证。
你可以按 GNU 通用公共许可证第 2 版，或自行选择的任何后续版本，重新分发和修改本项目。
本项目不提供任何担保，包括适销性或特定用途适用性的默示担保。完整条款见 [LICENSE](LICENSE)。
