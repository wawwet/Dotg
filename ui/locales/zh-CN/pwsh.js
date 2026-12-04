// pwsh · zh-CN（lib/pwsh.js）
export default {
  unknownReason: "未知原因",
  privateSuffix: "（应用内置）",
  progress: {
    waiting: "准备中",
    downloading: "下载 {received} / {total} MB{pct}",
    pct: "（{n}%）",
    extracting: "解压",
    verifying: "核对签名",
    testing: "试运行",
    done: "已装好",
    failed: "没装上：{error}",
  },
  // 操作结果的提示
  found: "已检测到 PowerShell {version}{private}，代理空闲时换用",
  notFound: "还没有检测到能用的 PowerShell 7",
  notFoundInstalling: "还没有能用的 PowerShell 7，正在为代理安装",
  reinstalling: "正在重新安装 PowerShell 7…",
  installing: "正在安装 PowerShell 7…",
  using: "代理用 PowerShell {version}",
  modeSystem: "已改回系统默认，代理空闲时生效",
  modePrivate: "已改用应用内置的 PowerShell 7",
  // 提示条
};
