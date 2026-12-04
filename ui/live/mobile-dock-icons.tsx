export type DockTab = "home" | "chat" | "customize";

const paths = {
  home: "m3 10 7.55-6.55a2.2 2.2 0 0 1 2.9 0L21 10v8.8a2.2 2.2 0 0 1-2.2 2.2h-4.1v-4.3a2.7 2.7 0 0 0-5.4 0V21H5.2A2.2 2.2 0 0 1 3 18.8Z",
  chat: "M12 2.7a4.3 4.3 0 0 1 3.2 1.4 4.6 4.6 0 0 1 4.3 3.7 4.5 4.5 0 0 1 1 6 4.6 4.6 0 0 1-3.2 5.3A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-5.3-1.9 4.6 4.6 0 0 1-3.2-5.3 4.5 4.5 0 0 1 1-6 4.6 4.6 0 0 1 4.3-3.7A4.3 4.3 0 0 1 12 2.7Z",
  eyes: "M8 12q1-1.5 2 0m4 0q1-1.5 2 0",
};
const centers = [[6.75, 6.75], [17.25, 6.75], [6.75, 17.25], [17.25, 17.25]] as const;

export function DockIcon({ tab, active }: { tab: DockTab; active: boolean }) {
  const fill = active ? "currentColor" : "none";
  return (
    <svg className={`hl-dock-icon hl-dock-icon--${tab}`} aria-hidden="true" data-icon-variant={active ? "filled" : "outline"}
      viewBox="0 0 24 24" width="20" height="20" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      {tab === "home" ? <path d={paths.home} />
        : tab === "chat" ? <>
          <path d={paths.chat} />
          <path className={active ? "hl-dock-chat-eyes" : undefined} d={paths.eyes} fill="none" />
        </> : centers.map(([cx, cy]) => <circle key={`${cx},${cy}`} cx={cx} cy={cy} r="3.2" />)}
    </svg>
  );
}
