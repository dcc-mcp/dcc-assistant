# DCC Buddy 宿主设计依据

Studio 0.2.0-rc.1 · sRGB · 2026-12-12 · 设计候选，尚未进行实机签样

## 依据与边界

以下资料用于判断面板位置、编辑对象、焦点和快捷键冲突。配色、字号、圆角、目标宽度和发送方式是 DCC Buddy 的设计回退值。厂商文档中的操作示例可能因版本、系统或用户键位不同而变化。这里没有读取用户首选项，也没有根据压缩截图取色。

- 适配器清单来源为 `studio/adapters/catalog.json`，目录修订为 `1a95e9a66992461d235d5cc67cee1f1cc52fd00a`。50 个键对应 49 个宿主，`roblox` 是 `roblox-studio` 的别名。目录有条目不代表本机已安装、可自动安装或已接通。
- 还对照了 [Desktop 应用目录](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/b32434c367cc06fbd1b70da4281b246a79f1dfdf/config/dcc-catalog.json)，加入另 13 个宿主，包括 DaVinci Resolve。目录名称与适配器 ID 仅用于查找样式。Epic Games Launcher 和 Unreal Engine 分开处理。
- 自定义宿主、网页和独立工作台不自动套用主题。所有按键只在明确聚焦的输入框内处理。保留键列表用于冲突检查，不能当成厂商完整键位表。

## 有来源的颜色与原生接口

