# Chrome Web Store listing

Copy each part into the matching box in the Developer Dashboard.

## Title

DriveShot - Record, Capture, Share

## Summary (132 characters at most)

Record calls and screens, mark up screenshots, and share them from your own Google Drive. No DriveShot server sees your files.

## Category and language

Productivity > Tools. English.

## Description

Record your screen with everyone's voice, capture images you can draw on, and save them to your computer or your own Google Drive.

Your files stay yours. DriveShot has no server. Videos and images go straight from Chrome to your Google Drive, and DriveShot can only see the files and folders it creates there.

RECORD
- A tab, a window or the whole screen
- Everyone in the call together with your microphone, in stereo
- A preview where you set the frame, so only the part you want is recorded
- Pause, mute your mic, and see the sound levels while you record
- One hour at 1080p takes at most about 0.75 GB
- An unsaved recording can be recovered after a crash

CAPTURE
- Take a picture of the tab, a window or the screen
- Add a pen, arrows, boxes, highlights and text
- Crop, or blur what should stay private

SAVE AND SHARE
- Save to your computer or to a Google Drive folder you choose
- See the upload progress. It carries on after a lost connection
- Make a link for anyone, for chosen people or Google Groups, for your company, or only for people who can open the folder
- The link is copied for you

SHORTCUTS
- Alt+V records a video, Alt+S captures the tab
- PrtScn can be turned on in the DriveShot menu

GOOD TO KNOW
- To record the other people in a call, turn on the audio switch when Chrome asks what to share
- For calls in the Zoom or Teams app, share the entire screen with system audio. This needs Windows or a recent macOS
- Tell people that you are recording. Many places require it

DriveShot is not made by or connected with Google.

## Privacy tab

**Single purpose**

Record the screen or capture an image, and save it to the user's computer or their own Google Drive.

**Why each permission is needed**

| Permission | Reason to paste |
|---|---|
| identity | Signs the user in to Google so files can be uploaded to their own Google Drive. |
| activeTab | Captures an image of the open tab when the user presses the button or the shortcut. |
| scripting | Listens for the PrtScn key on web pages, only after the user turns this on. |
| unlimitedStorage | Keeps a long recording on the user's disk until it is saved. An hour of video can be more than 700 MB. |
| Host: www.googleapis.com | Uploads files and sets sharing through the Google Drive API. |
| Host: oauth2.googleapis.com | Removes DriveShot's access when the user presses Disconnect. |
| Optional host: all sites | Requested only when the user turns on the PrtScn key, so the key works on every page. Page content is not read. |

**Remote code:** No, I am not using remote code.

**Data usage:** tick **Personally identifiable information** (the email address of the connected account is shown and kept on the user's computer), **Authentication information** (Google sign-in, kept by Chrome) and **Website content** (the screen, sound or images the user records). Then tick all three statements at the end. They are true for DriveShot.

**Privacy policy address:** the address of your website followed by `/privacy.html`

## Files to upload

- The extension: `DriveShot-Chrome-Store.zip` from the latest GitHub release
- Store icon: `extension/icons/128.png`
- Screenshots, 1280 x 800: `store/screenshot-1.png` to `screenshot-3.png`
- Small promo tile, 440 x 280: `store/promo.png`

## After the first upload

The store gives the extension its own ID, different from the GitHub version. In Google Cloud, create another **Chrome Extension** client with the store ID. Save its client ID in GitHub as the repository secret `STORE_CLIENT_ID`, run the build again, and upload the new store zip before you submit it for review.
