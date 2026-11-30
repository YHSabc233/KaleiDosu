#!/usr/bin/env python3
# 生成 web/versions.html：把更新日志翻译成人话的版本故事页。
# 内容为人工整理，发新版本后在这里补一条再重新生成即可。
import html
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent

# (版本, 日期, 主题, 一句话, [重点...], [(标签, 其他改动)...])
V = [
    ("0.8.15", "2026-11-18", "下载不断线，关于重做",
     "大谱面不再下一半就断，还能直接打曲名搜谱面；「关于」也重写成了六块说明。",
     ["下载超时拆成两段：连上之前 12 秒没动静才换源；开始下载后只要还在走就一直等，连续 20 秒没新数据才中断",
      "失败原因分开显示「这个源没响应」和「传输中途卡住」，不再一律写超时",
      "下载框可以直接打曲名：列出封面、作者、难度数、星数、模式，点一条自动填 ID",
      "「关于」重做：这是什么 / 数据来源 / 格式算法 / 免责声明 / 隐私 / 致谢"],
     [("新增", "列表默认只显示含标准难度的谱面集，可勾选显示全部模式；其他模式有橙色提醒"),
      ("新增", "搜索走自己的服务端调 osu 官方 API，曲名显示原文；搜索挂了只提示一句，填 ID 照旧"),
      ("新增", "↑↓ 在结果间移动、回车先选中再确认；关掉弹层会清空列表和选中状态"),
      ("变更", "关于弹层改成固定头尾，中间滚动；Esc、点遮罩、右上角叉都能关"),
      ("变更", "来源清单补全：官方 API、封面 CDN、三家下载镜像、JSZip、音效"),
      ("变更", "国内 / 海外镜像加了色标，一眼分得清"),
      ("变更", "音效署名：maimai_hit.wav 来自 maimai，版权归 SEGA，仅作非商业使用"),
      ("变更", "商标声明：osu! 归 ppy Pty Ltd，maimai / 舞萌相关名称归 SEGA，均无隶属关系")]),

    ("0.8.14", "2026-11-15", "两个小坑",
     "输入法选词的回车不再误触发下载，下拉菜单也换了个更省心的做法。",
     ["用输入法打数字、按回车选候选词，不会再直接把下载启动了",
      "下拉菜单跟着按钮走，Esc 关闭后焦点自动回到按钮"],
     [("变更", "JSZip 加了完整性校验，CDN 上的文件被改过就拒绝执行")]),

    ("0.8.13", "2026-11-15", "星级更接近官方",
     "难度星级换成 osu! 官方算法，难度列表也一起重做。",
     ["星级换成官方那套算法，数值更接近你在游戏里看到的",
      "星级保留两位小数；难度列表按星级从低到高排，加载后默认进最简单的",
      "难度列表重做：名称在左、星级在右，长标题省略号，一屏放不下能滚动"],
     [("修复", "同样密度下，跨屏跳和原地连打不再算成一个难度"),
      ("修复", "空谱、稀疏谱不再固定 1 星起步"),
      ("修复", "滑条按绿线变速和 SliderMultiplier 算实际时长，不再一律当匀速")]),

    ("0.8.12", "2026-11-15", "多一个 Maimai 音",
     "击中音里多了一个「舞萌」音色，文件不在时会自动退回默认。",
     ["击中音多了一个 Maimai（舞萌）音色",
      "文件不在时自动退回 Default，并在状态栏提示"],
     [("变更", "选项去掉中文后缀，只留 Default / Soft / Click / Maimai / Custom"),
      ("变更", "选了 Custom 却还没上传文件时，会提示先上传")]),

    ("0.8.11", "2026-11-15", "视觉修边",
     "贴边的音符不再被切掉，白色收了一点，光标也终于认得出来了。",
     ["音符落在画面四角时不再被裁掉一角",
      "换难度不再沿用上一首的缩放比例",
      "更新日志 / 关于 / 清除设置 / 播放完成四个面板，页面滚动后弹出来位置错乱，已修",
      "拖进度条不再连放一串打击音；重放不再把前半首音效一次倒出来",
      "背景图和视频改成铺满画面，不再上下留黑边"],
     [("变更", "KIAI 不再提亮背景，纯黑就是纯黑，只留四边光带和角标"),
      ("变更", "物件描边和编号亮度调低，白色不再盖过连击色"),
      ("变更", "光标加大并补了一圈深色描边，浅色音符上也看得清"),
      ("变更", "谱面信息里的星级改成数字，五颗星看不出小数点后的差距"),
      ("变更", "物件和滑条最外圈补一道深色描边，亮背景时不糊")]),

    ("0.8.10", "2026-11-14", "彻底变成播放器",
     "成绩相关的东西全撤掉，下拉框换成自家样式，纯净模式真正只剩谱面。",
     ["得分、准确率、300/100/50/Miss 判定全部撤掉，画面只剩物件、光标和连击",
      "结算面板不再报成绩，只显示曲名、难度、时长、物件总数",
      "去掉 Autoplay 开关：没有别的模式可切，留着只会让人以为能关掉",
      "四个下拉框（难度 / 击中音 / 速度 / 镜像源）换成自绘样式，手机上不用瞄准小三角",
      "所有 emoji 换成同一套线性图标；播放、暂停、重试、全屏只留图标"],
     [("变更", "连击数贴到画面左下角，不再浮在离边十几像素的位置"),
      ("变更", "自定音效收进「击中音」一格，右边跟一个上传按钮"),
      ("变更", "纯净模式不再画 KIAI 的一切，进出高潮段画面不再明暗跳一下"),
      ("变更", "退出纯净模式时还原原来的性能面板，不再强行打开帧数"),
      ("变更", "开始键改成绿色实心，它是唯一会把你送回开头的按钮"),
      ("变更", "手机端控制中心左侧标签统一宽度，六行控件对齐成一列"),
      ("修复", "点按钮时浏览器会盖一层蓝色高亮，手机上尤其明显，全局关掉"),
      ("修复", "快捷键提示被「加载成功」这类消息永久顶掉，现在消息会自己退回去"),
      ("修复", "状态栏在窄屏下会把「纯净观赏」拆成两行")]),

    ("0.8.9", "2026-11-14", "画面和声音补齐",
     "加了箭头、KIAI 光带、连击显示，也补上了滑条音和转盘风声。",
     ["物件之间有小箭头指向下一个，滑条两端有折返箭头",
      "KIAI 高潮段四边出现粉色光带，随节拍明暗起伏",
      "转盘中心显示剩余圈数、标出方向；滑条滑行有轻响、末尾有收尾音；转盘有风声",
      "左下角显示连击，跳连击时轻轻弹一下"],
     [("修复", "打击音比音乐慢一截：音效和音乐合到一条声道，并提前对齐"),
      ("修复", "手机上音画偏移比电脑大：延迟补偿读了一个不存在的参数"),
      ("修复", "暂停后继续、或跳到别的位置，打击音会漏掉几个"),
      ("修复", "左下角出现两份连击数字"),
      ("变更", "三套打击音的响度对齐，不再有一套明显更响")]),

    ("0.8.8", "2026-11-14", "对齐和手感",
     "判定早了 60 毫秒、光标时快时慢、暂停拖进度条不刷新，三处一起修。",
     ["点中的判定比音乐早约 60 毫秒：把声音输出的延迟算进了时间轴",
      "光标不再时快时慢，高刷屏或掉帧时也稳定",
      "暂停时拖进度条，画面会跟着刷新了"],
     [("新增", "浏览器标签页图标换成打击圈造型，直接内联在页面里"),
      ("变更", "性能面板的耗时数字改成真实渲染耗时（原来那个是每帧间隔）")]),

    ("0.8.7", "2026-11-14", "把废话删掉",
     "清掉画面里多余的提示文字，修好桌面窗口矮时看不到下方内容。",
     ["画布空着时不再显示那句「看着能点、其实点不了」的提示",
      "桌面浏览器窗口太矮时，下方控制面板被裁掉的问题修好，现在能滚动"],
     [("变更", "页面标题和「关于」里去掉修饰词，只留名称和版本号")]),

    ("0.8.6", "2026-11-14", "下载收进按钮",
     "在线下载从一个整行表单收成一个按钮，进度直接长在按钮上。",
     ["在线下载从占一整行收成一个按钮，点开是弹窗",
      "下载按钮本身就是进度条；服务器不给总大小时显示滚动条纹，不会看着像卡住",
      "弹窗里逐条记录：哪个源失败、为什么、哪个成功；下载中可以取消"],
     [("新增", "点下按钮立刻显示「正在连接」，不再是点了没反应"),
      ("新增", "弹窗支持 ESC 和点遮罩关闭；下载中自动锁住，避免误关丢进度"),
      ("修复", "下载失败不再弹一个大窗口列满所有源的原因")]),

    ("0.8.5", "2026-11-14", "手机上更好按",
     "滑条全换成「− 数值 +」的步进器，手机上调设置不用再瞄准。",
     ["手机上滑条太难按，全部换成「− 数值 +」步进器，按住能连续调",
      "背景暗度终于会保存，不会每次打开都回到 60%",
      "删掉 BPM 呼吸缩放：画面一直随节拍轻微起伏，看久了累"],
     [("变更", "更新日志按「新增 / 修复 / 变更 / 移除」分组，每条写清楚动了什么"),
      ("修复", "手机滑条只有 80px、滑块 12px，手指按不准，一动就跳一大格")]),

    ("0.8.0", "2026-11-14", "换一身 osu! 皮肤",
     "视觉大改，物件回到 osu! 原版那种实心色块加硬边。",
     ["视觉大改：物件回到 osu! 原版那种「实心色块 + 硬边」，不再糊成一团光",
      "连击换色：读谱面自带的配色，没有就用 osu! 默认四色",
      "进高潮段（KIAI）背景变亮，右上角亮起 KIAI 标记",
      "滑条补上滑条球和半透明跟随圈；播放速度可调 0.5–1.5 倍",
      "纯净模式：隐藏 HUD、连击数、帧数角标"],
     [("新增", "打击音按谱面标记叠加 whistle / finish / clap"),
      ("新增", "画布分辨率跟随屏幕像素比，全屏和手机更清晰"),
      ("变更", "打击圈、判定文字、物件编号改成硬描边，边缘更利"),
      ("变更", "命中特效从十字星芒换成 osu! 那种白色扩散环"),
      ("变更", "滑条改成白边包连击色实心带"),
      ("变更", "界面换 osu! 粉主色，圆角收小，去掉毛玻璃和渐变按钮"),
      ("移除", "物件上的外发光"),
      ("移除", "画面中心亮、四周暗的暗角")]),

    ("0.7.0", "2026-11-14", "拉谱更省事",
     "在线下载支持填 ID、粘链接，还会自动换源。",
     ["在线下载升级：填谱面集 ID，或直接粘 osu.ppy.sh 链接，会自动认出编号",
      "一个源失败自动换下一个，全失败才报错，并列出每个源的原因",
      "支持自定义镜像地址（用 {id} 占位），以后加源不用改代码"],
     [("新增", "下载显示实时百分比和体积，单个源 20 秒超时"),
      ("修复", "在输入框打字会误触空格暂停 / 方向键快进 / 上下键调音量")]),

    ("0.6.0", "2026-11-13", "滑条顺了",
     "滑条曲线重写，转角不再生硬，顺便修了几个老问题。",
     ["滑条曲线重写：支持 L / P / B / C 四种，按实际长度均匀取点，转角不再生硬",
      "修掉老问题：背景暗度被算了两遍，默认设置下背景几乎全黑",
      "方向键快进修好，进度条不再卡死"],
     [("新增", "转盘改成按时间推进，不受设备流畅度影响，光标对齐刻度环"),
      ("修复", "结算面板的判定数字挤成一团"),
      ("修复", "手机端画布上的提示文字小到看不清"),
      ("变更", "移除 Z / X 键位框（手玩已锁定，这两个键本来就没用）")]),

    ("0.5.0", "2026-10-18", "把时间对准",
     "时钟重做，音画终于对上了，还加了偏移调节和快捷键。",
     ["重做计时方式，音画终于对齐（此前会差一截）",
      "新增「视觉偏移」：对不上时可以自己微调",
      "加了快捷键：空格暂停、F 全屏、←/→ 快退快进 5 秒、↑/↓ 调音量",
      "转盘有了刻度盘和进度环，Break 段改成极简倒计时"],
     [("新增", "滑条折返点和尾端也有打击音"),
      ("新增", "顶部进度条，全屏看谱不迷路"),
      ("修复", "转盘不转也给 300 分"),
      ("修复", "自动演示偶尔冒出第二个光标"),
      ("变更", "三套打击音重做：清脆打击 / 柔和底鼓 / 机械脆响"),
      ("变更", "移除全屏下多余的退出按钮")]),

    ("0.4.0", "2026-10-18", "只做播放器",
     "锁定自动演示，正式从「游戏」变成「看谱播放器」。",
     ["正式锁定为「看谱播放器」：自动演示强制打开，关不掉",
      "更新日志改成新版本第一次打开自动弹出",
      "打击特效、判定文字、滑条曲线全面重做",
      "背景视频改用硬件加速，手机掉帧和发热减轻"],
     [("新增", "自定义音效限制 1MB，避免撑爆浏览器存储"),
      ("修复", "拖进度条后分数不清空、状态没重置"),
      ("修复", "暂停再继续时音画轻微错位"),
      ("修复", "中途变速的谱面，滑条长度算错")]),

    ("0.3.0", "2026-06-06", "不用先下载",
     "第一次能在网页里直接下谱面，不用先存到本地再拖进来。",
     ["第一次能在网页里直接下谱面：填谱面集编号，从镜像站拉",
      "下载时显示文件名、速度、进度、剩余时间，能取消",
      "下完自动解压并载入；谱面信息里多了星级估算"],
     [("新增", "多个镜像源：Sayobot / Catboy / Nerinyan"),
      ("新增", "进度条旁显示当前时间 / 总时长"),
      ("修复", "手机上触摸会干扰输入框和下拉菜单"),
      ("修复", "拖进度条后滑条状态没重置"),
      ("修复", "手动模式滑条回弹没声音"),
      ("修复", "滑条尾部缺打击音")]),

    ("0.2.0", "2026-06-06", "声音有了选择",
     "打击音可以换了，设置面板开始成形。",
     ["打击音四选一：默认、柔和、机械 Click，或上传自己的音频",
      "有了独立的「更新日志」面板，条目可折叠",
      "「黑化」改名「背景暗度」，更好懂"],
     [("修复", "滑条尾部没有打击音"),
      ("修复", "不自动演示时，滑条不划也能得分"),
      ("变更", "判定时间同步的容差从 45 毫秒收紧到 10 毫秒"),
      ("变更", "视频和背景图完整显示，不再裁掉边缘")]),

    ("0.1.0", "2026-06-06", "从零到能看",
     "第一个能跑起来的版本：打开谱面，画面跟着音乐自己动。",
     ["打开 .osz 谱面包，自动找出音乐、视频和背景图",
      "只支持 osu! 标准模式，其他模式自动跳过",
      "自动演示（Autoplay），也能用 Z / X 手动点",
      "圆、滑条、转盘都能画，分数、准确率、连击实时显示"],
     [("新增", "可折叠的谱面信息面板（标题、作者、难度、BPM 等）"),
      ("新增", "背景暗度、背景视频开关"),
      ("新增", "结算面板：得分、准确率、最大连击、判定统计、评级"),
      ("新增", "设置存在浏览器里，下次打开还在"),
      ("新增", "性能面板（帧率 / 每帧耗时）"),
      ("新增", "手机端触摸支持")]),
]

