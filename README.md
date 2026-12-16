# jaxsons math

luh calm proxy site i made for school

> [!NOTE]
> If you fork this repository, please consider giving it a star! It helps support the project. Thank you!

[![join our discord](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fdiscord.com%2Fapi%2Fv10%2Finvites%2F7C8ykGV3YT%3Fwith_counts%3Dtrue&query=%24.approximate_member_count&suffix=%20members&label=join%20our%20discord&logo=discord&logoColor=white&color=5865F2&style=for-the-badge)](https://discord.gg/7C8ykGV3YT)

## features
- thousands of games across multiple sources
- peak ahh proxy with tabs, history and devtools
- watch: old movies, show and anime info, trailers and links to where they stream
- music from SoundCloud (Audius as a backup) that keeps playing while you browse, with synced lyrics, playlists and a queue
- extension store with thousands of userscripts from Greasy Fork, plus built in ones and your own
- built-in ad and tracker blocking
- chat page with the jx-math discord server built in
- tab cloaks, about:blank and a panic key
- history can be switched off
- a connection check for when your network is blocking stuff, and a server you can host yourself
- export and import data: every game save, settings and lists in one file, so a blocked site doesn't cost you your progress
- a command palette on ctrl+k for games, tabs, settings and sites
- split screen (ctrl+\) with a draggable divider
- 12 themes or make your own

## running it
```
npm install
npm run dev
```
`npm run check` makes sure nothing obvious is broken before you push.

## your own server for school wifi
school filters block the shared wisp servers by address. the `wisp-server` folder is one you can put on your own address, which isn't on any list:
1. make a free account on a node host like render, and deploy this repo with the `wisp-server` folder as the root (`render.yaml` is in there)
2. copy the address it gives you, change `https://` to `wss://`
3. settings, advanced, servers, paste it and hit add

## license
this project is licensed under the [MIT license](LICENSE)!
