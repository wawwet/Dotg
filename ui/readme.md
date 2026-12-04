# DotG UI

- `components/`: production React components, including `basic-dock/`.
- `design/css/`: Hairline theme and component styles loaded directly by the site.
- `design/modules/`: typed design modules.
- `runtime.ts`: the application exports bundled by `web/scripts/build-ui.mjs`.

The web entry mounts React directly. Existing web screens use React DOM props and React's portal API. Independently sandboxed bot apps keep their own runtime. The original Hairline assembly is distributed under the MIT license in this directory; dock icon attribution is in its component folder.
