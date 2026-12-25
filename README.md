# DriveShot

Record calls and screens with everyone's voice, mark up screenshots, and save them to your computer or
your own Google Drive. There is no DriveShot server.

| Folder | What it is |
|---|---|
| `extension` | Chrome extension |
| `windows` | Windows 10 and 11 app, under 1 MB. C# with the WebView2 engine that is part of Windows |
| `desktop` | Windows 7, 8 and 8.1 app (Electron 22) |
| `site` | Website with features, downloads, visitor count, feedback and the privacy policy (Vercel) |
| `store` | Text and pictures for the Chrome Web Store |

Downloads: [latest release](https://github.com/Arifimran1/driveshot/releases/latest).
Problems and ideas: [issues](https://github.com/Arifimran1/driveshot/issues).

## Set up Google Drive

Everything except Google Drive works without this. In the
[Google Cloud project](https://console.cloud.google.com/auth/clients), make two clients:

1. **Chrome Extension**, with this Item ID: `eockhlpckdeopfbaoaehmdiahihnlfmd`.
   The `key` in `manifest.json` gives the extension this same ID on every computer.
2. **Desktop app**. It has a client ID and a client secret.

Then open **Settings > Secrets and variables > Actions > Secrets** in this repository and add three
**repository secrets**:

| Name | Value |
|---|---|
| `EXTENSION_CLIENT_ID` | Client ID of the Chrome Extension client |
| `DESKTOP_CLIENT_ID` | Client ID of the Desktop app client |
| `DESKTOP_CLIENT_SECRET` | Client secret of the Desktop app client |

Open **Actions > Build > Run workflow**. It tests the app on Windows, builds everything and publishes the
files that the download page links to. For a new version, first raise `Version` in `windows/DriveShot.csproj`
and `version` in `extension/manifest.json`, so the download counts of older versions are kept.

Google ships the desktop "secret" inside every installed app and does not treat it as confidential. It is
kept out of the code so that copies of this repository do not use it by accident.

## Put the website on Vercel

1. In Vercel, **Add New > Project** and import this repository.
2. Set **Root Directory** to `site`. Leave the framework as **Other** and deploy.
3. **Storage > Create Database > Upstash for Redis** (free plan) and connect it to the project. The visitor
   count and feedback need it.
4. **Settings > Environment Variables**: add `ADMIN_KEY`, a long password of your own.
5. Redeploy. Read feedback at `/inbox.html` with that key.

## Work on the code

- **Extension:** open `chrome://extensions`, turn on Developer mode, **Load unpacked**, choose `extension`.
- **Windows app:** on Windows, `node desktop/prepare.js windows`, then `dotnet build windows -c Release -o windows/build`.
  `windows/installer.nsi` makes the installer with NSIS.
- **Older Windows:** `cd desktop`, `npm install`, `npm start`. Tests: `npm test`.

Both Windows apps take the recorder, editor and Drive code from `extension`, so changes there reach all three.
