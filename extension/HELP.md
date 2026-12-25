# DriveShot for Chrome

## Shortcuts

- **Alt+V** record a video, **Alt+S** capture the tab. Change them at `chrome://extensions/shortcuts`.
- **PrtScn** is off until the user ticks it in the DriveShot menu. Chrome does not allow it as a normal
  shortcut, so DriveShot listens for it on web pages, which needs access to all sites. It does not work on
  Chrome's own pages or outside Chrome. On Windows 11 the key may also open Snipping Tool; that can be
  turned off in Settings > Accessibility > Keyboard.

## Recording other people's voices

- Call in a browser tab: share the **Chrome Tab** with **Also share tab audio** on.
- Zoom or Teams app: share the **Entire Screen** with **Also share system audio** on.
  This needs Windows, or a recent macOS and Chrome.
- The "Call sound" meter should move when others speak. Muting yourself in the call does not mute the
  recording. Use **Mute my mic** in DriveShot.
- Tell people they are being recorded. Many places require it.

## Privacy

- `drive.file` lets the extension touch only files and folders it created. That is why the folder list shows
  only DriveShot folders. They can be moved, renamed and shared in Drive as usual.
- Chrome keeps the Google sign-in. DriveShot stores only the chosen folder and settings.
- Uploads stay private until the user presses **Get shareable link**.
- Unsaved recordings stay on the computer, so they can be recovered after a crash.

## Limits

- Made for Google Chrome on a computer, version 116 or later.
- Keep the recorder tab open while recording.
- Google Drive needs some time to process a long video before it plays in the browser.
- Some company Google accounts block public links.
