// Compatibility entry point. All behavior and variants live in Tabs.
import { h } from "preact";
import { Tabs } from "./tabs.js";
export function StandaloneTabs(props) { return h(Tabs, { ...props, variant: "glass" }); }
