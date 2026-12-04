export type DockTab = "home" | "chat" | "customize";

const paths = {
  chat: "M12 2.7a4.3 4.3 0 0 1 3.2 1.4 4.6 4.6 0 0 1 4.3 3.7 4.5 4.5 0 0 1 1 6 4.6 4.6 0 0 1-3.2 5.3A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-5.3-1.9 4.6 4.6 0 0 1-3.2-5.3 4.5 4.5 0 0 1 1-6 4.6 4.6 0 0 1 4.3-3.7A4.3 4.3 0 0 1 12 2.7Z",
  eyes: "M8 12q1-1.5 2 0m4 0q1-1.5 2 0",
};
// House and CirclesFour are vendored from Phosphor Icons core (2b75f3ad12b420c9504ef05df8d2564a28f8500e), MIT.
const phosphorPaths = {
  home: { outline: "M222.14,105.85l-80-80a20,20,0,0,0-28.28,0l-80,80A19.86,19.86,0,0,0,28,120v96a12,12,0,0,0,12,12h64a12,12,0,0,0,12-12V164h24v52a12,12,0,0,0,12,12h64a12,12,0,0,0,12-12V120A19.86,19.86,0,0,0,222.14,105.85ZM204,204H164V152a12,12,0,0,0-12-12H104a12,12,0,0,0-12,12v52H52V121.65l76-76,76,76Z", filled: "M224,120v96a8,8,0,0,1-8,8H160a8,8,0,0,1-8-8V164a4,4,0,0,0-4-4H108a4,4,0,0,0-4,4v52a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V120a16,16,0,0,1,4.69-11.31l80-80a16,16,0,0,1,22.62,0l80,80A16,16,0,0,1,224,120Z" },
  customize: { outline: "M78,36a42,42,0,1,0,42,42A42,42,0,0,0,78,36Zm0,60A18,18,0,1,1,96,78,18,18,0,0,1,78,96Zm100,24a42,42,0,1,0-42-42A42,42,0,0,0,178,120Zm0-60a18,18,0,1,1-18,18A18,18,0,0,1,178,60ZM78,136a42,42,0,1,0,42,42A42,42,0,0,0,78,136Zm0,60a18,18,0,1,1,18-18A18,18,0,0,1,78,196Zm100-60a42,42,0,1,0,42,42A42,42,0,0,0,178,136Zm0,60a18,18,0,1,1,18-18A18,18,0,0,1,178,196Z", filled: "M120,80A40,40,0,1,1,80,40,40,40,0,0,1,120,80Zm56,40a40,40,0,1,0-40-40A40,40,0,0,0,176,120ZM80,136a40,40,0,1,0,40,40A40,40,0,0,0,80,136Zm96,0a40,40,0,1,0,40,40A40,40,0,0,0,176,136Z" },
};

export function DockIcon({ tab, active }: { tab: DockTab; active: boolean }) {
  const variant = active ? "filled" : "outline";
  const fill = active ? "currentColor" : "none";
  if (tab !== "chat") {
    return <svg className={`hl-dock-icon hl-dock-icon--${tab}`} aria-hidden="true" data-icon-variant={variant}
      viewBox="0 0 256 256" width="24" height="24" fill="currentColor">
      <path d={phosphorPaths[tab][variant]} />
    </svg>;
  }
  return (
    <svg className={`hl-dock-icon hl-dock-icon--${tab}`} aria-hidden="true" data-icon-variant={variant}
      viewBox="0 0 24 24" width="23" height="23" fill={fill} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths.chat} />
      <path className={active ? "hl-dock-chat-eyes" : undefined} d={paths.eyes} fill="none" />
    </svg>
  );
}