MONTHS = {
    "2026-11": ("2026 年 11 月", "密集更新，一天能发好几版"),
    "2026-10": ("2026 年 10 月", "停了四个月，回来重做计时"),
    "2026-06": ("2026 年 6 月", "从零开始，三天做出能跑的版本"),
}
MONTH_ORDER = ["2026-11", "2026-10", "2026-06"]

TAG_CLASS = {"新增": "t-add", "修复": "t-fix", "变更": "t-chg", "移除": "t-del"}


def e(s):
    return html.escape(s, quote=True)


def card(ver, date, theme, lead, key, more):
    vid = "v" + ver.replace(".", "-")
    tags = " ".join(sorted({t for t, _ in more}))
    is_latest = ver == V[0][0]
    n = len(more)
    key_html = "\n".join(f"      <li>{e(x)}</li>" for x in key)
    more_html = ""
    if more:
        rows = "\n".join(
            f'        <li><span class="tag {TAG_CLASS.get(t, "t-chg")}">{e(t)}</span>{e(x)}</li>'
            for t, x in more
        )
        more_html = f'''
    <details class="more">
      <summary>另外 {n} 条改动</summary>
      <ul class="more-list">
{rows}
      </ul>
    </details>'''
    latest = '\n      <span class="latest">最新</span>' if is_latest else ""
    return f'''
  <article class="ver" id="{vid}" data-tags="{e(tags)}">
    <div class="ver-top">
      <span class="vnum">v{ver}</span>
      <time datetime="{date}">{date[5:].replace("-", " / ")}</time>{latest}
    </div>
    <h3>{e(theme)}</h3>
    <p class="lead">{e(lead)}</p>
    <ul class="key">
{key_html}
    </ul>{more_html}
  </article>'''


