// 任务卡片的通用命：按 id 取一条记录、没完结时轮询、发操作。
// 三张卡共用同一套（对话里的技能草稿、技能安装、审批），内容各写各的،命只一份。
// base：记录的接口前缀；field：响应里那条记录的键；isOpen：还没完结就继续轮询؛
// pollMs：轮询间隔（等确认时 5 秒،干活时 1 秒）。
import { useCallback, useEffect, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { failed } from "../lib/store.js";

export function useTaskCard({ base, id, field, isOpen, pollMs }) {
  const [c, setC] = useState(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [full, setFull] = useState(null);
  const [open, setOpen] = useState(false);
  const load = useCallback(() => api(`${base}/${encodeURIComponent(id)}`).then((d) => setC(d[field])).catch(() => setGone(true)), [base, id, field]);
  useEffect(() => {
    load();
  }, [load]);
  // 干活时勤着看；等确认时也看（渠道里可能先回了،卡片还会过期）
  useEffect(() => {
    if (!c || !isOpen(c)) return;
    const timer = setInterval(load, pollMs(c));
    return () => clearInterval(timer);
  }, [c, load]);
  const fetchInstructions = useCallback(async () => (await api(`${base}/${encodeURIComponent(id)}/instructions`)).instructions, [base, id]);
  const toggleFull = async () => {
    if (open) return setOpen(false);
    if (full === null) {
      try {
        setFull(await fetchInstructions());
      } catch (e) {
        return failed(e);
      }
    }
    setOpen(true);
  };
  const act = async (op, body = {}) => {
    setBusy(true);
    try {
      const r = await api(`${base}/${encodeURIComponent(id)}/${op}`, { method: "POST", body });
      const next = r[field];
      setC(next);
      setFull(null);
      return next;
    } catch (e) {
      failed(e);
      load();
    } finally {
      setBusy(false);
    }
  };
  return { c, gone, busy, act, load, full, open, toggleFull, fetchInstructions };
}

/** 机器人上那个技能现在能不能用：没取到按加载中说（加载完成前不说已经可用） */
export const mineState = (mine) => (!mine ? "loading" : mine.state === "waiting" || mine.state === "loading" ? mine.state : "active");
