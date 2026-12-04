# DotG UI

This is the independent React/TSX entry point for the gradual UI migration. It is not served by DotG's existing web/Pages setup; `web/ui` remains the live interface, now with Hairline as its default visual theme. The preview does not call DotG APIs or contain new Chat, Board, or agent behavior.

```sh
npm --prefix ui ci
npm --prefix ui run dev
npm --prefix ui run build
```

The build writes static files to `ui/dist/`. To inspect them locally, run `npm --prefix ui run preview`.

The component source, catalogue data, examples, and CSS come from [Hairline `apps/site` at `034f4bf`](https://github.com/lucasmarkes/hairline/tree/034f4bf9902c6adcf3cf39d82f85e6010cb4e094/apps/site); see `license.txt`. The figures use the published Hairline React package. The preview supplies its own Vite entry point and excludes Hairline's Next.js routes, hosting configuration, analytics, and sponsor pages. Its CSS is loaded only by the isolated preview. Migrate consumers one screen at a time in later PRs.

The live app loads `web/ui/design/themes/hairline.css` after the shared design library. That layer maps Hairline to existing DotG tokens and preserves dark mode, user font overrides and reduced transparency. It does not load the preview, Tailwind reset, or React into the current app. Existing screen-specific layout, content, and embedded apps stay intact.