def main():
    by_month = {}
    for row in V:
        by_month.setdefault(row[1][:7], []).append(row)

    sections = []
    for m in MONTH_ORDER:
        title, note = MONTHS[m]
        rows = by_month.get(m, [])
        cards = "\n".join(card(*r) for r in rows)
        sections.append(f'''
<section class="month">
  <h2><span class="dot"></span>{title}<small>{note}</small></h2>
{cards}
</section>''')

    total = sum(1 + len(r[4]) + len(r[5]) for r in V)
    page = f'''<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="osu! Web Engine 各版本的主题和改动，用大白话讲清楚。">
<title>osu! Web Engine · 版本故事</title>
<style>
:root{{
  --bg:#0f0f14; --panel:#17171e; --panel2:#1c1c25; --line:rgba(255,255,255,.08);
  --txt:#e9e9ef; --dim:#9a9aa8; --pink:#ff66aa; --pink-soft:rgba(255,102,170,.12);
  --green:#5ad19b; --blue:#6cb6ff; --amber:#ffc857; --gray:#8f8f9c;
  --r:10px;
}}
*{{box-sizing:border-box}}
html{{scroll-behavior:smooth}}
body{{
  margin:0; background:var(--bg); color:var(--txt); line-height:1.72;
  font-family:-apple-system,"PingFang SC","Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;
  -webkit-text-size-adjust:100%;
}}
a{{color:var(--pink)}}
.wrap{{max-width:820px;margin:0 auto;padding:0 18px 64px}}
.hero{{
  padding:44px 18px 30px; text-align:center;
  background:radial-gradient(600px 240px at 50% -40px, rgba(255,102,170,.22), transparent 70%);
  border-bottom:1px solid var(--line);
}}
.ring{{width:58px;height:58px;margin:0 auto 14px;border-radius:50%;
  border:9px solid var(--pink);position:relative}}
.ring::after{{content:"";position:absolute;inset:50%;width:12px;height:12px;margin:-6px;
  border-radius:50%;background:#fff}}
.kicker{{margin:0;font-size:12px;letter-spacing:.22em;color:var(--pink);text-transform:uppercase}}
h1{{margin:8px 0 10px;font-size:clamp(24px,6vw,34px);line-height:1.25;letter-spacing:.5px}}
.sub{{margin:0 auto;max-width:560px;color:var(--dim);font-size:14px}}
.stats{{display:flex;justify-content:center;gap:10px;margin-top:22px;flex-wrap:wrap}}
.stat{{background:var(--panel);border:1px solid var(--line);border-radius:var(--r);
  padding:8px 14px;min-width:96px}}
.stat b{{display:block;font-size:18px;color:var(--pink);font-variant-numeric:tabular-nums}}
.stat span{{font-size:11px;color:var(--dim)}}
.cta{{display:inline-block;margin-top:20px;padding:9px 18px;border-radius:999px;
  background:var(--pink);color:#26101a;font-weight:700;font-size:13px;text-decoration:none}}
.howto{{margin:26px 0 8px;padding:14px 16px;background:var(--pink-soft);
  border:1px solid rgba(255,102,170,.28);border-radius:var(--r);font-size:13px;color:#f3d9e6}}
.howto b{{color:var(--pink)}}
.toolbar{{position:sticky;top:0;z-index:9;display:flex;gap:8px;align-items:center;
  padding:10px 0;margin:18px 0 6px;background:rgba(15,15,20,.92);backdrop-filter:blur(10px);
  border-bottom:1px solid var(--line);flex-wrap:wrap}}
.toolbar input{{flex:1;min-width:150px;background:var(--panel);border:1px solid var(--line);
  color:var(--txt);border-radius:8px;padding:9px 12px;font-size:14px;outline:none}}
.toolbar input:focus{{border-color:var(--pink)}}
.chips{{display:flex;gap:6px;flex-wrap:wrap}}
.chip{{border:1px solid var(--line);background:var(--panel);color:var(--dim);border-radius:999px;
  padding:5px 11px;font-size:12px;cursor:pointer}}
.chip.on{{border-color:var(--pink);color:var(--pink);background:var(--pink-soft)}}
.btn-mini{{border:1px solid var(--line);background:var(--panel);color:var(--dim);border-radius:8px;
  padding:6px 10px;font-size:12px;cursor:pointer}}
.month{{margin-top:34px}}
.month h2{{display:flex;align-items:center;gap:9px;font-size:15px;color:var(--txt);
  margin:0 0 4px;font-weight:700}}
.month h2 .dot{{width:8px;height:8px;border-radius:50%;background:var(--pink);
  box-shadow:0 0 0 4px rgba(255,102,170,.14)}}
.month h2 small{{font-weight:400;color:var(--dim);font-size:12px;margin-left:auto}}
.ver{{background:var(--panel);border:1px solid var(--line);border-left:2px solid transparent;
  border-radius:var(--r);padding:16px 16px 14px;margin-top:12px}}
.ver:hover{{border-left-color:var(--pink)}}
.ver-top{{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--dim)}}
.vnum{{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;
  color:var(--pink);background:var(--pink-soft);border:1px solid rgba(255,102,170,.25);
  padding:2px 8px;border-radius:6px;font-weight:700}}
.latest{{margin-left:auto;font-size:10px;color:#26101a;background:var(--pink);
  padding:2px 8px;border-radius:999px;font-weight:700}}
.ver h3{{margin:10px 0 6px;font-size:17px;line-height:1.4}}
.lead{{margin:0 0 10px;color:#c9c9d4;font-size:13.5px}}
.key{{margin:0;padding-left:0;list-style:none}}
.key li{{position:relative;padding-left:16px;margin:5px 0;font-size:13.5px;color:#dcdce5}}
.key li::before{{content:"";position:absolute;left:2px;top:.66em;width:5px;height:5px;
  border-radius:50%;background:var(--pink)}}
.more{{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px}}
.more summary{{cursor:pointer;color:var(--dim);font-size:12.5px;list-style:none;user-select:none}}
.more summary::-webkit-details-marker{{display:none}}
.more summary::before{{content:"▸ ";color:var(--pink)}}
.more[open] summary::before{{content:"▾ "}}
.more summary:hover{{color:var(--pink)}}
.more-list{{margin:8px 0 0;padding:0;list-style:none}}
.more-list li{{font-size:13px;color:#c6c6d1;margin:6px 0;padding-left:2px}}
.tag{{display:inline-block;font-size:10px;line-height:1;padding:3px 6px;border-radius:4px;
  margin-right:7px;vertical-align:1px;font-weight:700;white-space:nowrap}}
.t-add{{color:var(--green);background:rgba(90,209,155,.12)}}
.t-fix{{color:var(--blue);background:rgba(108,182,255,.12)}}
.t-chg{{color:var(--amber);background:rgba(255,200,87,.12)}}
.t-del{{color:var(--gray);background:rgba(143,143,156,.12)}}
.empty{{text-align:center;color:var(--dim);padding:40px 0;display:none}}
.glossary{{margin-top:44px;padding:18px;background:var(--panel);border:1px solid var(--line);
  border-radius:var(--r)}}
.glossary h2{{margin:0 0 12px;font-size:15px;color:var(--pink)}}
.glossary dl{{margin:0;display:grid;grid-template-columns:auto 1fr;gap:8px 14px;font-size:13px}}
.glossary dt{{color:var(--pink);white-space:nowrap}}
.glossary dd{{margin:0;color:#c6c6d1}}
footer{{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);
  color:#6f6f7d;font-size:11.5px;line-height:1.7}}
@media (max-width:520px){{
  .hero{{padding-top:34px}}
  .ver{{padding:14px 13px}}
  .month h2 small{{display:none}}
  .toolbar{{gap:6px}}
  .chip,.btn-mini{{padding:5px 9px;font-size:11.5px}}
}}
</style>
</head>
<body>

<header class="hero">
  <div class="ring" aria-hidden="true"></div>
  <p class="kicker">osu! Web Engine</p>
  <h1>每个版本，到底在修什么</h1>
  <p class="sub">把更新日志翻译成人话：19 个版本，从「能打开一张谱面」到「在线搜谱、音画对齐」。</p>
  <div class="stats">
    <div class="stat"><b>{len(V)}</b><span>个版本</span></div>
    <div class="stat"><b>3</b><span>个阶段</span></div>
    <div class="stat"><b>{total}</b><span>条整理后的改动</span></div>
  </div>
  <a class="cta" href="./index.html">去打一张谱面 →</a>
</header>

<main class="wrap">
  <div class="howto">
    <b>怎么看：</b>从上往下是「新 → 旧」。每张卡片第一行是主题，下面几条是<b>你实际会感觉到</b>的变化；
    「另外 N 条改动」点开才是细节，不关心可以跳过。
  </div>

  <div class="toolbar">
    <input id="q" type="search" placeholder="搜版本、功能，比如「下载」「KIAI」" aria-label="搜索版本">
    <div class="chips" role="group" aria-label="按类型筛选">
      <button class="chip on" data-tag="all">全部</button>
      <button class="chip" data-tag="新增">新增</button>
      <button class="chip" data-tag="修复">修复</button>
      <button class="chip" data-tag="变更">变更</button>
    </div>
    <button class="btn-mini" id="toggleAll">全部展开</button>
  </div>

  <div id="list">
{''.join(sections)}
  </div>
  <p class="empty" id="empty">没有找到匹配的版本，换个词试试。</p>

  <section class="glossary">
    <h2>几个词，看不懂就查这里</h2>
    <dl>
      <dt>谱面 / .osz</dt><dd>一首歌对应的「关卡文件」，里面写着音符什么时候、出现在哪，外加音乐和背景。</dd>
      <dt>滑条</dt><dd>要按住、跟着走的那条轨迹。走完才算完成。</dd>
      <dt>转盘</dt><dd>一个圆盘，按住转圈，转够圈数才算完成。</dd>
      <dt>KIAI</dt><dd>谱面的高潮段，游戏里画面会变亮，这里是加光带和角标。</dd>
      <dt>星级</dt><dd>难度分数，越高越难。数值参考 osu! 官方算法。</dd>
      <dt>打击音</dt><dd>点中音符时「哒」的那一声，可以换音色。</dd>
      <dt>镜像源</dt><dd>第三方的谱面下载站，官方下载慢时换着用。</dd>
    </dl>
  </section>

  <footer>
    内容按应用内更新日志整理，细节以播放器里的「更新日志」为准。<br>
    页面生成于 2026-11-18 · 单文件，不联网也能打开。
  </footer>
</main>

<script>
(function () {{
  var cards = Array.prototype.slice.call(document.querySelectorAll('.ver'));
  var months = Array.prototype.slice.call(document.querySelectorAll('.month'));
  var q = document.getElementById('q');
  var empty = document.getElementById('empty');
  var chips = Array.prototype.slice.call(document.querySelectorAll('.chip'));
  var tag = 'all';

  function apply() {{
    var kw = (q.value || '').trim().toLowerCase();
    var shown = 0;
    cards.forEach(function (c) {{
      var okKw = !kw || c.textContent.toLowerCase().indexOf(kw) !== -1;
      var okTag = tag === 'all' || (c.getAttribute('data-tags') || '').indexOf(tag) !== -1;
      var ok = okKw && okTag;
      c.hidden = !ok;
      if (ok) shown++;
    }});
    months.forEach(function (m) {{
      var any = m.querySelectorAll('.ver:not([hidden])').length > 0;
      m.hidden = !any;
    }});
    empty.style.display = shown ? 'none' : 'block';
  }}

  q.addEventListener('input', apply);
  q.addEventListener('keydown', function (ev) {{
    if (ev.key === 'Escape') {{ q.value = ''; apply(); }}
  }});

  chips.forEach(function (chip) {{
    chip.addEventListener('click', function () {{
      chips.forEach(function (x) {{ x.classList.remove('on'); }});
      chip.classList.add('on');
      tag = chip.getAttribute('data-tag');
      apply();
    }});
  }});

  var openAll = false;
  document.getElementById('toggleAll').addEventListener('click', function (ev) {{
    openAll = !openAll;
    document.querySelectorAll('details.more').forEach(function (d) {{ d.open = openAll; }});
    ev.target.textContent = openAll ? '全部收起' : '全部展开';
  }});

  if (location.hash) {{
    var target = document.getElementById(location.hash.slice(1));
    if (target) {{
      var d = target.querySelector('details.more');
      if (d) d.open = true;
      setTimeout(function () {{ target.scrollIntoView({{ block: 'start' }}); }}, 60);
    }}
  }}
}})();
</script>
</body>
</html>
'''
    out = ROOT / "dev" / "versions.html"   # 临时页，不进 web/，避免被部署
    out.write_text(page, encoding="utf-8")
    print(f"written {out} ({len(page)} bytes), versions={len(V)}, items={total}")


if __name__ == "__main__":
    main()