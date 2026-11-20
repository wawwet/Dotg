// Native Codraw preview surface for existing Board nodes.
// Executable scene HTML never enters the Dotg UI origin. Canvas draws only
// already-rendered images; the browser's built-in video controls play renders.
import { h } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../lib/api.js";
import { libraryFileUrl } from "../lib/library.js";

function Picture({ id, name }) {
  const canvas = useRef(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    let alive = true;
    const picture = new Image();
    let resize;
    const draw = () => {
      if (!alive || !picture.complete || !picture.naturalWidth || !canvas.current) return;
      const element = canvas.current;
      const container = element.parentElement;
      if (!container) return;
      const pixelRatio = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.min(1600, Math.round(container.clientWidth * pixelRatio)));
      const height = Math.max(1, Math.min(1000, Math.round(container.clientHeight * pixelRatio)));
      element.width = width;
      element.height = height;
      const ctx = element.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#101113";
      ctx.fillRect(0, 0, width, height);
      const scale = Math.min(width / picture.naturalWidth, height / picture.naturalHeight);
      const w = picture.naturalWidth * scale, h = picture.naturalHeight * scale;
      ctx.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
    };
    picture.onload = draw;
    picture.src = libraryFileUrl(id);
    if (typeof ResizeObserver !== "undefined") {
      resize = new ResizeObserver(draw);
      resize.observe(node.parentElement || node);
    }
    return () => { alive = false; picture.onload = null; picture.src = ""; resize?.disconnect(); };
  }, [id]);
  return h("canvas", { ref: canvas, class: "board-codraw-canvas", role: "img",
    "aria-label": name || "Rendered Codraw frame" });
}

export function CodrawPreview({ item, botId, conversationId }) {
  const [files, setFiles] = useState([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [playing, setPlaying] = useState(false);
  const key = item.id;

  useEffect(() => {
    if (!botId || !conversationId) return;
    let alive = true;
    setLoading(true);
    setProblem("");
    const query = "?bot=" + encodeURIComponent(botId) +
      "&conversation=" + encodeURIComponent(conversationId) + "&limit=80";
    api("/board/frames/" + encodeURIComponent(key) + query).then(data => {
      if (!alive) return;
      setFiles(Array.isArray(data.items) ? data.items : []);
      setActive(0);
      setPlaying(false);
    }).catch(error => { if (alive) setProblem(error.message); })
      .finally(() => { if (alive) setLoading(false); });

    return () => { alive = false; };
  }, [botId, conversationId, key, refresh]);

  // A Refresh remounts only the preview listing; it must not race a release
  // of the same active Frame. Release once when this placement is unmounted.
  useEffect(() => () => {
    void api("/board/frames/" + encodeURIComponent(key) + "/release", {
      method: "POST", body: { botId, conversationId },
    }).catch(() => {});
  }, [botId, conversationId, key]);

  // Scrub/play already-rendered image sequences with the native browser canvas.
  useEffect(() => {
    if (!playing || files.length < 2) return;
    const handle = window.setInterval(() => {
      setActive(n => (n + 1) % files.length);
    }, 1000 / 12);
    return () => window.clearInterval(handle);
  }, [playing, files.length]);

  const current = files[Math.min(active, files.length - 1)];
  return h("div", { class: "board-codraw-preview", onPointerDown: e => e.stopPropagation() },
    loading
      ? h("div", { class: "board-codraw-message" }, "Loading Codraw previews…")
      : problem
        ? h("div", { class: "board-codraw-message", role: "alert" }, problem)
        : !files.length
          ? h("div", { class: "board-codraw-message" },
            h("strong", null, "Codraw scene connected"),
            h("span", null, "Render stills or video with Codraw to preview them here."),
            h("small", null, "The source stays in your session; no iframe or page scripts."))
          : current?.kind === "video"
            ? h("video", { key: current.id, class: "board-codraw-video",
              src: libraryFileUrl(current.id), controls: true, playsInline: true,
              preload: "metadata" })
            : h(Picture, { key: current?.id, id: current.id, name: current.name }),
    h("div", { class: "board-codraw-controls" },
      files.length > 0 && h("select", {
        "aria-label": "Codraw preview", value: String(active),
        onChange: e => { setActive(Number(e.currentTarget.value)); setPlaying(false); },
      }, files.map((file, i) => h("option", { key: file.id, value: String(i) }, file.name))),
      files.length > 1 && files.every(file => file.kind === "image") &&
        h("button", { type: "button", title: playing ? "Pause frames" : "Play frames",
          onClick: () => setPlaying(v => !v) }, playing ? "Pause" : "Play"),
      files.length > 1 && files.every(file => file.kind === "image") &&
        h("input", { type: "range", min: "0", max: String(files.length - 1),
          value: String(active), "aria-label": "Codraw frame", onInput: e => {
            setActive(Number(e.currentTarget.value)); setPlaying(false);
          } }),
      h("button", { type: "button", title: "Refresh rendered Codraw media",
        onClick: () => setRefresh(n => n + 1) }, "Refresh")
    ));
}