| 宿主 | 可复核的具体依据 | 在设计中的使用 |
| --- | --- | --- |
| Maya | [AuroraView Maya 样例主题](https://github.com/try-auroraview/auroraview-maya/blob/7adc076adae004582ff8740396a01a7be0023801/examples/showcase/web/src/styles/theme.css) 指定画布 `#2B2B2B`、面板 `#373737`、输入底色 `#1E1E1E` 和强调色 `#5285A6`。Maya 2026 随附 MotionMaker 按钮也使用 `#5285A6`。 | 选择这些值作为嵌入面板基线。由 [workspaceControl](https://help.autodesk.com/cloudhelp/2026/ENU/Maya-Tech-Docs/Commands/workspaceControl.html) 宿主管理位置，保留 [Hotbox 与视图键](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-KeyboardShortcuts/files/GUID-8D330D02-98DC-441F-872E-4648BC23DCFF.htm)。 |
| 3ds Max | 2024 默认 `DefaultUI.clrx` 的 Background Odd、Background Even、3D Highlight 和 Pressed Buttons 分别为 `#444444`、`#515151`、`#383838`、`#5F8AC1`。浅色预设的奇偶行为 `#C8C8C8`、`#BEBEBE`。 | 深色四个角色沿用这组色值。浅色面板与文字另做对比度处理。遵从 [本地快捷键覆盖](https://help.autodesk.com/cloudhelp/2016/ENU/3DSMax/files/GUID-C14C1D13-0E8E-4471-9671-077FDFB156C8.htm)。 |
| Blender | 5.1 随附 `Blender_Light.xml` 的 panel_header 与 panel_back 是 `#CCCCCCFF`，editor_outline 是 `#B3B3B3FF`。同版 Dark XML 只含空主题节点。 | 浅色回退面板和画布分别使用 `#CCCCCC`、`#B3B3B3`。深色为设计值。接入时优先读取 [ThemeUserInterface](https://docs.blender.org/api/latest/bpy.types.ThemeUserInterface.html)。 |
| Unity | 2022.3.62f3c1 随附 HDRP WizardDark.uss 中部分控件使用 `#424242` 和 `#181818`。 | 这些值仅作为组件参照，未将 HDRP 控件样式当作整个编辑器的默认皮肤。 |
| Photoshop | [UXP 主题变量](https://developer.adobe.com/photoshop/uxp/2021/guides/theme-awareness/) 可提供前景、面板、分隔线和字号。 | 仅在 Photoshop 作用域读取 UXP 的 CSS 变量。Premiere 采用显式外观输入，遵循 [Adobe CSS 说明](https://developer.adobe.com/uxp/guides/how-to/recipes/css-styling/)。 |
| Unreal Engine | [Slate 样式颜色](https://dev.epicgames.com/documentation/unreal-engine/API/Runtime/SlateCore/FStyleColors?application_version=5.8) 与 [编辑器偏好](https://dev.epicgames.com/documentation/unreal-engine/unreal-editor-preferences?lang=en-US)。 | 优先由宿主按当前 Slate 主题提供颜色。 |
| Godot | [编辑器主题设置](https://docs.godotengine.org/en/stable/classes/class_editorsettings.html) 与 [编辑器缩放](https://docs.godotengine.org/en/stable/classes/class_editorinterface.html)。 | 使用实际编辑器主题、字号和缩放，避免对设备像素比重复放大。 |

仅记录发行包内可定位的资源名和 SHA-256，不再分发厂商文件。

| 资源 | SHA-256 |
| --- | --- |
| Maya 2026 · motionMaker/settings.py | `749d111d3f6bae3c7a2b5ae01df9613544c401f8744cc51dcb3301a92d7020b0` |
| 3ds Max 2024 · en-US/UI/DefaultUI.clrx | `6dfee9e762cbeb6767d13d94356f4dfac593fc4619f02588436a044d349b2998` |
| 3ds Max 2024 · en-US/UI/ame-light.clrx | `b01f2d96d61fe4a3d4cfb7b6d27e07c42a4b66dfaa3543c0a6a923b8a6bc5354` |
| Blender 5.1 · interface_theme/Blender_Light.xml | `710acb2951d1d81d0670f3f2cdab9b83de89fe6a9aa3ed81d776780a2b985d3c` |
| Unity 2022.3.62f3c1 · HDRP Editor/USS/WizardDark.uss | `c7c997ef0cef457e85ca1396d4640f315f5b86e5370375bae076a9ef670a2269` |

## 逐宿主参考

“焦点”列给出交还给宿主时的建议目标。应用自行校验目标是否存在以及是否允许切换。保留原生操作，不模拟执行。

| ID | 软件与来源 | 位置与焦点 | 设计取舍 | 依据类型 |
| --- | --- | --- | --- | --- |
| `maya` | [Maya](https://help.autodesk.com/cloudhelp/2024/ENU/Maya-Basics/files/GUID-4C954FB2-8B6A-4BBD-9695-DF432616D0D2.htm) | 通道盒 · viewport | 保留视口热盒，右侧通道列对齐数值。 | 操作参考 |
| `blender` | [Blender](https://docs.blender.org/manual/en/3.1/interface/window_system/regions.html) | 属性侧栏 · viewport | 沿用折叠属性分组，侧栏不接管视图导航。 | 操作参考 |
| `3dsmax` | [3ds Max](https://help.autodesk.com/cloudhelp/2027/ENU/3dsMax-Basics/files/3ds_max_interface_overview/command_panel/GUID-022DD0C5-CDC2-4118-94EB-68C3CACA7C34.html) | 修改器堆栈 · viewport | 卷展栏分隔层级，窄面板保留修改器顺序。 | 操作参考 |
| `houdini` | [Houdini](https://www.sidefx.com/docs/houdini/network/shortcuts.html) | 节点参数 · network | 网络路径与参数并列，长表达式用多行输入。 | 操作参考 |
| `nuke` | [Nuke](https://learn.foundry.com/nuke/content/getting_started/using_interface/tab_menu.html) | 节点属性 · nodeGraph | 压低界面对比干扰，节点图和查看器保留原键位。 | 操作参考 |
| `c4d` | [Cinema 4D](https://help.maxon.net/c4d/2025/en-us/Content/html/5821.html) | 属性管理器 · objectManager | 分栏标签贴近对象列表，拖动和搜索交还管理器。 | 操作参考 |
| `unreal` | [Unreal Engine](https://dev.epicgames.com/documentation/unreal-engine/unreal-editor-interface) | 细节面板 · levelViewport | 把详情与筛选放在同一侧，内容抽屉快捷键留给编辑器。 | 操作参考 |
| `unity` | [Unity Editor](https://docs.unity3d.com/cn/6000.0/Manual/InspectorItems.html) | 检视器 · sceneView | 沿用检视器标题行，场景和播放控制不随对话抢焦点。 | 操作参考 |
| `godot` | [Godot Engine](https://docs.godotengine.org/en/4.5/getting_started/introduction/first_look_at_the_editor.html) | 场景树 · sceneTree | 树形缩进呼应父子节点，运行与停止留给编辑器。 | 操作参考 |
| `zbrush` | [ZBrush](https://help.maxon.net/zbr/en-us/Content/html/user-guide/keyboard-shortcuts/shortcuts-by-palette/shortcuts-by-palette.html) | 雕刻工具架 · canvas | 大触点贴近侧架，笔尖移出后不擅自切换焦点。 | 操作参考 |
| `photoshop` | [Photoshop](https://developer.adobe.com/photoshop/uxp/2021/guides/theme-awareness/) | 图层面板 · canvas | 灰阶贴近画布，保留图层窄栏和画笔快捷键。 | 操作参考 |
| `aftereffects` | [After Effects](https://helpx.adobe.com/uk/after-effects/desktop/get-started/keyboard-shortcuts/keyboard-shortcuts-reference.html) | 合成时间线 · timeline | 时间码使用等宽数字，预览控制始终交由合成面板。 | 操作参考 |
| `davinci` | [DaVinci Resolve](https://www.blackmagicdesign.com/products/davinciresolve/edit/) | 剪辑检查器 · timeline | 保持中性灰与低饱和分隔线，避免色彩干扰审片。 | 操作参考 |
| `krita` | [Krita](https://docs.krita.org/en/reference_manual/popup-palette.html) | 画笔工具坞 · canvas | 保留画布专注模式和弹出调色板，操作不依赖悬停。 | 操作参考 |
| `mobu` | [MotionBuilder](https://help.autodesk.com/cloudhelp/2025/ENU/MotionBuilder-Reference/files/MotionBuilder-Windows/GUID-F377EAB6-8EBD-4024-8F30-38930CCF9404.html) | 传输控制 · transport | 让出播放条，按时间分组呈现动作检查。 | 操作参考 |
| `shogun` | [Shogun Post](https://vicon-help.atlassian.net/wiki/spaces/ShogunPost115/pages/276203268/Fix%2Bcommon%2Blabeling%2Bissues) | 标记轨迹 · timeline | 紧邻轨迹区排列时段，逐帧按键留在时间线。 | 操作参考 |
| `openusd` | [OpenUSD](https://openusd.org/24.08/tut_helloworld.html) | 场景层级 · stageTree | 分开层路径和对象路径，树形结构优先。 | 舞台概念 |
| `sketchup` | [SketchUp](https://help.sketchup.com/en/sketchup/dialog-boxes-and-trays) | 默认托盘 · viewport | 浅底托盘分组，绘制和推拉键留在模型窗口。 | 操作参考 |
| `autocad` | [AutoCAD](https://help.autodesk.com/cloudhelp/2022/ENU/AutoCAD-Core/files/GUID-C9DB1661-36D0-4E5B-99A0-43A6ACA46110.htm) | 命令行 · commandLine | 底部横向输入，回车换行以免与绘图命令确认混淆。 | 操作参考 |
| `freecad` | [FreeCAD](https://www.freecad.org/dev/design/zones/) | 组合视图 · modelTree | 模型树与任务页并存，保留选中项的可见性快捷键。 | 操作参考 |
| `openscad` | [OpenSCAD](https://files.openscad.org/documentation/manual/The_OpenSCAD_User_Interface.html) | 代码编辑器 · editor | 保留多行脚本排版和预览键，自动对齐参数。 | 操作参考 |
| `gaea` | [Gaea](https://docs.gaea.app/ui) | 地形节点 · graph | 沿地形图表组织结果，保留节点菜单。 | 操作参考 |
| `liquigen` | [LiquiGen](https://docs.jangafx.com/liquigen/pages/references/ui_reference.html) | 模拟图 · simulation | 把时间和参数分层，模拟控制始终留在宿主。 | 操作参考 |
| `speedtree` | [SpeedTree](https://docs.unity.com/en-us/speedtree-modeler/10/generation-editor) | 生长参数 · generator | 生成器层级紧邻属性，保留枝干选择。 | 操作参考 |
| `marmoset` | [Marmoset Toolbag](https://docs.marmoset.co/docs/setting-up-a-bake-project/) | 烘焙设置 · viewport | 按烘焙组呈现输出，保留视口材质判断。 | 操作参考 |
| `mari` | [Mari](https://learn.foundry.com/mari/Content/user_guide/layers/layers.html) | 通道与图层 · canvas | 按通道排列图层，留出画笔和投射空间。 | 操作参考 |
| `material-maker` | [Material Maker](https://www.materialmaker.org/doc) | 材质图 · graph | 把预览与节点图分开，纹理参数多行对齐。 | 操作参考 |
| `substance3d_designer` | [Substance 3D Designer](https://experienceleague.adobe.com/en/docs/substance-3d-designer/using/workspace/shortcuts) | 材质节点图 · graph | 输出口和参数分组，保留节点选择菜单。 | 操作参考 |
| `substance3d_painter` | [Substance 3D Painter](https://experienceleague.adobe.com/en/docs/substance-3d-painter/using/interface/settings/shortcuts) | 纹理集 · canvas | 让画笔区域保持安静，按纹理集汇总图层。 | 操作参考 |
| `katana` | [Katana](https://learn.foundry.com/katana/current/Content/ug/appendix_hotkeys/hotkeys.html) | 场景参数 · nodeGraph | 场景图与节点图分层，保留灯光参数输入。 | 操作参考 |
| `premiere` | [Premiere Pro](https://helpx.adobe.com/premiere/desktop/get-started/keyboard-shortcuts/default-keyboard-shortcuts.html) | 剪辑序列 · timeline | 标记与轨道紧邻，预留播放和出入点按键。 | 操作参考 |
| `kdenlive` | [Kdenlive](https://docs.kdenlive.org/en/user_interface/shortcuts.html) | 项目素材箱 · timeline | 监视器与轨道并置，以行距区分剪辑段。 | 操作参考 |
| `capcut` | [CapCut](https://www.capcut.com/resource/capcut-desktop-tutorial) | 字幕轨道 · timeline | 短字幕按片段分组，空间留给时间轨。 | 操作参考 |
| `obs` | [OBS Studio](https://obsproject.com/kb/obs-studio-overview) | 场景与来源 · preview | 预览窗保持可见，录制与推流控制不映射到对话。 | 操作参考 |
| `openscreen` | [OpenScreen](https://getopenscreen.com/docs/intro/) | 录屏预览 · preview | 以预览为中心，缩放和修剪使用独立区域。 | 操作参考 |
| `touchdesigner` | [TouchDesigner](https://docs.derivative.ca/Network_Editor) | 算子网络 · network | 算子路径紧凑排列，保留容器跳转和播放。 | 操作参考 |
| `wwise` | [Wwise](https://www.audiokinetic.com/download/documents/WwiseProjectAdventure_en.pdf#page=68) | 混音台 · transport | 沿混音条分配宽度，保留试听和切换布局。 | 操作参考 |
| `illustrator` | [Illustrator](https://helpx.adobe.com/illustrator/desktop/get-started/preferences-and-settings/default-keyboard-shortcuts-for-illustrator.html) | 画板与路径 · artboard | 绘制工具与属性并列，路径编辑使用原生快捷键。 | 操作参考 |
| `gimp` | [GIMP](https://docs.gimp.org/3.0/pdf/gimp-keys-en.pdf#page=1) | 工具选项 · canvas | 双侧工具坞留出中间画布，预留选区和画笔操作。 | 操作参考 |
| `comfyui` | [ComfyUI](https://docs.comfy.org/zh/interface/shortcuts) | 工作流队列 · workflow | 回车发送文字，组合键保留给队列，避免意外提交任务。 | 操作参考 |
| `photocraft` | [PhotoCraft](https://github.com/dcc-mcp/dcc-mcp-photocraft) | 照片检查 · preview | 照片对照保持中性底，翻图操作归预览区。 | 仅目录，待核对原生界面 |
| `roblox-studio` | [Roblox Studio](https://create.roblox.com/docs/studio/overview) | 资源管理器 · explorer | 物体树和属性连贯显示，测试模式保持独立。 | 操作参考 |
| `tiled` | [Tiled](https://doc.mapeditor.org/en/stable/manual/keyboard-shortcuts/) | 图块与图层 · map | 紧凑网格匹配图块，笔刷键留在地图编辑区。 | 操作参考 |
| `renderdoc` | [RenderDoc](https://developers.meta.com/vr/documentation/unity/ts-renderdoc-renderstage/) | 事件浏览器 · eventBrowser | 事件编号和管线属性等宽对齐，保留帧内导航。 | 集成文档 |
| `tracy` | [Tracy](https://wolf.nereid.pl/projects/tracy-profiler/) | 性能时间线 · timeline | 纳秒与毫秒分列，缩放时间轴时不截获滚轮。 | 项目说明 |
| `shotgrid` | [Flow Production Tracking](https://help.autodesk.com/cloudhelp/ENU/SG-Supervisor-Artist/files/sa-review-approval/SG_Supervisor_Artist_sa_review_approval_sa_overlay_player_html.html) | 版本审片 · reviewPlayer | 按版本整理意见，长批注支持多行编辑。 | 操作参考 |
| `excel` | [Excel](https://support.microsoft.com/en-us/accessibility/excel/keyboard-shortcuts-in-excel) | 工作表窗格 · worksheet | 范围地址等宽显示，编辑与移动单元格的键交还工作表。 | 操作参考 |
| `powerpoint` | [PowerPoint](https://support.microsoft.com/en-us/accessibility/powerpoint/use-keyboard-shortcuts-to-create-powerpoint-presentations) | 幻灯片窗格 · slide | 幻灯片缩略图留在宿主，放映键不触发对话。 | 操作参考 |
| `word` | [Word](https://support.microsoft.com/en-us/accessibility/word/keyboard-shortcuts-in-word) | 文档窗格 · document | 按段落组织修改说明，保留正文编辑手势。 | 操作参考 |
| `epic` | [Epic Games Launcher](https://www.epicgames.com/help/c-32735058/c-31292734/managing-the-library-a14280729) | 内容库 · library | 库搜索与对话隔离，避免误触启动。 | 操作参考 |
| `modo` | [Modo](https://learn.foundry.com/modo/content/help/pages/modo_interface/exploring_layout.html) | 项目属性 · viewport | 紧邻工具属性组织选项，保留组件选择切换。 | 操作参考 |
| `cascadeur` | [Cascadeur](https://cascadeur.com/help/interface/viewport) | 姿势时间线 · timeline | 姿势段落与时间标记相邻，播放不抢焦点。 | 操作参考 |
| `blockbench` | [Blockbench](https://blockbench.net/wiki/guides/blockbench-overview-tips/) | 大纲视图 · outliner | 按方块组组织层级，保留编辑模式切换。 | 操作参考 |
| `nomad` | [Nomad Sculpt](https://nomadsculpt.com/manual/interface) | 触控工具架 · canvas | 优先触控与手写笔，避免悬停依赖和跨面板手势。 | 操作参考 |
| `marvelous` | [Marvelous Designer](https://support.marvelousdesigner.com/hc/en-us/articles/47358318005913-Property-Editor) | 版片属性 · pattern | 二维版片与三维服装并排，避免覆盖缝线。 | 操作参考 |
| `clo3d` | [CLO 3D](https://support.clo3d.com/hc/en-us/articles/115000374247-Object-Browser) | 服装属性 · pattern | 以面料和部件为组，保留模拟控制。 | 操作参考 |
| `gaffer` | [Gaffer](https://www.gafferhq.org/documentation/1.2.9.0/Interface/ControlsAndShortcuts/index.html) | 节点编辑器 · graph | 按节点上下文显示路径，保留图编辑操作。 | 操作参考 |
| `clarisse` | [Clarisse](https://github.com/dcc-mcp/dcc-mcp-desktop/blob/b32434c367cc06fbd1b70da4281b246a79f1dfdf/config/dcc-catalog.json) | 场景浏览器 · browser | 层级与属性并排，保留浏览器选择。 | 仅目录，待核对原生界面 |
| `embergen` | [EmberGen](https://docs.jangafx.com/embergen/pages/references/ui_reference.html) | 模拟节点 · simulation | 按模拟步骤分段，时间推进留给宿主。 | 操作参考 |
| `o3de` | [Open 3D Engine](https://www.docs.o3de.org/docs/user-guide/editor/entity-inspector/) | 实体检查器 · viewport | 实体列表和组件栈并排，保留视口焦点。 | 操作参考 |
| `omniverse` | [NVIDIA Omniverse](https://docs.omniverse.nvidia.com/composer/latest/interface.html) | 舞台属性 · stage | 舞台树与属性紧邻，预留视口导航。 | 操作参考 |
| `rhino` | [Rhino 3D](https://docs.mcneel.com/rhino/8/help/en-us/commands/commandhistory.htm) | 命令提示 · commandLine | 命令历史沿底部展开，避免重复建模命令。 | 操作参考 |
